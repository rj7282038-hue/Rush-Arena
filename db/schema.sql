-- Rush Arena - Cloudflare D1 (SQLite) Database Schema

PRAGMA foreign_keys = ON;

-- 1. Site Settings (Every text, QR, UPI, social link, and theme option editable from Admin Panel)
CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. Game Modes (Survival, Rush, Lone Wolf, 1v1 Custom, 2v2 Custom, etc.)
CREATE TABLE IF NOT EXISTS game_modes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  badge TEXT DEFAULT '',
  default_slots INTEGER NOT NULL DEFAULT 48,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- 3. Tournaments
CREATE TABLE IF NOT EXISTS tournaments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  game_name TEXT NOT NULL DEFAULT 'Free Fire',
  mode_slug TEXT NOT NULL,
  entry_fee REAL NOT NULL DEFAULT 1,
  platform_fee REAL NOT NULL DEFAULT 1,
  max_slots INTEGER NOT NULL DEFAULT 48,
  prize_1st REAL NOT NULL DEFAULT 15,
  prize_2nd REAL NOT NULL DEFAULT 10,
  prize_3rd REAL NOT NULL DEFAULT 5,
  admin_share REAL NOT NULL DEFAULT 20,
  status TEXT NOT NULL DEFAULT 'open', -- open, full, live, completed, cancelled
  match_time TEXT DEFAULT 'Today 8:30 PM IST',
  map_name TEXT DEFAULT 'Bermuda',
  room_id TEXT DEFAULT '',
  room_password TEXT DEFAULT '',
  room_visible INTEGER NOT NULL DEFAULT 0, -- 0=Hidden, 1=Registered Players Only, 2=Public
  custom_qr_url TEXT DEFAULT '',
  custom_upi_id TEXT DEFAULT '',
  rules TEXT DEFAULT '',
  is_featured INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 4. Player Registrations / Slot List (e.g., 1 to 48)
CREATE TABLE IF NOT EXISTS registrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL,
  user_id INTEGER DEFAULT NULL,
  slot_number INTEGER NOT NULL,
  player_name TEXT NOT NULL,
  game_uid TEXT NOT NULL,
  in_game_name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  utr_number TEXT NOT NULL,
  amount_paid REAL NOT NULL DEFAULT 1,
  payment_status TEXT NOT NULL DEFAULT 'pending', -- pending, verified, rejected
  winner_rank INTEGER DEFAULT NULL, -- 1, 2, 3 or NULL
  prize_won REAL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tournament_id, slot_number),
  FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
);

-- 5. Users (Gmail + User ID + Password + 18+ Age Verification + Photo + Wallet)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  age INTEGER NOT NULL CHECK(age >= 18),
  is_age_verified INTEGER NOT NULL DEFAULT 1,
  avatar_url TEXT DEFAULT '',
  wallet_balance REAL NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 6. User Auth Sessions
CREATE TABLE IF NOT EXISTS user_sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 7. Wallet Deposit Requests (Min ₹5, Screenshot Upload, Admin Approval)
CREATE TABLE IF NOT EXISTS deposit_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount REAL NOT NULL CHECK(amount >= 5),
  screenshot_url TEXT NOT NULL,
  utr_number TEXT DEFAULT '',
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', -- pending, approved, rejected
  admin_note TEXT DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME DEFAULT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_registrations_tournament ON registrations(tournament_id);
CREATE INDEX IF NOT EXISTS idx_registrations_uid ON registrations(game_uid);
CREATE INDEX IF NOT EXISTS idx_tournaments_mode ON tournaments(mode_slug);
CREATE INDEX IF NOT EXISTS idx_tournaments_status ON tournaments(status);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_deposits_user ON deposit_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_deposits_status ON deposit_requests(status);

-- 8. Chat Messages (Global Lobby Chat: tournament_id IS NULL | Tournament Chat: tournament_id = ID)
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER DEFAULT NULL,
  user_id INTEGER NOT NULL,
  sender_name TEXT NOT NULL,
  sender_avatar TEXT DEFAULT '',
  message TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 9. User Withdrawal Requests
CREATE TABLE IF NOT EXISTS withdrawal_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount REAL NOT NULL CHECK(amount >= 20),
  upi_id TEXT NOT NULL,
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', -- pending, approved, rejected
  admin_note TEXT DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME DEFAULT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chat_tournament ON chat_messages(tournament_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawal_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawal_requests(status);

-- 10. Real-Time Notifications (Admin & Users)
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_role TEXT NOT NULL, -- 'admin' or 'user'
  user_id INTEGER DEFAULT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notifications_target ON notifications(target_role, user_id, is_read, id DESC);

-- 11. Firebase Cloud Messaging (FCM) Device Tokens
CREATE TABLE IF NOT EXISTS fcm_tokens (
  token TEXT PRIMARY KEY,
  role TEXT NOT NULL, -- 'user' or 'admin'
  user_id INTEGER DEFAULT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_fcm_role_user ON fcm_tokens(role, user_id);
