-- OPTIONAL illustrative seed data for the NEW CCTV project only.
-- These are sample camera inventory rows, not real camera endpoints or live feeds.
insert into public.cameras
  (camera_code, name, zone, ip_address, mac_address, resolution, bitrate_mbps, firmware, status, alert, position_x, position_y)
values
  ('CAM-01','HQ Main Atrium','HQ Lobby','10.24.10.11','00:1B:44:11:3A:B7','4K UHD / 30fps',8.4,'v5.12.4','Online',false,160,140),
  ('CAM-02','Reception Turnstiles','HQ Lobby','10.24.10.12','00:1B:44:11:3A:C1','4K UHD / 30fps',7.9,'v5.12.4','Online',false,250,190),
  ('CAM-03','Tier-4 Server Vault A','Server Room','10.24.20.1','00:1B:44:22:8F:10','4K IR / 60fps',11.2,'v5.14.0','Online',true,410,130),
  ('CAM-04','Biometric Airlock','Server Room','10.24.20.2','00:1B:44:22:8F:11','4K IR / 60fps',10.8,'v5.14.0','Online',false,520,185),
  ('CAM-05','AI Lab & R&D Bay 1','R&D Wing','10.24.30.14','00:1B:44:33:9C:42','2K QHD / 30fps',5.6,'v5.11.9','Online',false,690,140),
  ('CAM-06','Hardware Prototyping','R&D Wing','10.24.30.15','00:1B:44:33:9C:43','2K QHD / 30fps',5.2,'v5.11.9','Online',false,740,310),
  ('CAM-07','North Perimeter Gate','Perimeter','10.24.40.5','00:1B:44:44:1D:88','4K PTZ / 30fps',9.1,'v5.13.1','Online',true,140,340),
  ('CAM-08','Executive EV Parking','Perimeter','10.24.40.6','00:1B:44:44:1D:89','4K ANPR / 30fps',8.7,'v5.13.1','Online',false,340,360),
  ('CAM-09','Loading Dock & Freight','Perimeter','10.24.40.7','00:1B:44:44:1D:90','2K PTZ / 30fps',4.9,'v5.13.1','Online',false,500,340)
on conflict (camera_code) do nothing;

insert into public.alerts (alert_code, camera_code, alert_type, severity, description, occurred_at)
values
  ('ALT-904','CAM-03','Restricted Zone Line-Cross','critical','Sample event: unscheduled presence in the server vault area.',now() - interval '12 minutes'),
  ('ALT-903','CAM-07','Perimeter Loitering','high','Sample event: person remained near the north gate.',now() - interval '25 minutes'),
  ('ALT-902','CAM-02','Tailgating Detection','medium','Sample event: two people passed the reception turnstile together.',now() - interval '48 minutes')
on conflict (alert_code) do nothing;
