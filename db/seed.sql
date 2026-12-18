-- Rush Arena - Initial Seed Data

-- Site Settings
INSERT OR IGNORE INTO site_settings (key, value) VALUES
  ('site_name', 'RUSH ARENA'),
  ('site_tagline', 'Free Fire Micro-Tournaments • ₹1 Entry • Instant Rewards'),
  ('announcement_text', '🔥 ₹1 Entry Free Fire Survival & 1v1 Custom Rooms Live! 1st: ₹15 | 2nd: ₹10 | 3rd: ₹5 • Room ID & Pass match se 15 min pehle milega!'),
  ('hero_title', 'PLAY FOR ₹1. WIN REAL PRIZES.'),
  ('hero_subtitle', '48-Player Survival, Rush Mode, Lone Wolf, 1v1 & 2v2 Custom Rooms. Scan QR, pay ₹1, enter your Free Fire UID & lock your slot!'),
  ('upi_id', 'rusharena@upi'),
  ('payment_qr_url', ''),
  ('payment_instructions', '1. Niche diye gaye QR Code ko scan karke ₹1 (ya entry fee) pay karein.\n2. Payment hone ke baad 12-digit UTR / Transaction ID copy karein.\n3. Apna Free Fire UID, In-Game Name aur UTR daal kar slot book karein.\n4. Match se 15 minute pehle Room ID aur Password yahin unlock ho jayega!'),
  ('whatsapp_link', 'https://wa.me/919999999999'),
  ('telegram_link', 'https://t.me/rusharena_official'),
  ('instagram_link', 'https://instagram.com/rusharena'),
  ('footer_text', '© 2026 Rush Arena Esports. All rights reserved. Not affiliated with Garena Free Fire.'),
  ('default_rules', '• No Hack, No Config, No Emulator (Mobile Only).\n• Room ID & Password match time se 15 min pehle Website par show hoga.\n• Galat UTR / Fake payment par slot bina refund ke reject ho jayega.\n• Minimum Level 40+ required in Free Fire.\n• Admin decision will be final in all disputes.'),
  ('theme_accent', '#ff4655');

-- Game Modes
INSERT OR IGNORE INTO game_modes (slug, name, description, badge, default_slots, is_active, sort_order) VALUES
  ('survival', 'Survival Mode', '48-player classic Battle Royale survival. Last survivors take 1st, 2nd & 3rd prizes!', '48 Players', 48, 1, 1),
  ('rush', 'Rush Mode', 'High-intensity fast-zone Free Fire action with 48 players.', '48 Players', 48, 1, 2),
  ('lone-wolf', 'Lone Wolf', 'Fast-paced 1v1 / 2v2 Iron Cage combat. Pure aim & movement skill.', '1v1 / 2v2', 2, 1, 3),
  ('1v1-custom', '1v1 Custom', 'One-tap / Custom Room 1v1 challenge. Admin-verified fair play.', '1v1 Custom', 2, 1, 4),
  ('2v2-custom', '2v2 Custom', '2v2 Custom Clash Squad battle. Bring your duo and dominate!', '2v2 Custom', 4, 1, 5);

-- Sample Tournaments (only insert if tournaments table is empty)
INSERT INTO tournaments (
  title, game_name, mode_slug, entry_fee, max_slots,
  prize_1st, prize_2nd, prize_3rd, admin_share,
  status, match_time, map_name, room_id, room_password, room_visible,
  rules, is_featured
)
SELECT
  'Bermuda ₹1 Mega Survival #1', 'Free Fire', 'survival', 1, 48,
  15, 10, 5, 20,
  'open', 'Today • 8:30 PM IST', 'Bermuda', '', '', 0,
  '• Solo Entry Only\n• No Teaming Allowed\n• Top 3 Survivors win ₹15, ₹10, ₹5', 1
WHERE NOT EXISTS (SELECT 1 FROM tournaments);

INSERT INTO tournaments (
  title, game_name, mode_slug, entry_fee, max_slots,
  prize_1st, prize_2nd, prize_3rd, admin_share,
  status, match_time, map_name, room_id, room_password, room_visible,
  rules, is_featured
)
SELECT
  'Purgatory Rush Mode ₹1 #2', 'Free Fire', 'rush', 1, 48,
  15, 10, 5, 20,
  'open', 'Today • 9:30 PM IST', 'Purgatory', '', '', 0,
  '• Fast Zone Rush\n• No Grenade / Landmine Spam\n• Top 3 win ₹15, ₹10, ₹5', 0
WHERE (SELECT COUNT(*) FROM tournaments) = 1;

INSERT INTO tournaments (
  title, game_name, mode_slug, entry_fee, max_slots,
  prize_1st, prize_2nd, prize_3rd, admin_share,
  status, match_time, map_name, room_id, room_password, room_visible,
  rules, is_featured
)
SELECT
  '1v1 Custom Headshot Challenge', 'Free Fire', '1v1-custom', 1, 2,
  1.5, 0, 0, 0.5,
  'open', 'Today • 10:00 PM IST', 'Clash Squad', '', '', 0,
  '• Desert Eagle & M1887 Only\n• Unlimited Ammo ON\n• Winner takes all!', 0
WHERE (SELECT COUNT(*) FROM tournaments) = 2;

INSERT INTO tournaments (
  title, game_name, mode_slug, entry_fee, max_slots,
  prize_1st, prize_2nd, prize_3rd, admin_share,
  status, match_time, map_name, room_id, room_password, room_visible,
  rules, is_featured
)
SELECT
  '2v2 Custom Duo Clash', 'Free Fire', '2v2-custom', 1, 4,
  3, 0, 0, 1,
  'open', 'Today • 10:30 PM IST', 'Nexterra', '', '', 0,
  '• 2v2 Custom Room\n• No PC Players\n• Winning Duo gets ₹3', 0
WHERE (SELECT COUNT(*) FROM tournaments) = 3;

-- Sample Players in Tournament #1 so the 48-slot list is immediately visible
INSERT OR IGNORE INTO registrations (tournament_id, slot_number, player_name, game_uid, in_game_name, phone, utr_number, amount_paid, payment_status)
VALUES
  (1, 1, 'Aarav Sharma', '2145987612', 'RA_AARAV_FF', '9876543210', '435198234112', 1, 'verified'),
  (1, 2, 'Rohan Verma', '3198451209', 'TOXIC_ROHAN', '9811223344', '435198234556', 1, 'verified'),
  (1, 3, 'Kabir Khan', '1982736451', 'KABIR_OP', '9822334455', '435198234990', 1, 'pending');
