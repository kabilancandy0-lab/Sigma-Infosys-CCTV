# Architecture & Setup Notes

## Architecture

The application is split into three independent layers:

1. **Browser portal** — static HTML/CSS/JavaScript for the operations UI. Demo mode runs without credentials. When configured, browser sign-in uses Supabase Auth and data requests use the authenticated user's access token with the publishable/anon key.
2. **Supabase database** — an independent project schema in `supabase/schema.sql`. Public-schema tables have RLS enabled. Role authorization is read from the database `profiles` row, not from user-editable metadata.
3. **Optional Express API** — trusted server routes. It verifies JWTs using Supabase Auth, loads the user's profile/role server-side, and keeps the service-role key out of browser assets.

## Role model

| Role | Access |
|---|---|
| `super_admin` | User profiles, cameras, alerts, audit records, system settings and evidence manifest metadata |
| `security_operator` | Camera inventory and operations, incident acknowledgement and own audit writes |
| `auditor` | Read-only camera/incident views and audit-log reads; no PTZ preview actions or camera editing |

New Auth accounts receive `security_operator` by default. Assign `super_admin` only to a verified trusted account using the SQL statement in the root README.

## Camera/video integration

Camera cards are animated generated canvases intended to show the UI layout. To use actual streams, integrate a compatible VMS/NVR or gateway that can securely expose browser-compatible WebRTC/HLS streams. Do not expose camera passwords, RTSP URLs or private network credentials in frontend JavaScript.

PTZ requires an authenticated server-side ONVIF/vendor adapter. SIP intercom requires a supported SIP service/device path. The current portal does not dispatch PTZ, SIP or door-lock commands.

## AI and evidence

The backend includes a webhook route protected by `AI_WEBHOOK_SECRET`, but the sender/analytics platform must be configured separately. Evidence exports in this starter are manifests and database metadata only. To manage genuine footage, implement a recording pipeline and private Storage integration, enforce retention/deletion rules, and issue short-lived signed URLs from a trusted server-side route.

## Deployment and security checklist

- Use a new Supabase project dedicated to this CCTV application.
- Run `supabase/schema.sql` only in that project.
- Confirm all public tables retain RLS and verify policies with separate test accounts for all roles.
- Use HTTPS for every deployed environment.
- Store `SUPABASE_SERVICE_ROLE_KEY` and `AI_WEBHOOK_SECRET` only in trusted server environment variables.
- Keep the Supabase publishable/anon key in the browser only; never ship a service-role/secret key in frontend code.
- Restrict Auth signup/invites to trusted administrators and review password/MFA policy in Supabase Auth settings.
- Configure CORS to the exact deployed frontend origin.
- Add rate limiting, alerting, backups, retention and access reviews before production.
- Validate camera network segmentation and vendor security before exposing a gateway.
- Treat audit events as operational records; for tamper-resistant compliance evidence, use server-side append-only ingestion and external retention/monitoring controls.

## Current implementation status

The starter includes responsive navigation, dashboard KPIs, camera search/zone filtering, view layouts, local preview PTZ, generated map markers, incident acknowledgement, camera CRUD, demo user directory, audit view, CSV/JSON exports, local evidence manifest download, optional Supabase REST/Auth wiring, SQL schema/RLS and an optional trusted API.

Not implemented without external systems: real camera feeds, physical PTZ, SIP/intercom, door-lock control, AI inference, recorded-video playback, video clip extraction, secure share links, push notifications and compliance certification.
