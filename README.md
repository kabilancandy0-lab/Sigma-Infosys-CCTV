# Sigma Infosys — Security Operations Center

A redesigned, responsive CCTV/VMS portal starter with a local demo workspace and an optional connection to a **separate Supabase project**.

## Quick preview

1. Extract this ZIP.
2. Open `index.html` in a current desktop browser.
3. Select a demo access profile and choose **Open demo workspace**.

The demo uses browser-memory sample data. It does not connect to cameras, record actual video, create real users, or contact a cloud storage service. Changes in demo mode are not durable and are reset when the page is reloaded.

## What's included

- Refreshed enterprise-style responsive UI with navigation and overview KPIs.
- Live camera wall with search, zone filters, view layouts and camera inspection.
- Clearly labelled generated preview canvases (not live CCTV streams).
- Local pan/tilt/zoom preview controls and downloadable preview snapshots.
- Playback timeline mock-up, playback speed selector and key-event jumps.
- Evidence manifest creation and SHA-256 hash (metadata only; no video extraction or share URL).
- Interactive sample site map with camera markers.
- Incident queue, severity indicators, demo event generation and acknowledgements.
- Camera fleet inventory, add/edit flow and CSV export.
- Demo user directory and role examples.
- Audit trail and CSV export.
- Operations snapshot JSON and reports.
- Interface preferences and integration readiness view.
- Optional Supabase Auth + REST API client, database schema, RLS policies and private evidence bucket setup.
- Optional trusted Express API with server-side Supabase credential handling.

## Important boundaries

This ZIP is application source code only. It does **not** create a Supabase project, a GitHub repository, hosting, DNS, storage objects, hardware credentials or live camera integrations.

The following require real infrastructure and are intentionally not faked:

| Capability | Included now | Needed for production |
|---|---|---|
| Login | Demo mode; Supabase password sign-in adapter | New Supabase project, Auth users and configured URL/key |
| Roles | UI role controls in demo; database role policies | Provisioned Supabase profiles and reviewed RLS |
| Camera preview | Generated sample footage | Camera/NVR plus WebRTC or RTSP gateway |
| PTZ | Local canvas preview adjustment | Authenticated ONVIF/vendor camera adapter |
| Intercom | Clearly disabled | SIP service and supported camera speaker |
| AI alerts | Sample events; trusted backend webhook route | AI analytics source and protected webhook secret |
| Evidence manifest | Local JSON manifest with hash; optional metadata insert | Actual recording pipeline, private object storage and signed-download service |
| Notifications | In-app incident list/toasts | Realtime or push notification service |
| Reports | CSV and JSON from loaded records | Valid production telemetry and reporting requirements |

Do not use demo footage or demo audit records as real security evidence or compliance proof.

## Optional: connect a NEW Supabase project

Keep this CCTV project separate from the Student ID projects. Create a new project in the Supabase dashboard, then:

1. In the new project's SQL Editor, run `supabase/schema.sql`.
2. Optionally run `supabase/seed-demo-data.sql` to insert clearly illustrative sample camera/alert rows.
3. In Authentication, create the intended users. The SQL trigger automatically creates a `security_operator` profile for each new Auth user.
4. Promote a trusted administrator manually in SQL, using the verified email address:

   ```sql
   update public.profiles
   set role = 'super_admin'
   where email = 'YOUR_VERIFIED_ADMIN_EMAIL';
   ```

5. Copy the new project's Project URL and publishable key (or legacy anon key) into `js/config.js`:

   ```js
   window.SIGMA_CONFIG = {
     supabaseUrl: 'https://YOUR_NEW_PROJECT_REF.supabase.co',
     supabaseAnonKey: 'YOUR_PUBLISHABLE_OR_ANON_KEY',
     projectRef: 'YOUR_NEW_PROJECT_REF'
   };
   ```

6. Reload `index.html` and sign in with a user created in that new project's Supabase Auth.

**Never put the Supabase `service_role` key or any secret key in `js/config.js`, HTML, CSS, or any browser asset.** The publishable/anon key is designed for browser use only when RLS is correctly enabled. The schema enables RLS on all public tables and adds role-sensitive policies. Review the policies for your actual deployment before adding real surveillance data.

### Database tables

- `profiles`: Auth-linked user profiles and role assignment.
- `cameras`: camera inventory and site positions.
- `alerts`: incident records and acknowledgements.
- `audit_logs`: append-only user activity records (no client update/delete policy).
- `evidence_exports`: evidence manifest metadata only.
- `system_settings`: administrator-controlled application settings.
- `storage.buckets`: private `cctv-evidence` bucket with role-based object policies.

The app's browser adapter fetches cameras, alerts and permitted audit/profile data through Supabase REST. It writes acknowledgements, camera changes, evidence manifest metadata and audit events where the policies allow the signed-in role.

## Optional: run the trusted API

The Express API is separate from the static portal and is intended for server-side functions and trusted AI event ingestion. It verifies the bearer token against Supabase and reads the role from `public.profiles`; it does not trust client-supplied role headers.

```bash
cp .env.example .env
# Edit .env with the NEW CCTV Supabase project's server-side settings.
npm install
npm start
```

Required server variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (server only; never expose to the browser)

Optional:

- `AI_WEBHOOK_SECRET` for `/api/v1/webhooks/ai-analytics`
- `CORS_ORIGIN` for one exact frontend origin
- `PORT` (defaults to 8080)

The API health endpoint reports integrations as not configured until you add them. The PTZ endpoint intentionally returns `501 PTZ_ADAPTER_NOT_CONFIGURED` rather than pretending to move a camera. Evidence manifest API records metadata only; it does not extract or distribute video.

## Project structure

```text
sigma-infosys-cctv-portal/
├── index.html
├── css/styles.css
├── js/config.js
├── js/data.js
├── js/app.js
├── supabase/schema.sql
├── supabase/seed-demo-data.sql
├── backend/server.js
├── package.json
├── .env.example
├── .gitignore
└── docs/ARCHITECTURE_AND_SETUP.md
```

## Validation

Run the JavaScript syntax check with Node.js:

```bash
npm run check
```

The frontend can be previewed directly from `index.html`; external Google Fonts are optional and fall back to system fonts if unavailable.
