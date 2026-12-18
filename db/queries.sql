-- ============================================================================
-- RUSH ARENA - CLOUDFLARE D1 SQL QUERIES REFERENCE
-- ============================================================================

-- 1. GET ALL PUBLIC SITE SETTINGS
SELECT key, value FROM site_settings;

-- 2. UPDATE OR INSERT A SITE SETTING (QR Code, UPI ID, Site Name, Rules, etc.)
INSERT INTO site_settings (key, value, updated_at)
VALUES (?1, ?2, CURRENT_TIMESTAMP)
ON CONFLICT(key) DO UPDATE SET
  value = excluded.value,
  updated_at = CURRENT_TIMESTAMP;

-- 3. GET ALL ACTIVE GAME MODES
SELECT id, slug, name, description, badge, default_slots, is_active, sort_order
FROM game_modes
WHERE is_active = 1
ORDER BY sort_order ASC, id ASC;

-- 4. LIST TOURNAMENTS WITH FILLED SLOT COUNT
SELECT
  t.*,
  COALESCE(COUNT(CASE WHEN r.payment_status != 'rejected' THEN 1 END), 0) AS filled_slots
FROM tournaments t
LEFT JOIN registrations r ON r.tournament_id = t.id
GROUP BY t.id
ORDER BY t.is_featured DESC, t.id DESC;

-- 5. GET SINGLE TOURNAMENT BY ID (WITH MODE INFO & SLOT COUNT)
SELECT
  t.*,
  m.name AS mode_name,
  m.badge AS mode_badge,
  COALESCE(COUNT(CASE WHEN r.payment_status != 'rejected' THEN 1 END), 0) AS filled_slots
FROM tournaments t
LEFT JOIN game_modes m ON m.slug = t.mode_slug
LEFT JOIN registrations r ON r.tournament_id = t.id
WHERE t.id = ?1
GROUP BY t.id;

-- 6. GET ALL 48 (OR N) REGISTERED SLOTS FOR A TOURNAMENT
SELECT
  id, tournament_id, slot_number, player_name, game_uid, in_game_name,
  payment_status, winner_rank, prize_won, created_at
FROM registrations
WHERE tournament_id = ?1 AND payment_status != 'rejected'
ORDER BY slot_number ASC;

-- 7. REGISTER A PLAYER INTO A SPECIFIC SLOT
INSERT INTO registrations (
  tournament_id, slot_number, player_name, game_uid,
  in_game_name, phone, utr_number, amount_paid, payment_status
) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending');

-- 8. CHECK IF A PLAYER (GAME UID) IS ALREADY REGISTERED IN A TOURNAMENT
SELECT id, slot_number, payment_status
FROM registrations
WHERE tournament_id = ?1 AND game_uid = ?2 AND payment_status != 'rejected';

-- 9. ADMIN: VERIFY OR REJECT A PLAYER'S PAYMENT
UPDATE registrations
SET payment_status = ?1 -- 'verified' or 'rejected'
WHERE id = ?2;

-- 10. ADMIN: SET ROOM ID, PASSWORD & VISIBILITY FOR A TOURNAMENT
UPDATE tournaments
SET room_id = ?1, room_password = ?2, room_visible = ?3
WHERE id = ?4;

-- 11. ADMIN: ASSIGN WINNERS (1st = ₹15, 2nd = ₹10, 3rd = ₹5)
UPDATE registrations
SET winner_rank = ?1, prize_won = ?2
WHERE id = ?3 AND tournament_id = ?4;

-- 12. ADMIN: CREATE A NEW TOURNAMENT
INSERT INTO tournaments (
  title, game_name, mode_slug, entry_fee, max_slots,
  prize_1st, prize_2nd, prize_3rd, admin_share,
  status, match_time, map_name, room_id, room_password, room_visible,
  custom_qr_url, custom_upi_id, rules, is_featured
) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19);

-- 13. ADMIN: REVENUE & STATS SUMMARY
SELECT
  COUNT(DISTINCT t.id) AS total_tournaments,
  COUNT(CASE WHEN r.payment_status = 'verified' THEN 1 END) AS verified_players,
  COUNT(CASE WHEN r.payment_status = 'pending' THEN 1 END) AS pending_players,
  COALESCE(SUM(CASE WHEN r.payment_status = 'verified' THEN r.amount_paid ELSE 0 END), 0) AS total_collected,
  COALESCE(SUM(r.prize_won), 0) AS total_prizes_awarded
FROM tournaments t
LEFT JOIN registrations r ON r.tournament_id = t.id;

-- ============================================================================
-- USER AUTH, PROFILE (18+ VERIFIED) & WALLET DEPOSIT QUERIES
-- ============================================================================

-- 14. REGISTER NEW USER (AGE >= 18 ENFORCED)
INSERT INTO users (username, email, full_name, password_hash, age, is_age_verified, avatar_url, wallet_balance)
VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, 0);

-- 15. LOGIN USER BY GMAIL OR USER ID
SELECT id, username, email, full_name, password_hash, age, is_age_verified, avatar_url, wallet_balance, created_at
FROM users
WHERE lower(email) = lower(?1) OR lower(username) = lower(?1);

-- 16. CREATE USER SESSION TOKEN
INSERT INTO user_sessions (token, user_id, expires_at)
VALUES (?1, ?2, datetime('now', '+30 days'));

-- 17. GET LOGGED-IN USER BY SESSION TOKEN
SELECT u.id, u.username, u.email, u.full_name, u.age, u.is_age_verified, u.avatar_url, u.wallet_balance, u.created_at
FROM user_sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token = ?1 AND s.expires_at > CURRENT_TIMESTAMP;

-- 18. UPDATE USER PROFILE (NAME & PHOTO)
UPDATE users SET full_name = ?1, avatar_url = ?2 WHERE id = ?3;

-- 19. CREATE WALLET DEPOSIT REQUEST (MIN ₹5 + SCREENSHOT)
INSERT INTO deposit_requests (user_id, amount, screenshot_url, utr_number, note, status)
VALUES (?1, ?2, ?3, ?4, ?5, 'pending');

-- 20. GET USER'S DEPOSIT HISTORY
SELECT id, amount, utr_number, note, status, admin_note, created_at, reviewed_at
FROM deposit_requests
WHERE user_id = ?1
ORDER BY id DESC;

-- 21. ADMIN: LIST ALL DEPOSIT REQUESTS WITH USER PROFILE
SELECT
  d.*,
  u.username, u.email, u.full_name, u.age, u.avatar_url, u.wallet_balance
FROM deposit_requests d
JOIN users u ON u.id = d.user_id
ORDER BY CASE WHEN d.status = 'pending' THEN 0 ELSE 1 END, d.id DESC;

-- 22. ADMIN: APPROVE DEPOSIT & ADD MONEY TO USER WALLET (RUN IN D1 BATCH)
UPDATE deposit_requests
SET status = 'approved', admin_note = ?1, reviewed_at = CURRENT_TIMESTAMP
WHERE id = ?2 AND status = 'pending';

UPDATE users
SET wallet_balance = wallet_balance + ?1
WHERE id = ?2;

-- 23. DEDUCT WALLET BALANCE WHEN JOINING TOURNAMENT VIA WALLET
UPDATE users
SET wallet_balance = wallet_balance - ?1
WHERE id = ?2 AND wallet_balance >= ?1;

-- ============================================================================
-- CHAT, WITHDRAWAL REQUESTS & PRIZE CREDIT QUERIES
-- ============================================================================

-- 24. GET GLOBAL CHAT MESSAGES
SELECT id, tournament_id, user_id, sender_name, sender_avatar, message, created_at
FROM chat_messages
WHERE tournament_id IS NULL
ORDER BY id DESC LIMIT 50;

-- 25. GET TOURNAMENT-SPECIFIC CHAT MESSAGES (PAID/JOINED USERS ONLY)
SELECT id, tournament_id, user_id, sender_name, sender_avatar, message, created_at
FROM chat_messages
WHERE tournament_id = ?1
ORDER BY id DESC LIMIT 50;

-- 26. SEND CHAT MESSAGE
INSERT INTO chat_messages (tournament_id, user_id, sender_name, sender_avatar, message)
VALUES (?1, ?2, ?3, ?4, ?5);

-- 27. CREATE WITHDRAWAL REQUEST & DEDUCT BALANCE
UPDATE users SET wallet_balance = wallet_balance - ?1 WHERE id = ?2 AND wallet_balance >= ?1;

INSERT INTO withdrawal_requests (user_id, amount, upi_id, note, status)
VALUES (?1, ?2, ?3, ?4, 'pending');

-- 28. ADMIN: LIST ALL WITHDRAWAL REQUESTS
SELECT w.*, u.username, u.email, u.full_name, u.avatar_url, u.wallet_balance
FROM withdrawal_requests w
JOIN users u ON u.id = w.user_id
ORDER BY CASE WHEN w.status = 'pending' THEN 0 ELSE 1 END, w.id DESC;

-- 29. ADMIN: CREDIT PRIZE TO USER WALLET
UPDATE users SET wallet_balance = wallet_balance + ?1 WHERE id = ?2;
