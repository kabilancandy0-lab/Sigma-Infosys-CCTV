const CAMERAS = [
  { id: "CAM-01", name: "HQ Main Atrium", zone: "HQ Lobby", ip: "10.24.10.11", mac: "00:1B:44:11:3A:B7", res: "4K UHD / 30fps", bitrate: "8.4 Mbps", fw: "v5.12.4", status: "Online", x: 160, y: 140, alert: false },
  { id: "CAM-02", name: "Reception Turnstiles", zone: "HQ Lobby", ip: "10.24.10.12", mac: "00:1B:44:11:3A:C1", res: "4K UHD / 30fps", bitrate: "7.9 Mbps", fw: "v5.12.4", status: "Online", x: 250, y: 190, alert: false },
  { id: "CAM-03", name: "Tier-4 Server Vault A", zone: "Server Room", ip: "10.24.20.01", mac: "00:1B:44:22:8F:10", res: "4K IR / 60fps", bitrate: "11.2 Mbps", fw: "v5.14.0", status: "Online", x: 410, y: 130, alert: true },
  { id: "CAM-04", name: "Biometric Airlock", zone: "Server Room", ip: "10.24.20.02", mac: "00:1B:44:22:8F:11", res: "4K IR / 60fps", bitrate: "10.8 Mbps", fw: "v5.14.0", status: "Online", x: 520, y: 185, alert: false },
  { id: "CAM-05", name: "AI Lab & R&D Bay 1", zone: "R&D Wing", ip: "10.24.30.14", mac: "00:1B:44:33:9C:42", res: "2K QHD / 30fps", bitrate: "5.6 Mbps", fw: "v5.11.9", status: "Online", x: 690, y: 140, alert: false },
  { id: "CAM-06", name: "Hardware Prototyping", zone: "R&D Wing", ip: "10.24.30.15", mac: "00:1B:44:33:9C:43", res: "2K QHD / 30fps", bitrate: "5.2 Mbps", fw: "v5.11.9", status: "Online", x: 740, y: 310, alert: false },
  { id: "CAM-07", name: "North Perimeter Gate", zone: "Perimeter", ip: "10.24.40.05", mac: "00:1B:44:44:1D:88", res: "4K PTZ / 30fps", bitrate: "9.1 Mbps", fw: "v5.13.1", status: "Online", x: 140, y: 340, alert: true },
  { id: "CAM-08", name: "Executive EV Parking", zone: "Perimeter", ip: "10.24.40.06", mac: "00:1B:44:44:1D:89", res: "4K ANPR / 30fps", bitrate: "8.7 Mbps", fw: "v5.13.1", status: "Online", x: 340, y: 360, alert: false },
  { id: "CAM-09", name: "Loading Dock & Freight", zone: "Perimeter", ip: "10.24.40.07", mac: "00:1B:44:44:1D:90", res: "2K PTZ / 30fps", bitrate: "4.9 Mbps", fw: "v5.13.1", status: "Online", x: 500, y: 340, alert: false }
];

const INITIAL_ALERTS = [
  { id: "ALT-904", camId: "CAM-03", type: "Restricted Zone Line-Cross", severity: "CRITICAL", time: "12:24:18 IST", desc: "Unscheduled presence detected in Server Vault Aisle 3.", ack: false },
  { id: "ALT-903", camId: "CAM-07", type: "Perimeter Loitering AI", severity: "HIGH", time: "12:11:05 IST", desc: "Individual stationary near North Gate turnstile > 120s.", ack: false },
  { id: "ALT-902", camId: "CAM-02", type: "Tailgating Detection", severity: "MEDIUM", time: "11:48:33 IST", desc: "Two personnel passed Reception Turnstile on single badge swipe.", ack: false }
];

const PLAYBACK_EVENTS = [
  { minute: 510, time: "08:30 IST", cam: "CAM-01", label: "Morning Shift Surge (AI Crowd Analytics)" },
  { minute: 708, time: "11:48 IST", cam: "CAM-02", label: "Tailgating Alert Flagged" },
  { minute: 744, time: "12:24 IST", cam: "CAM-03", label: "Server Vault Line-Cross Event" },
  { minute: 860, time: "14:20 IST", cam: "CAM-08", label: "ANPR License Plate Verified: TN-01-SI-9000" }
];

const AUDIT_LOGS = [
  { time: "12:25:02 IST", user: "soc.admin@sigmainfosys.com (Super Admin)", action: "LIVE_STREAM_VIEW", target: "CAM-03 (Server Vault)", ip: "192.168.10.44" },
  { time: "12:19:40 IST", user: "ops.ravi@sigmainfosys.com (Security Operator)", action: "PTZ_PRESET_LOCK", target: "CAM-07 (North Gate)", ip: "192.168.10.51" },
  { time: "11:55:12 IST", user: "compliance@sigmainfosys.com (Auditor)", action: "CLOUD_PLAYBACK_SCRUB", target: "CAM-02 (Turnstiles)", ip: "10.8.0.19" }
];
