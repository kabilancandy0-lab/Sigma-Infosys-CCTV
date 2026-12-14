'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const SUPABASE = window.SIGMA_CONFIG || {};
const supabaseConfigured = Boolean(SUPABASE.supabaseUrl && SUPABASE.supabaseAnonKey);

let appMode = 'demo';
let accessToken = null;
let signedInUser = null;
let currentRole = 'Super Admin';
let currentEmail = 'demo.admin@sigmainfosys.local';
let activePtzCam = null;
let ptzState = { pan: 0, tilt: 0, zoom: 1 };
let lockdownActive = false;
let frameTick = 0;
let animationStarted = false;
let cameras = CAMERAS.map((camera) => ({ ...camera }));
let alerts = INITIAL_ALERTS.map((alert) => ({ ...alert }));
let auditLogs = AUDIT_LOGS.map((entry) => ({ ...entry }));
let demoUsers = [
  { id: 'USR-001', full_name: 'SOC Administrator', email: 'admin@sigmainfosys.local', role: 'Super Admin', created_at: '2026-10-08' },
  { id: 'USR-002', full_name: 'Ravi Kumar', email: 'ravi@sigmainfosys.local', role: 'Security Operator', created_at: '2026-10-10' },
  { id: 'USR-003', full_name: 'Compliance Reviewer', email: 'audit@sigmainfosys.local', role: 'Auditor', created_at: '2026-10-12' }
];
const TITLES = {
  overview: 'Overview', live: 'Live cameras', playback: 'Recordings & evidence', floorplan: 'Site map',
  alerts: 'Incidents & AI alerts', devices: 'Device health', users: 'Access & users', audit: 'Audit trail',
  reports: 'Reports', settings: 'Settings'
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function initials(value) {
  return String(value || 'User').split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('') || 'U';
}
function roleLabel(value) {
  return ({ super_admin: 'Super Admin', security_operator: 'Security Operator', auditor: 'Auditor' })[value] || value || 'Security Operator';
}
function roleKey(value) {
  return ({ 'Super Admin': 'super_admin', 'Security Operator': 'security_operator', Auditor: 'auditor' })[value] || value;
}
function isAuditor() { return currentRole === 'Auditor'; }
function canOperate() { return currentRole === 'Super Admin' || currentRole === 'Security Operator'; }
function canAdmin() { return currentRole === 'Super Admin'; }
function nowIST() { return new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }); }
function timeOnly() { return new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }) + ' IST'; }
function readableDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
}
function toast(message, type = 'success') {
  if ($('#toast-toggle') && !$('#toast-toggle').checked) return;
  const region = $('#toast-region');
  const item = document.createElement('div');
  item.className = `toast ${type}`;
  item.textContent = message;
  region.appendChild(item);
  window.setTimeout(() => item.remove(), 3400);
}
function setAuthMessage(message, isError = true) {
  const node = $('#auth-message');
  node.textContent = message || '';
  node.style.color = isError ? 'var(--red)' : 'var(--green)';
}
function setBusy(button, busy, label = 'Please wait…') {
  if (!button) return;
  if (busy) {
    button.dataset.originalLabel = button.innerHTML;
    button.disabled = true;
    button.textContent = label;
  } else {
    button.disabled = false;
    if (button.dataset.originalLabel) button.innerHTML = button.dataset.originalLabel;
  }
}

async function supabaseRequest(path, options = {}) {
  const base = String(SUPABASE.supabaseUrl || '').replace(/\/$/, '');
  const headers = {
    apikey: SUPABASE.supabaseAnonKey,
    'Content-Type': 'application/json',
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    ...(options.headers || {})
  };
  const response = await fetch(`${base}${path}`, { ...options, headers });
  const raw = await response.text();
  let payload = null;
  try { payload = raw ? JSON.parse(raw) : null; } catch { payload = raw; }
  if (!response.ok) {
    const message = payload?.msg || payload?.message || payload?.error_description || payload?.hint || payload?.error || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return payload;
}
async function supabaseSignIn(email, password) {
  const base = String(SUPABASE.supabaseUrl).replace(/\/$/, '');
  const response = await fetch(`${base}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: SUPABASE.supabaseAnonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.msg || payload.message || payload.error_description || 'Sign in failed. Check your account details.');
  accessToken = payload.access_token;
  signedInUser = payload.user;
  const profileRows = await supabaseRequest(`/rest/v1/profiles?select=id,email,full_name,role&id=eq.${encodeURIComponent(signedInUser.id)}`);
  if (!profileRows?.length) throw new Error('No workspace profile exists for this user. Ask an administrator to provision your profile.');
  const profile = profileRows[0];
  currentRole = roleLabel(profile.role);
  currentEmail = profile.email || email;
  return profile;
}
function cameraFromRemote(row) {
  return {
    id: row.camera_code,
    name: row.name,
    zone: row.zone,
    ip: row.ip_address || '—',
    mac: row.mac_address || '—',
    res: row.resolution || '—',
    bitrate: row.bitrate_mbps == null ? '—' : `${row.bitrate_mbps} Mbps`,
    fw: row.firmware || '—',
    status: row.status || 'Unknown',
    x: Number(row.position_x || 100),
    y: Number(row.position_y || 100),
    alert: Boolean(row.alert),
    _dbId: row.id
  };
}
function alertFromRemote(row) {
  return {
    id: row.alert_code || row.id,
    camId: row.camera_code || '—',
    type: row.alert_type,
    severity: String(row.severity || 'medium').toUpperCase(),
    time: readableDate(row.occurred_at),
    desc: row.description || '',
    ack: Boolean(row.acknowledged),
    _dbId: row.id
  };
}
async function loadRemoteWorkspace() {
  const logsRequest = (currentRole === 'Super Admin' || currentRole === 'Auditor')
    ? supabaseRequest('/rest/v1/audit_logs?select=*&order=created_at.desc&limit=100')
    : Promise.resolve([]);
  const [remoteCameras, remoteAlerts, remoteLogs] = await Promise.all([
    supabaseRequest('/rest/v1/cameras?select=*&order=created_at.asc'),
    supabaseRequest('/rest/v1/alerts?select=*&order=occurred_at.desc&limit=100'),
    logsRequest
  ]);
  cameras = (remoteCameras || []).map(cameraFromRemote);
  alerts = (remoteAlerts || []).map(alertFromRemote);
  auditLogs = (remoteLogs || []).map((row) => ({
    time: readableDate(row.created_at), user: `${row.user_email || 'Unknown'} (${roleLabel(row.user_role)})`,
    action: row.action, target: row.target || '—', ip: row.source_ip || '—'
  }));
  if (canAdmin()) {
    const profiles = await supabaseRequest('/rest/v1/profiles?select=id,email,full_name,role,created_at&order=created_at.asc');
    demoUsers = (profiles || []).map((row) => ({ ...row, role: roleLabel(row.role) }));
  } else {
    demoUsers = [{ id: signedInUser.id, full_name: signedInUser.user_metadata?.full_name || currentEmail, email: currentEmail, role: currentRole, created_at: '' }];
  }
}

async function writeRemoteAudit(action, target) {
  if (appMode !== 'supabase' || !signedInUser) return;
  try {
    await supabaseRequest('/rest/v1/audit_logs', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ user_id: signedInUser.id, user_email: currentEmail, user_role: roleKey(currentRole), action, target, source_ip: null })
    });
  } catch (error) {
    console.warn('Audit insert did not complete:', error.message);
  }
}
function logAudit(action, target) {
  const row = { time: timeOnly(), user: `${currentEmail} (${currentRole})`, action, target, ip: 'Session / browser' };
  auditLogs.unshift(row);
  auditLogs = auditLogs.slice(0, 250);
  renderAuditTable();
  renderOverviewActivity();
  writeRemoteAudit(action, target);
}

function showApplication(profile = null) {
  $('#auth-gate').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
  $('#profile-name').textContent = profile?.full_name || currentEmail.split('@')[0] || 'Workspace user';
  $('#profile-role').textContent = currentRole;
  $('#profile-avatar').textContent = initials(profile?.full_name || currentEmail);
  $('#connection-label').textContent = appMode === 'supabase' ? 'SUPABASE CONNECTED' : 'DEMO ENVIRONMENT';
  $('#footer-environment').textContent = appMode === 'supabase' ? 'Connected workspace' : 'Demo workspace';
  $('#supabase-config-status').textContent = appMode === 'supabase' ? 'Connected to your configured project' : 'Not configured · local demo';
  $('#supabase-status-chip').textContent = appMode === 'supabase' ? 'CONNECTED' : 'NOT CONNECTED';
  $('#supabase-status-chip').className = `status-chip ${appMode === 'supabase' ? 'success' : 'neutral'}`;
  $('#add-user-btn').disabled = appMode === 'supabase' || !canAdmin();
  $('#add-user-btn').title = appMode === 'supabase' ? 'Create/invite users in Supabase Auth, then assign their profile role.' : (!canAdmin() ? 'Only Super Admin can add demo users.' : 'Add a demo-only member.');
  if (appMode === 'supabase') $('#add-user-btn').textContent = 'User invites · Supabase Auth';
  else $('#add-user-btn').textContent = '＋ Add demo user';
  $$('[data-tab="users"]').forEach((node) => node.classList.toggle('hidden', !canAdmin()));
  initPortal();
}

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('#signin-btn');
  if (!supabaseConfigured) {
    setAuthMessage('Supabase is not configured. Use the clearly labelled local demo workspace below.', true);
    return;
  }
  setBusy(button, true, 'Signing in…');
  setAuthMessage('');
  try {
    appMode = 'supabase';
    const profile = await supabaseSignIn($('#corp-email').value.trim(), $('#corp-pass').value);
    await loadRemoteWorkspace();
    currentEmail = profile.email || $('#corp-email').value.trim();
    showApplication(profile);
    logAudit('AUTH_SIGN_IN', 'Workspace session started');
  } catch (error) {
    accessToken = null;
    signedInUser = null;
    appMode = 'demo';
    setAuthMessage(error.message || 'Unable to sign in.');
  } finally {
    setBusy(button, false);
  }
});
$('#demo-login-btn').addEventListener('click', () => {
  appMode = 'demo';
  accessToken = null;
  signedInUser = null;
  currentRole = $('#demo-role').value;
  lockdownActive = false;
  $('#lockdown-btn').textContent = '◈ Lockdown simulation';
  currentEmail = currentRole === 'Super Admin' ? 'admin@sigmainfosys.local' : currentRole === 'Auditor' ? 'audit@sigmainfosys.local' : 'ravi@sigmainfosys.local';
  cameras = CAMERAS.map((camera) => ({ ...camera }));
  alerts = INITIAL_ALERTS.map((alert) => ({ ...alert }));
  auditLogs = AUDIT_LOGS.map((entry) => ({ ...entry }));
  setAuthMessage('', false);
  showApplication({ full_name: currentRole === 'Super Admin' ? 'SOC Administrator' : currentRole === 'Auditor' ? 'Compliance Reviewer' : 'Ravi Kumar' });
  logAudit('DEMO_SESSION_STARTED', `${currentRole} preview session`);
  toast('Demo workspace opened. Sample data only.', 'success');
});
$('#toggle-password').addEventListener('click', () => {
  const input = $('#corp-pass');
  input.type = input.type === 'password' ? 'text' : 'password';
  $('#toggle-password').textContent = input.type === 'password' ? 'Show' : 'Hide';
});
$('#logout-btn').addEventListener('click', async () => {
  if (appMode === 'supabase' && accessToken) {
    try { await supabaseRequest('/auth/v1/logout', { method: 'POST' }); } catch (error) { console.warn('Remote sign-out:', error.message); }
  }
  accessToken = null;
  signedInUser = null;
  currentRole = 'Super Admin';
  appMode = 'demo';
  $('#app-shell').classList.add('hidden');
  $('#auth-gate').classList.remove('hidden');
  $('#corp-pass').value = '';
  setAuthMessage('');
});

// Navigation and responsive sidebar.
function navigate(tab) {
  if (!TITLES[tab]) return;
  if (tab === 'users' && !canAdmin()) { toast('User management is restricted to Super Admin.', 'error'); return; }
  $$('.nav-item[data-tab]').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
  $$('.tab-content').forEach((section) => section.classList.toggle('active', section.id === `tab-${tab}`));
  $('#page-title').textContent = TITLES[tab];
  $('#breadcrumb-current').textContent = TITLES[tab].toUpperCase();
  $('#sidebar').classList.remove('mobile-open');
  if (tab === 'live') renderCameraGrid();
}
$$('.nav-item[data-tab]').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.tab)));
$$('[data-go-tab]').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.goTab)));
$('#mobile-menu-btn').addEventListener('click', () => $('#sidebar').classList.toggle('mobile-open'));
updateClock();
window.setInterval(updateClock, 1000);
function updateClock() {
  const date = new Date();
  $('#clock-ist').textContent = date.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false });
}

// Camera view and device controls.
function renderCameraGrid() {
  const zone = $('#zone-filter').value;
  const search = $('#camera-search').value.trim().toLowerCase();
  const filtered = cameras.filter((camera) => (zone === 'ALL' || camera.zone === zone) && `${camera.id} ${camera.name} ${camera.zone}`.toLowerCase().includes(search));
  const grid = $('#camera-grid');
  grid.innerHTML = '';
  filtered.forEach((camera) => {
    const card = document.createElement('article');
    card.className = `cam-card ${camera.alert ? 'alert-border' : ''}`;
    const isAlert = Boolean(camera.alert);
    card.innerHTML = `
      <div class="cam-preview"><canvas id="canvas-${escapeHtml(camera.id)}" class="cam-canvas" width="480" height="270" aria-label="Simulated preview for ${escapeHtml(camera.name)}"></canvas>
        <span class="cam-live-label"><i></i> PREVIEW · ${escapeHtml(camera.id)}</span>${isAlert ? '<span class="cam-alert-label">ATTENTION</span>' : ''}</div>
      <div class="cam-footer"><div class="cam-meta"><strong>${escapeHtml(camera.name)}</strong><small>${escapeHtml(camera.id)} · ${escapeHtml(camera.zone)} · ${escapeHtml(camera.res)}</small></div>
        <div class="cam-card-actions"><button class="btn btn-outline btn-sm" data-inspect-camera="${escapeHtml(camera.id)}" type="button">Inspect</button>${canAdmin() ? `<button class="btn btn-ghost btn-sm" data-edit-camera="${escapeHtml(camera.id)}" type="button">Edit</button>` : ''}</div></div>`;
    grid.appendChild(card);
  });
  if (!filtered.length) grid.innerHTML = '<div class="panel" style="padding:25px;color:#758198;font-size:12px">No cameras match your search.</div>';
  $$('[data-inspect-camera]').forEach((button) => button.addEventListener('click', () => openPtzModal(button.dataset.inspectCamera)));
  $$('[data-edit-camera]').forEach((button) => button.addEventListener('click', () => openCameraModal(button.dataset.editCamera)));
  $('#nav-camera-count').textContent = String(cameras.length).padStart(2, '0');
}
$('#zone-filter').addEventListener('change', renderCameraGrid);
$('#camera-search').addEventListener('input', renderCameraGrid);
$$('.layout-btn').forEach((button) => button.addEventListener('click', () => {
  $$('.layout-btn').forEach((item) => item.classList.remove('active'));
  button.classList.add('active');
  $('#camera-grid').className = `camera-grid grid-${button.dataset.grid}`;
}));
$('#refresh-cameras-btn').addEventListener('click', async () => {
  if (appMode === 'supabase') {
    try {
      const rows = await supabaseRequest('/rest/v1/cameras?select=*&order=created_at.asc');
      cameras = (rows || []).map(cameraFromRemote);
    } catch (error) { toast(`Refresh failed: ${error.message}`, 'error'); return; }
  }
  renderCameraGrid(); renderDeviceTable(); renderOverview(); toast('Camera list refreshed.');
});
$('#lockdown-btn').addEventListener('click', () => {
  if (!canOperate()) { toast('Your role is read-only.', 'error'); return; }
  if (appMode !== 'demo') { toast('Door-lock and facility control requires an authorized physical access-control integration.', 'error'); return; }
  if (!window.confirm(lockdownActive ? 'Clear the demo lockdown state?' : 'Enable a visual-only demo lockdown state? No doors or devices will be controlled.')) return;
  lockdownActive = !lockdownActive;
  $('#lockdown-btn').textContent = lockdownActive ? '◇ Clear demo lockdown' : '◈ Lockdown simulation';
  logAudit(lockdownActive ? 'DEMO_LOCKDOWN_ENABLED' : 'DEMO_LOCKDOWN_CLEARED', 'Local UI simulation only');
  toast(lockdownActive ? 'Visual demo lockdown enabled. No hardware was controlled.' : 'Demo lockdown state cleared.');
});

function openPtzModal(cameraId) {
  const camera = cameras.find((item) => item.id === cameraId);
  if (!camera) return;
  activePtzCam = camera;
  ptzState = { pan: 0, tilt: 0, zoom: 1 };
  $('#ptz-zoom').value = '1';
  $('#zoom-val').textContent = '1.0×';
  $('#ptz-cam-title').textContent = `${camera.id} · ${camera.name}`;
  $('#ptz-camera-code').textContent = camera.id;
  $('#ptz-feedback').textContent = '';
  $$('[data-ptz]').forEach((button) => { button.disabled = isAuditor(); });
  $('#ptz-zoom').disabled = isAuditor();
  $('#snapshot-btn').disabled = isAuditor();
  $('#ptz-modal').classList.remove('hidden');
  logAudit('CAMERA_INSPECT_OPENED', camera.id);
}
$('#close-ptz-btn').addEventListener('click', () => { activePtzCam = null; $('#ptz-modal').classList.add('hidden'); });
$$('[data-ptz]').forEach((button) => button.addEventListener('click', () => {
  if (!activePtzCam) return;
  if (isAuditor()) { $('#ptz-feedback').textContent = 'Read-only role: camera controls are disabled.'; return; }
  const direction = button.dataset.ptz;
  if (direction === 'up') ptzState.tilt = Math.max(-120, ptzState.tilt - 15);
  if (direction === 'down') ptzState.tilt = Math.min(120, ptzState.tilt + 15);
  if (direction === 'left') ptzState.pan = Math.max(-160, ptzState.pan - 20);
  if (direction === 'right') ptzState.pan = Math.min(160, ptzState.pan + 20);
  if (direction === 'reset') ptzState = { pan: 0, tilt: 0, zoom: 1 };
  $('#ptz-zoom').value = String(ptzState.zoom);
  $('#zoom-val').textContent = `${ptzState.zoom.toFixed(1)}×`;
  $('#ptz-feedback').textContent = `Preview position: pan ${ptzState.pan}, tilt ${ptzState.tilt}. No hardware command was sent.`;
  logAudit('LOCAL_PREVIEW_CONTROL', `${activePtzCam.id} · ${direction}`);
}));
$('#ptz-zoom').addEventListener('input', (event) => {
  if (isAuditor()) return;
  ptzState.zoom = Number(event.target.value);
  $('#zoom-val').textContent = `${ptzState.zoom.toFixed(1)}×`;
});
$('#snapshot-btn').addEventListener('click', () => {
  const canvas = $('#ptz-canvas');
  if (!activePtzCam || !canvas) return;
  canvas.toBlob((blob) => {
    if (!blob) { toast('Could not create preview snapshot.', 'error'); return; }
    downloadBlob(blob, `${activePtzCam.id}-preview-snapshot.png`);
    $('#ptz-feedback').textContent = 'Preview image downloaded. This is generated sample footage, not CCTV evidence.';
    logAudit('PREVIEW_SNAPSHOT_DOWNLOADED', activePtzCam.id);
  }, 'image/png');
});

// Canvas renderer: intentionally demonstrates layout only, not live video or analytics.
function animateFeeds() {
  frameTick += 1;
  cameras.forEach((camera, index) => {
    const canvas = document.getElementById(`canvas-${camera.id}`);
    if (canvas) drawSurveillanceFrame(canvas, camera, index, frameTick, false);
  });
  const playbackCanvas = $('#playback-canvas');
  if (playbackCanvas) {
    const selected = $('#playback-cam-select')?.value || cameras[0]?.id;
    const camera = cameras.find((item) => item.id === selected) || cameras[0];
    if (camera) drawSurveillanceFrame(playbackCanvas, camera, 0, frameTick, true);
  }
  if (activePtzCam && $('#ptz-modal') && !$('#ptz-modal').classList.contains('hidden')) drawSurveillanceFrame($('#ptz-canvas'), activePtzCam, 1, frameTick, false, ptzState);
  window.requestAnimationFrame(animateFeeds);
}
function drawSurveillanceFrame(canvas, camera, seed, tick, isPlayback, ptz = null) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.save();
  ctx.fillStyle = camera.zone === 'Server Room' ? '#0b1728' : '#101d2f';
  ctx.fillRect(0, 0, w, h);
  const gradient = ctx.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, 'rgba(52,91,139,.25)');
  gradient.addColorStop(1, 'rgba(7,17,30,.05)');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, w, h);
  if (ptz) { ctx.translate(w / 2 + ptz.pan, h / 2 + ptz.tilt); ctx.scale(ptz.zoom, ptz.zoom); ctx.translate(-w / 2, -h / 2); }
  ctx.strokeStyle = 'rgba(123,160,205,.12)'; ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 0; y < h; y += 36) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  ctx.fillStyle = 'rgba(93,128,169,.17)';
  ctx.fillRect(w * .08, h * .18, w * .25, h * .45); ctx.fillRect(w * .68, h * .13, w * .22, h * .52);
  ctx.strokeStyle = 'rgba(167,194,224,.18)'; ctx.strokeRect(w * .08, h * .18, w * .25, h * .45); ctx.strokeRect(w * .68, h * .13, w * .22, h * .52);
  const speed = isPlayback ? Number($('#playback-speed')?.value || 1) : 1;
  const px = ((tick * 1.12 * speed + seed * 76) % Math.max(1, (w - 90))) + 35;
  const py = h * .62 + Math.sin(tick * .035 + seed) * 12;
  ctx.fillStyle = '#85b9e8'; ctx.beginPath(); ctx.arc(px + 10, py - 10, 6, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(px + 4, py - 3, 13, 26);
  const boxColor = camera.alert ? '#e36a72' : '#65cba3';
  ctx.strokeStyle = boxColor; ctx.lineWidth = 1.5; ctx.strokeRect(px - 5, py - 23, 31, 52);
  ctx.fillStyle = boxColor; ctx.font = '10px monospace'; ctx.fillText(camera.alert ? 'REVIEW EVENT' : 'SUBJECT', px - 5, py - 28);
  ctx.restore();
  ctx.fillStyle = 'rgba(4,12,22,.72)'; ctx.fillRect(8, 8, Math.min(w - 16, 186), 21);
  ctx.fillStyle = '#d4e4f7'; ctx.font = '10px monospace'; ctx.fillText(`${camera.id}  ·  ${isPlayback ? 'ARCHIVE PREVIEW' : 'SIMULATED FEED'}`, 15, 22);
  ctx.fillStyle = 'rgba(5,12,22,.58)'; ctx.fillRect(w - 91, h - 23, 83, 15);
  ctx.fillStyle = '#9aafc8'; ctx.font = '8px monospace'; ctx.fillText(nowIST().split(',')[1]?.trim() || 'SAMPLE', w - 85, h - 12);
  if (lockdownActive) { ctx.fillStyle = 'rgba(183,54,65,.18)'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#ffd1d4'; ctx.font = 'bold 13px sans-serif'; ctx.fillText('DEMO LOCKDOWN STATE', 12, h - 34); }
}

// Playback and evidence manifest.
function initPlayback() {
  const select = $('#playback-cam-select');
  const chosen = select.value;
  select.innerHTML = cameras.map((camera) => `<option value="${escapeHtml(camera.id)}">${escapeHtml(camera.id)} · ${escapeHtml(camera.name)}</option>`).join('');
  if (cameras.some((camera) => camera.id === chosen)) select.value = chosen;
  select.onchange = () => {
    const camera = cameras.find((item) => item.id === select.value);
    if (camera) $('#playback-cam-title').textContent = `${camera.id} · ${camera.name}`;
  };
  const scrubber = $('#timeline-scrubber');
  scrubber.oninput = () => {
    const mins = Number(scrubber.value);
    $('#scrubber-time').textContent = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}:00 IST`;
  };
  const events = PLAYBACK_EVENTS.map((event) => `<li><button type="button" data-jump-minute="${event.minute}" data-jump-camera="${escapeHtml(event.cam)}"><span class="event-time">${escapeHtml(event.time)}</span><span class="event-copy"><strong>${escapeHtml(event.label)}</strong><small>${escapeHtml(event.cam)}</small></span></button></li>`).join('');
  $('#playback-event-list').innerHTML = events;
  $$('[data-jump-minute]').forEach((button) => button.addEventListener('click', () => {
    select.value = button.dataset.jumpCamera; select.dispatchEvent(new Event('change'));
    scrubber.value = button.dataset.jumpMinute; scrubber.dispatchEvent(new Event('input'));
  }));
}
$('#open-export-btn').addEventListener('click', () => {
  const camera = cameras.find((item) => item.id === $('#playback-cam-select').value);
  $('#export-cam-name').value = camera ? `${camera.id} · ${camera.name}` : '';
  $('#share-link-result').classList.add('hidden');
  $('#export-modal').classList.remove('hidden');
});
$('#close-export-btn').addEventListener('click', () => $('#export-modal').classList.add('hidden'));
$('#generate-share-link').addEventListener('click', async () => {
  const cameraId = $('#playback-cam-select').value;
  const startTime = $('#export-start').value;
  const endTime = $('#export-end').value;
  if (!startTime || !endTime || startTime >= endTime) { toast('Choose a valid start and end time.', 'error'); return; }
  const payload = { application: 'Sigma Infosys CCTV Portal', type: 'evidence_manifest_only', camera_id: cameraId, camera_name: $('#export-cam-name').value, date: new Date().toISOString().slice(0, 10), start_time_ist: startTime, end_time_ist: endTime, requested_by: currentEmail, requested_at: new Date().toISOString(), note: 'Manifest only. No video file was extracted, signed, uploaded or shared.' };
  const manifestText = JSON.stringify(payload, null, 2);
  const digest = await sha256(manifestText);
  payload.manifest_sha256 = digest;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `evidence-manifest-${cameraId}-${payload.date}.json`);
  if (appMode === 'supabase' && signedInUser) {
    try {
      await supabaseRequest('/rest/v1/evidence_exports', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ camera_code: cameraId, start_time: `${payload.date}T${startTime}:00+05:30`, end_time: `${payload.date}T${endTime}:00+05:30`, manifest_hash: digest, requested_by: signedInUser.id }) });
    } catch (error) { toast(`Manifest downloaded; metadata sync failed: ${error.message}`, 'error'); }
  }
  $('#share-link-result').innerHTML = `<strong>Manifest created and downloaded</strong><span>SHA-256: ${escapeHtml(digest)}</span><br/><span>No real video or expiring share link was created.</span>`;
  $('#share-link-result').classList.remove('hidden');
  logAudit('EVIDENCE_MANIFEST_CREATED', `${cameraId} · ${startTime}–${endTime}`);
});
async function sha256(text) {
  if (!crypto?.subtle) return 'unavailable-in-this-browser';
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Floor plan.
function renderFloorPlan() {
  const group = $('#svg-camera-nodes');
  group.innerHTML = '';
  cameras.forEach((camera) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    node.setAttribute('class', 'camera-map-node');
    node.setAttribute('role', 'button');
    node.setAttribute('tabindex', '0');
    node.setAttribute('aria-label', `Inspect ${camera.id} ${camera.name}`);
    node.addEventListener('click', () => openPtzModal(camera.id));
    node.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') openPtzModal(camera.id); });
    const wedge = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    wedge.setAttribute('d', `M${camera.x} ${camera.y} l45 -24 l0 48 Z`);
    wedge.setAttribute('fill', camera.alert ? 'rgba(207,77,86,.20)' : 'rgba(67,125,211,.20)');
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('cx', camera.x); dot.setAttribute('cy', camera.y); dot.setAttribute('r', '7');
    dot.setAttribute('fill', camera.alert ? '#d45b64' : '#49b68a'); dot.setAttribute('stroke', '#dce7f5'); dot.setAttribute('stroke-width', '2');
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', camera.x - 15); label.setAttribute('y', camera.y + 21); label.textContent = camera.id;
    node.append(wedge, dot, label); group.appendChild(node);
  });
}

// Incidents and acknowledgements.
function renderAlerts() {
  const container = $('#alerts-container');
  const openCount = alerts.filter((item) => !item.ack).length;
  $('#alert-badge').textContent = String(openCount);
  $('#alerts-total').textContent = String(alerts.length).padStart(2, '0');
  $('#alerts-open').textContent = String(openCount).padStart(2, '0');
  $('#alerts-ack').textContent = String(alerts.length - openCount).padStart(2, '0');
  $('#metric-alerts').textContent = String(openCount).padStart(2, '0');
  $('#notification-dot').style.display = openCount ? 'block' : 'none';
  container.innerHTML = alerts.map((item) => {
    const severity = String(item.severity || 'MEDIUM').toLowerCase();
    return `<article class="alert-card ${severity === 'critical' ? 'critical' : ''} ${item.ack ? 'ack' : ''}"><div class="alert-top"><strong>${escapeHtml(item.id)} · ${escapeHtml(item.camId)}</strong><span>${escapeHtml(item.time)}</span></div><div class="alert-title"><h4>${escapeHtml(item.type)}</h4><span class="severity-pill ${escapeHtml(severity)}">${escapeHtml(item.severity)}</span></div><p>${escapeHtml(item.desc)}</p><div class="alert-card-foot"><small>${item.ack ? 'Acknowledged' : 'Awaiting review'}</small><button class="btn ${item.ack ? 'btn-ghost' : 'btn-outline'} btn-sm" data-ack-alert="${escapeHtml(item.id)}" type="button" ${item.ack || isAuditor() ? 'disabled' : ''}>${item.ack ? '✓ Acknowledged' : 'Acknowledge'}</button></div></article>`;
  }).join('') || '<div class="panel" style="padding:24px;color:#758198">No incidents are currently available.</div>';
  $$('[data-ack-alert]').forEach((button) => button.addEventListener('click', () => ackAlert(button.dataset.ackAlert)));
}
async function ackAlert(id) {
  if (!canOperate()) { toast('Your role is read-only.', 'error'); return; }
  const item = alerts.find((alert) => alert.id === id);
  if (!item || item.ack) return;
  if (appMode === 'supabase') {
    try { await supabaseRequest(`/rest/v1/alerts?alert_code=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ acknowledged: true, acknowledged_by: signedInUser.id, acknowledged_at: new Date().toISOString() }) }); }
    catch (error) { toast(`Could not acknowledge alert: ${error.message}`, 'error'); return; }
  }
  item.ack = true;
  logAudit('ALERT_ACKNOWLEDGED', `${item.id} (${item.camId})`);
  renderAlerts(); renderOverview(); toast('Incident acknowledged.');
}
$('#simulate-alert-btn').addEventListener('click', () => {
  if (appMode !== 'demo') { toast('AI event ingestion must be sent by a trusted edge/webhook service, not the browser.', 'error'); return; }
  if (!canOperate()) { toast('Your role is read-only.', 'error'); return; }
  const camera = cameras[Math.floor(Math.random() * Math.max(cameras.length, 1))];
  if (!camera) return;
  const alert = { id: `ALT-${Date.now().toString().slice(-6)}`, camId: camera.id, type: 'Perimeter motion anomaly', severity: 'HIGH', time: timeOnly(), desc: `Demo event generated for ${camera.name}. This is sample data, not an AI detection.`, ack: false };
  alerts.unshift(alert); renderAlerts(); renderOverview(); logAudit('DEMO_ALERT_GENERATED', `${alert.id} · ${camera.id}`); toast('Demo alert added.');
});

// Device fleet.
function renderDeviceTable() {
  const query = ($('#device-search')?.value || '').trim().toLowerCase();
  const shown = cameras.filter((camera) => `${camera.id} ${camera.name} ${camera.zone} ${camera.ip}`.toLowerCase().includes(query));
  $('#device-table-body').innerHTML = shown.map((camera) => `<tr><td><strong>${escapeHtml(camera.id)}</strong></td><td>${escapeHtml(camera.name)}<br/><small style="color:#98a3b3">${escapeHtml(camera.zone)}</small></td><td><code>${escapeHtml(camera.ip || '—')}</code><br/><small>${escapeHtml(camera.mac || '')}</small></td><td>${escapeHtml(camera.res || '—')}</td><td>${escapeHtml(camera.bitrate || '—')}</td><td>${escapeHtml(camera.fw || '—')}</td><td><span class="status-chip ${String(camera.status).toLowerCase() === 'online' ? 'online' : 'warning'}">${escapeHtml(camera.status || 'Unknown')}</span></td><td>${canAdmin() ? `<button class="table-action" data-edit-camera="${escapeHtml(camera.id)}" type="button">Edit</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8">No devices found.</td></tr>';
  $$('[data-edit-camera]').forEach((button) => button.addEventListener('click', () => openCameraModal(button.dataset.editCamera)));
  const online = cameras.filter((item) => String(item.status).toLowerCase() === 'online').length;
  $('#device-total').textContent = String(cameras.length).padStart(2, '0');
  $('#device-online').textContent = String(online).padStart(2, '0');
  $('#device-attention').textContent = String(cameras.length - online).padStart(2, '0');
  $('#metric-online').innerHTML = `${String(online).padStart(2, '0')} <small>/ ${String(cameras.length).padStart(2, '0')}</small>`;
  $('#online-foot').textContent = online === cameras.length ? 'All connected' : 'Check devices';
}
$('#device-search').addEventListener('input', renderDeviceTable);

// Camera create/update.
function openCameraModal(cameraId = '') {
  if (!canAdmin()) { toast('Only Super Admin can manage cameras.', 'error'); return; }
  const camera = cameras.find((item) => item.id === cameraId);
  $('#camera-modal-title').textContent = camera ? 'Edit camera' : 'Add camera';
  $('#delete-camera-btn').classList.toggle('hidden', !camera);
  $('#camera-edit-id').value = camera?.id || '';
  $('#camera-name').value = camera?.name || '';
  $('#camera-zone').value = camera?.zone || 'HQ Lobby';
  $('#camera-resolution').value = camera?.res || '4K UHD / 30fps';
  $('#camera-ip').value = camera?.ip || '';
  $('#camera-bitrate').value = String(camera?.bitrate || '').replace(' Mbps', '');
  $('#camera-modal').classList.remove('hidden');
}
$('#add-camera-btn').addEventListener('click', () => openCameraModal());
$('#camera-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!canAdmin()) return;
  const oldId = $('#camera-edit-id').value;
  const existing = cameras.find((camera) => camera.id === oldId);
  const code = oldId || `CAM-${String(Math.max(0, ...cameras.map((camera) => Number(String(camera.id).replace(/\D/g, '')) || 0)) + 1).padStart(2, '0')}`;
  const bitrateRaw = $('#camera-bitrate').value.trim();
  const next = { id: code, name: $('#camera-name').value.trim(), zone: $('#camera-zone').value, res: $('#camera-resolution').value, ip: $('#camera-ip').value.trim() || '—', mac: existing?.mac || '—', bitrate: bitrateRaw ? `${bitrateRaw.replace(/ Mbps$/i, '')} Mbps` : '—', fw: existing?.fw || 'Pending', status: existing?.status || 'Offline', x: existing?.x ?? 100, y: existing?.y ?? 100, alert: existing?.alert || false, _dbId: existing?._dbId };
  if (appMode === 'supabase') {
    try {
      const row = { camera_code: code, name: next.name, zone: next.zone, ip_address: next.ip === '—' ? null : next.ip, resolution: next.res, bitrate_mbps: Number.parseFloat(bitrateRaw) || null, firmware: next.fw, status: next.status, alert: next.alert, position_x: next.x, position_y: next.y };
      if (existing) await supabaseRequest(`/rest/v1/cameras?camera_code=eq.${encodeURIComponent(code)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });
      else await supabaseRequest('/rest/v1/cameras', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });
    } catch (error) { toast(`Camera could not be saved: ${error.message}`, 'error'); return; }
  }
  if (existing) Object.assign(existing, next); else cameras.push(next);
  $('#camera-modal').classList.add('hidden');
  renderCameraGrid(); renderDeviceTable(); renderFloorPlan(); renderOverview();
  logAudit(existing ? 'CAMERA_UPDATED' : 'CAMERA_CREATED', code);
  toast(existing ? 'Camera updated.' : 'Camera added.');
});
$('#delete-camera-btn').addEventListener('click', async () => {
  const cameraId = $('#camera-edit-id').value;
  if (!cameraId || !canAdmin()) return;
  if (!window.confirm(`Remove ${cameraId} from the camera registry?`)) return;
  if (appMode === 'supabase') {
    try { await supabaseRequest(`/rest/v1/cameras?camera_code=eq.${encodeURIComponent(cameraId)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); }
    catch (error) { toast(`Camera could not be deleted: ${error.message}`, 'error'); return; }
  }
  cameras = cameras.filter((camera) => camera.id !== cameraId);
  $('#camera-modal').classList.add('hidden');
  renderCameraGrid(); renderDeviceTable(); renderFloorPlan(); renderOverview(); initPlayback();
  logAudit('CAMERA_REMOVED', cameraId); toast('Camera removed from registry.');
});

// User directory: browser-local only in demo; production invitations belong in Supabase Auth.
function renderUsers() {
  const tbody = $('#users-table-body');
  tbody.innerHTML = demoUsers.map((user) => `<tr><td><div class="user-cell"><span class="avatar">${escapeHtml(initials(user.full_name))}</span><div><strong>${escapeHtml(user.full_name)}</strong><small>${escapeHtml(user.id)}</small></div></div></td><td>${escapeHtml(user.email)}</td><td><span class="role-pill">${escapeHtml(user.role)}</span></td><td><span class="status-chip online">ACTIVE</span></td><td>${escapeHtml(user.created_at || '—')}</td><td>${appMode === 'demo' && canAdmin() && user.id !== 'USR-001' ? `<button class="table-action" data-remove-user="${escapeHtml(user.id)}" type="button">Remove</button>` : ''}</td></tr>`).join('');
  $('#user-count-label').textContent = `${demoUsers.length} ${appMode === 'demo' ? 'sample/demo members' : 'workspace profiles'}`;
  $$('[data-remove-user]').forEach((button) => button.addEventListener('click', () => {
    demoUsers = demoUsers.filter((user) => user.id !== button.dataset.removeUser);
    renderUsers(); logAudit('DEMO_USER_REMOVED', button.dataset.removeUser); toast('Demo user removed.');
  }));
}
$('#add-user-btn').addEventListener('click', () => {
  if (appMode === 'supabase') { toast('Create the account in Supabase Auth, then assign its role in public.profiles.', 'error'); return; }
  if (!canAdmin()) { toast('Only Super Admin can add demo users.', 'error'); return; }
  $('#user-form').reset(); $('#user-modal').classList.remove('hidden');
});
$('#user-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const email = $('#user-email').value.trim();
  if (demoUsers.some((user) => user.email.toLowerCase() === email.toLowerCase())) { toast('A user with that email already exists.', 'error'); return; }
  const user = { id: `USR-${String(Date.now()).slice(-5)}`, full_name: $('#user-name').value.trim(), email, role: $('#user-role').value, created_at: new Date().toISOString().slice(0, 10) };
  demoUsers.push(user); $('#user-modal').classList.add('hidden'); renderUsers(); logAudit('DEMO_USER_ADDED', `${user.email} · ${user.role}`); toast('Demo user added to this session.');
});

// Audit and overview.
function renderAuditTable() {
  const search = ($('#audit-search')?.value || '').toLowerCase().trim();
  const filtered = auditLogs.filter((item) => `${item.time} ${item.user} ${item.action} ${item.target} ${item.ip}`.toLowerCase().includes(search));
  $('#audit-table-body').innerHTML = filtered.map((item) => `<tr><td>${escapeHtml(item.time)}</td><td>${escapeHtml(item.user)}</td><td><code>${escapeHtml(item.action)}</code></td><td>${escapeHtml(item.target)}</td><td>${escapeHtml(item.ip)}</td></tr>`).join('') || '<tr><td colspan="5">No audit entries match.</td></tr>';
  $('#audit-count-label').textContent = `${filtered.length} entries shown`;
}
$('#audit-search').addEventListener('input', renderAuditTable);
function renderOverviewActivity() {
  $('#overview-audit-body').innerHTML = auditLogs.slice(0, 5).map((item) => `<tr><td>${escapeHtml(item.time)}</td><td>${escapeHtml(item.user)}</td><td>${escapeHtml(item.action)}</td><td>${escapeHtml(item.target)}</td><td><span class="table-result">RECORDED</span></td></tr>`).join('');
}
function renderOverview() { // update dashboard and also metrics shared with other tabs
  const online = cameras.filter((camera) => String(camera.status).toLowerCase() === 'online').length;
  $('#metric-cameras').textContent = String(cameras.length).padStart(2, '0');
  $('#metric-online').innerHTML = `${String(online).padStart(2, '0')} <small>/ ${String(cameras.length).padStart(2, '0')}</small>`;
  $('#metric-alerts').textContent = String(alerts.filter((item) => !item.ack).length).padStart(2, '0');
  $('#online-foot').textContent = online === cameras.length ? 'All connected' : 'Check devices';
  $('#overview-camera-list').innerHTML = cameras.slice(0, 6).map((camera) => `<div class="overview-camera-item"><div class="camera-thumb"></div><div class="overview-camera-text"><strong>${escapeHtml(camera.name)}</strong><small>${escapeHtml(camera.id)} · ${escapeHtml(camera.zone)}</small></div><span class="overview-camera-status">${escapeHtml(camera.status)}</span></div>`).join('');
  $('#overview-alert-list').innerHTML = alerts.slice(0, 4).map((item) => `<div class="overview-alert-item"><span class="alert-marker ${String(item.severity).toLowerCase()}"></span><div class="overview-alert-copy"><strong>${escapeHtml(item.type)}</strong><small>${escapeHtml(item.camId)} · ${escapeHtml(item.ack ? 'Acknowledged' : item.severity)}</small></div><span class="overview-alert-time">${escapeHtml(item.time)}</span></div>`).join('') || '<p class="muted small-text">No incidents to display.</p>';
  renderOverviewActivity();
}

// CSV/JSON exports.
function csvEscape(value) { return `"${String(value ?? '').replace(/"/g, '""')}"`; }
function downloadCsv(filename, headers, rows) {
  const content = [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\r\n');
  downloadBlob(new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8' }), filename);
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename;
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function exportAudit() { downloadCsv('sigma-infosys-audit-trail.csv', ['Timestamp', 'User / Role', 'Action', 'Target', 'Source'], auditLogs.map((item) => [item.time, item.user, item.action, item.target, item.ip])); }
function exportCameras() { downloadCsv('sigma-infosys-camera-inventory.csv', ['Camera ID', 'Name', 'Zone', 'IP', 'MAC', 'Resolution', 'Bitrate', 'Firmware', 'Status'], cameras.map((camera) => [camera.id, camera.name, camera.zone, camera.ip, camera.mac, camera.res, camera.bitrate, camera.fw, camera.status])); }
function exportAlerts() { downloadCsv('sigma-infosys-incident-register.csv', ['Alert ID', 'Camera', 'Type', 'Severity', 'Time', 'Description', 'Acknowledged'], alerts.map((item) => [item.id, item.camId, item.type, item.severity, item.time, item.desc, item.ack])); }
$('#export-audit-csv').addEventListener('click', exportAudit);
$('#export-devices-btn').addEventListener('click', exportCameras);
$('#report-cameras-btn').addEventListener('click', exportCameras);
$('#report-alerts-btn').addEventListener('click', exportAlerts);
$('#report-audit-btn').addEventListener('click', exportAudit);
$('#report-snapshot-btn').addEventListener('click', () => {
  const snapshot = { generated_at: new Date().toISOString(), mode: appMode, camera_count: cameras.length, online_count: cameras.filter((item) => String(item.status).toLowerCase() === 'online').length, open_incidents: alerts.filter((item) => !item.ack).length, acknowledged_incidents: alerts.filter((item) => item.ack).length, data_notice: 'Snapshot of currently loaded portal data. Sample/demo data is not verified operational telemetry.' };
  downloadBlob(new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' }), 'sigma-infosys-operations-snapshot.json');
});

// Notifications and settings.
$('#notifications-btn').addEventListener('click', () => { renderNotifications(); $('#notification-panel').classList.toggle('hidden'); });
$('#close-notifications').addEventListener('click', () => $('#notification-panel').classList.add('hidden'));
function renderNotifications() {
  const unread = alerts.filter((item) => !item.ack).slice(0, 5);
  $('#notification-list').innerHTML = unread.map((item) => `<div class="notification-item"><strong>${escapeHtml(item.type)}</strong><small>${escapeHtml(item.camId)} · ${escapeHtml(item.time)}</small></div>`).join('') || '<p class="muted small-text">No pending incident notifications.</p>';
}
$('#theme-toggle').addEventListener('change', (event) => { document.body.classList.toggle('light-theme', event.target.checked); toast(event.target.checked ? 'Light appearance enabled.' : 'Default appearance enabled.'); });
$('#toast-toggle').checked = true;
$('#compact-toggle').addEventListener('change', (event) => { document.body.classList.toggle('compact-camera', event.target.checked); });
$$('[data-close-modal]').forEach((button) => button.addEventListener('click', () => $(`#${button.dataset.closeModal}`).classList.add('hidden')));
$$('.modal').forEach((modal) => modal.addEventListener('click', (event) => { if (event.target === modal) modal.classList.add('hidden'); }));
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') $$('.modal').forEach((modal) => modal.classList.add('hidden')); });

function renderAuditTableNow() { renderAuditTable(); }
function initPortal() {
  initPlayback(); renderCameraGrid(); renderFloorPlan(); renderAlerts(); renderDeviceTable(); renderUsers(); renderAuditTable(); renderOverview();
  if (!animationStarted) { animationStarted = true; window.requestAnimationFrame(animateFeeds); }
  if (appMode === 'demo' && isAuditor()) {
    $('#add-camera-btn').disabled = true; $('#simulate-alert-btn').disabled = true;
  } else {
    $('#add-camera-btn').disabled = !canAdmin(); $('#simulate-alert-btn').disabled = appMode !== 'demo' || !canOperate();
  }
  $('#open-export-btn').disabled = !canOperate();
  $('#ptt-btn').disabled = true;
  $('#lockdown-btn').disabled = appMode !== 'demo' || !canOperate();
  $('#lockdown-btn').title = appMode === 'demo' ? 'Visual-only demo state; no locks or doors are controlled.' : 'Requires an authorized access-control integration.';
  $('#ptt-btn').title = 'Requires a SIP/intercom integration.';
}
