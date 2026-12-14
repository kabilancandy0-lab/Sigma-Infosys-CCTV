'use strict';

/**
 * Optional trusted API for the Sigma Infosys CCTV portal.
 * Privileged credentials stay server-side. Client-supplied role headers are never trusted.
 * Camera PTZ / SIP / video functions return NOT_CONFIGURED until a real adapter is added.
 */
require('dotenv').config();
const express = require('express');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const PORT = Number(process.env.PORT || 8080);
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const AI_WEBHOOK_SECRET = process.env.AI_WEBHOOK_SECRET;
const allowedOrigin = process.env.CORS_ORIGIN;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.warn('[Sigma API] Supabase server credentials are not configured. Authenticated endpoints will return 503.');
}
const supabase = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  if (allowedOrigin && req.headers.origin === allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type,x-ai-webhook-secret');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function requireSupabase(req, res, next) {
  if (!supabase) return res.status(503).json({ error: 'SERVER_NOT_CONFIGURED', message: 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server.' });
  next();
}
function requireAuth(allowedRoles = []) {
  return async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
      if (!token) return res.status(401).json({ error: 'AUTH_REQUIRED' });
      const { data: { user }, error: authError } = await supabase.auth.getUser(token);
      if (authError || !user) return res.status(401).json({ error: 'INVALID_SESSION' });
      const { data: profile, error: profileError } = await supabase
        .from('profiles').select('id,email,full_name,role').eq('id', user.id).maybeSingle();
      if (profileError || !profile) return res.status(403).json({ error: 'PROFILE_REQUIRED' });
      if (allowedRoles.length && !allowedRoles.includes(profile.role)) {
        return res.status(403).json({ error: 'ROLE_NOT_ALLOWED' });
      }
      req.user = user;
      req.profile = profile;
      next();
    } catch (error) {
      console.error('[Sigma API] Auth middleware:', error.message);
      res.status(500).json({ error: 'AUTH_CHECK_FAILED' });
    }
  };
}
async function recordAudit(req, action, target) {
  const { error } = await supabase.from('audit_logs').insert({
    user_id: req.user.id,
    user_email: req.profile.email,
    user_role: req.profile.role,
    action,
    target: String(target || '').slice(0, 500),
    source_ip: req.ip
  });
  if (error) console.error('[Sigma API] Audit insert failed:', error.message);
}

app.get('/api/v1/health', (_req, res) => {
  res.json({ service: 'Sigma Infosys CCTV API', status: supabase ? 'READY' : 'CONFIGURATION_REQUIRED', integrations: { supabase: Boolean(supabase), videoGateway: false, ptzHardware: false, sipIntercom: false, evidenceStorage: false } });
});

app.get('/api/v1/cameras', requireSupabase, requireAuth(['super_admin', 'security_operator', 'auditor']), async (req, res) => {
  const { data, error } = await supabase.from('cameras').select('*').order('created_at', { ascending: true });
  if (error) return res.status(500).json({ error: 'CAMERA_QUERY_FAILED' });
  await recordAudit(req, 'CAMERA_LIST_VIEWED', 'ALL');
  res.json({ count: data.length, cameras: data });
});

app.post('/api/v1/cameras/:cameraCode/ptz', requireSupabase, requireAuth(['super_admin', 'security_operator']), async (_req, res) => {
  // Do not report a command as dispatched unless a real, authenticated hardware adapter exists.
  res.status(501).json({ error: 'PTZ_ADAPTER_NOT_CONFIGURED', message: 'Connect and configure a camera gateway before enabling PTZ commands.' });
});

app.post('/api/v1/evidence/manifest', requireSupabase, requireAuth(['super_admin', 'security_operator']), async (req, res) => {
  const { cameraCode, startTime, endTime } = req.body || {};
  if (!cameraCode || !startTime || !endTime || new Date(startTime) >= new Date(endTime)) {
    return res.status(400).json({ error: 'INVALID_EVIDENCE_RANGE' });
  }
  const manifest = { camera_code: cameraCode, start_time: startTime, end_time: endTime, requested_by: req.user.id, requested_at: new Date().toISOString(), note: 'Manifest metadata only. No video was extracted or shared.' };
  const manifestHash = crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  const { data, error } = await supabase.from('evidence_exports').insert({
    camera_code: cameraCode, start_time: startTime, end_time: endTime,
    manifest_hash: manifestHash, requested_by: req.user.id
  }).select('id,manifest_hash,created_at').single();
  if (error) return res.status(500).json({ error: 'MANIFEST_SAVE_FAILED' });
  await recordAudit(req, 'EVIDENCE_MANIFEST_CREATED', `${cameraCode} ${startTime} - ${endTime}`);
  res.status(201).json({ ...data, note: 'Manifest metadata saved. Connect evidence storage and video processing before calling this an evidence export.' });
});

app.post('/api/v1/webhooks/ai-analytics', requireSupabase, async (req, res) => {
  const suppliedSecret = req.headers['x-ai-webhook-secret'] || '';
  if (!AI_WEBHOOK_SECRET || suppliedSecret.length !== AI_WEBHOOK_SECRET.length || !crypto.timingSafeEqual(Buffer.from(suppliedSecret), Buffer.from(AI_WEBHOOK_SECRET))) {
    return res.status(401).json({ error: 'INVALID_WEBHOOK_SECRET' });
  }
  const { cameraCode, eventType, severity, confidence, description } = req.body || {};
  if (!cameraCode || !eventType || !['low', 'medium', 'high', 'critical'].includes(String(severity || '').toLowerCase())) {
    return res.status(400).json({ error: 'INVALID_AI_EVENT' });
  }
  const alertCode = `ALT-${Date.now()}`;
  const { data, error } = await supabase.from('alerts').insert({
    alert_code: alertCode, camera_code: cameraCode, alert_type: eventType,
    severity: String(severity).toLowerCase(), confidence: Number.isFinite(Number(confidence)) ? Number(confidence) : null,
    description: description || 'AI event received from configured webhook.', occurred_at: new Date().toISOString()
  }).select('id,alert_code').single();
  if (error) return res.status(500).json({ error: 'AI_EVENT_SAVE_FAILED' });
  res.status(201).json({ received: true, alert: data });
});

app.get('/api/v1/audit-logs', requireSupabase, requireAuth(['super_admin', 'auditor']), async (req, res) => {
  const { data, error } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(250);
  if (error) return res.status(500).json({ error: 'AUDIT_QUERY_FAILED' });
  res.json({ logs: data });
});

app.use((error, _req, res, _next) => {
  console.error('[Sigma API] Unhandled error:', error.message);
  res.status(500).json({ error: 'INTERNAL_SERVER_ERROR' });
});

app.listen(PORT, () => console.log(`[Sigma API] Listening on port ${PORT}`));
