// Rush Arena - Zero-Dependency Cloudflare Worker API
// Ready to paste directly into Cloudflare Dashboard Worker Editor (No npm/Hono needed!)

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-User-Token, X-Admin-Password'
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS }
  });
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

// ==================== CRYPTO & AUTH HELPERS ====================

async function hashPassword(password, existingSalt = null) {
  const salt = existingSalt || crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${salt}$${hex}`;
}

async function verifyPassword(password, storedHash) {
  const [salt] = String(storedHash || '').split('$');
  if (!salt) return false;
  return (await hashPassword(password, salt)) === storedHash;
}

async function getAuthUser(request, db) {
  const token = request.headers.get('X-User-Token') || '';
  if (!token) return null;
  const user = await db
    .prepare(`
      SELECT u.id, u.username, u.email, u.full_name, u.age, u.is_age_verified, u.avatar_url, u.wallet_balance, u.created_at
      FROM user_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ?1 AND s.expires_at > CURRENT_TIMESTAMP
    `)
    .bind(token)
    .first();
  return user || null;
}

async function getSettingsMap(db, includeSecret = false) {
  const { results } = await db.prepare('SELECT key, value FROM site_settings').all();
  const map = {};
  for (const row of results || []) {
    if (!includeSecret && row.key === 'admin_password') continue;
    map[row.key] = row.value;
  }
  return map;
}

async function verifyAdmin(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : (request.headers.get('X-Admin-Password') || '');
  if (!token) return false;

  const row = await env.DB.prepare("SELECT value FROM site_settings WHERE key = 'admin_password'").first();
  const expected = (row && row.value) ? row.value : (env.ADMIN_PASSWORD || 'admin123');
  return token === expected;
}

let activeEnv = null;

function b64url(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getFirebaseAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  }));
  const pemBody = sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, '');
  const keyBuf = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    'pkcs8',
    keyBuf,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claim}`));
  const jwt = `${header}.${claim}.${b64url(sig)}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(jwt)}`
  });
  const data = await res.json();
  return data.access_token || '';
}

async function sendFcmPush(db, role, userIds, title, body) {
  try {
    if (!activeEnv || !activeEnv.FIREBASE_SERVICE_ACCOUNT_JSON) return;
    const sa = JSON.parse(activeEnv.FIREBASE_SERVICE_ACCOUNT_JSON);
    if (!sa.client_email || !sa.private_key || !sa.project_id) return;

    let tokens = [];
    if (role === 'admin') {
      const { results } = await db.prepare("SELECT token FROM fcm_tokens WHERE role = 'admin'").all();
      tokens = (results || []).map((r) => r.token);
    } else if (Array.isArray(userIds) && userIds.length > 0) {
      const placeholders = userIds.map((_, i) => `?${i + 1}`).join(',');
      const { results } = await db
        .prepare(`SELECT token FROM fcm_tokens WHERE role = 'user' AND user_id IN (${placeholders})`)
        .bind(...userIds)
        .all();
      tokens = (results || []).map((r) => r.token);
    }
    if (!tokens.length) return;

    const accessToken = await getFirebaseAccessToken(sa);
    if (!accessToken) return;

    const endpoint = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
    await Promise.all(
      tokens.map((t) =>
        fetch(endpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              token: t,
              notification: { title: String(title), body: String(body) },
              data: { title: String(title), body: String(body) },
              android: { priority: 'high', notification: { channel_id: 'rush_arena_alerts_v2', sound: 'default' } }
            }
          })
        }).catch(() => {})
      )
    );
  } catch (_) {}
}

async function pushNotification(db, targetRole, userId, title, message) {
  try {
    await db
      .prepare('INSERT INTO notifications (target_role, user_id, title, message) VALUES (?1, ?2, ?3, ?4)')
      .bind(targetRole, userId ?? null, String(title), String(message))
      .run();
    await sendFcmPush(db, targetRole, userId ? [userId] : [], title, message);
  } catch (_) {}
}

async function notifyMatchStarted(db, tournamentId, title) {
  try {
    const { results } = await db
      .prepare("SELECT DISTINCT user_id FROM registrations WHERE tournament_id = ?1 AND user_id IS NOT NULL AND payment_status != 'rejected'")
      .bind(tournamentId)
      .all();
    const userIds = (results || []).map((r) => r.user_id);
    const msg = `${title} abhi LIVE ho gaya hai! Room ID & Password check karein.`;
    const stmt = db.prepare('INSERT INTO notifications (target_role, user_id, title, message) VALUES (?1, ?2, ?3, ?4)');
    const batch = userIds.map((uid) => stmt.bind('user', uid, '🔴 Match Started!', msg));
    if (batch.length > 0) await db.batch(batch);
    if (userIds.length > 0) await sendFcmPush(db, 'user', userIds, '🔴 Match Started!', msg);
  } catch (_) {}
}

async function autoStartDueTournaments(db) {
  const { results: due } = await db
    .prepare("SELECT id, title, match_time FROM tournaments WHERE status IN ('open', 'full')")
    .all();
  const now = Date.now();
  const toStart = [];
  for (const t of due || []) {
    const raw = String(t.match_time || '').trim();
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) {
      const ts = new Date(`${raw}:00+05:30`).getTime();
      if (!isNaN(ts) && now >= ts) {
        toStart.push(t);
      }
    }
  }
  if (toStart.length > 0) {
    const stmt = db.prepare("UPDATE tournaments SET status = 'live' WHERE id = ?1 AND status IN ('open', 'full')");
    await db.batch(toStart.map((t) => stmt.bind(t.id)));
    for (const t of toStart) {
      await notifyMatchStarted(db, t.id, t.title);
    }
  }
}

// ==================== MAIN WORKER HANDLER ====================

export default {
  async fetch(request, env) {
    activeEnv = env;
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const db = env.DB;

    try {
      // Health check
      if (method === 'GET' && path === '/api/health') {
        await db.prepare('SELECT 1').first();
        return json({ ok: true, service: 'rush-arena-api', database: 'connected' });
      }

      // ==================== USER AUTH, PROFILE & WALLET ====================

      if (method === 'POST' && path === '/api/auth/register') {
        const b = await readBody(request);
        const username = String(b.username || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
        const email = String(b.email || '').trim().toLowerCase();
        const fullName = String(b.full_name || '').trim();
        const password = String(b.password || '');
        const age = Number(b.age);
        const avatarUrl = String(b.avatar_url || '');

        if (!username || username.length < 3) {
          return json({ error: 'User ID kam se kam 3 characters ka hona chahiye.' }, 400);
        }
        if (!email || !email.includes('@')) {
          return json({ error: 'Valid Gmail / Email ID daalein.' }, 400);
        }
        if (!fullName) {
          return json({ error: 'Apna Full Name daalein.' }, 400);
        }
        if (password.length < 4) {
          return json({ error: 'Password kam se kam 4 characters ka rakhein.' }, 400);
        }
        if (!Number.isFinite(age) || age < 18) {
          return json({ error: '18+ Verification Failed: Sirf 18 saal ya usse upar ke users hi register kar sakte hain.' }, 400);
        }

        const existing = await db
          .prepare('SELECT id FROM users WHERE lower(email) = ?1 OR lower(username) = ?2')
          .bind(email, username)
          .first();
        if (existing) {
          return json({ error: 'Ye Gmail ya User ID pehle se registered hai. Login karein!' }, 409);
        }

        const passwordHash = await hashPassword(password);
        const insertRes = await db
          .prepare('INSERT INTO users (username, email, full_name, password_hash, age, is_age_verified, avatar_url, wallet_balance) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, 0)')
          .bind(username, email, fullName, passwordHash, Math.floor(age), avatarUrl)
          .run();

        const userId = insertRes.meta?.last_row_id;
        const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '');
        await db
          .prepare("INSERT INTO user_sessions (token, user_id, expires_at) VALUES (?1, ?2, datetime('now', '+30 days'))")
          .bind(token, userId)
          .run();

        const user = await db
          .prepare('SELECT id, username, email, full_name, age, is_age_verified, avatar_url, wallet_balance, created_at FROM users WHERE id = ?1')
          .bind(userId)
          .first();

        return json({ ok: true, token, user }, 201);
      }

      if (method === 'POST' && path === '/api/auth/login') {
        const b = await readBody(request);
        const identifier = String(b.identifier || '').trim().toLowerCase();
        const password = String(b.password || '');

        if (!identifier || !password) {
          return json({ error: 'Gmail / User ID aur Password dono daalein.' }, 400);
        }

        const userRow = await db
          .prepare('SELECT * FROM users WHERE lower(email) = ?1 OR lower(username) = ?1')
          .bind(identifier)
          .first();

        if (!userRow || !(await verifyPassword(password, userRow.password_hash))) {
          return json({ error: 'Galat Gmail/User ID ya Password!' }, 401);
        }

        const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '');
        await db
          .prepare("INSERT INTO user_sessions (token, user_id, expires_at) VALUES (?1, ?2, datetime('now', '+30 days'))")
          .bind(token, userRow.id)
          .run();

        const { password_hash, ...safeUser } = userRow;
        return json({ ok: true, token, user: safeUser });
      }

      if (method === 'POST' && path === '/api/auth/logout') {
        const token = request.headers.get('X-User-Token') || '';
        if (token) {
          await db.prepare('DELETE FROM user_sessions WHERE token = ?1').bind(token).run();
        }
        return json({ ok: true });
      }

      if (method === 'GET' && path === '/api/auth/me') {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Not logged in' }, 401);

        const { results: deposits } = await db
          .prepare('SELECT id, amount, utr_number, note, status, admin_note, created_at, reviewed_at FROM deposit_requests WHERE user_id = ?1 ORDER BY id DESC LIMIT 25')
          .bind(user.id)
          .all();

        const { results: myRegistrations } = await db
          .prepare(`
            SELECT r.id, r.tournament_id, r.slot_number, r.in_game_name, r.payment_status, r.winner_rank, r.prize_won,
                   t.title, t.mode_slug, t.entry_fee, t.match_time, t.status AS tournament_status,
                   t.room_id, t.room_password, t.room_visible
            FROM registrations r
            JOIN tournaments t ON t.id = r.tournament_id
            WHERE r.user_id = ?1 AND r.payment_status != 'rejected'
            ORDER BY r.id DESC LIMIT 25
          `)
          .bind(user.id)
          .all();

        const { results: withdrawals } = await db
          .prepare('SELECT id, amount, upi_id, note, status, admin_note, created_at, reviewed_at FROM withdrawal_requests WHERE user_id = ?1 ORDER BY id DESC LIMIT 25')
          .bind(user.id)
          .all();

        const safeRegs = (myRegistrations || []).map((r) => ({
          ...r,
          room_id: (r.room_visible === 2 || (r.room_visible === 1 && r.payment_status === 'verified')) ? r.room_id : '',
          room_password: (r.room_visible === 2 || (r.room_visible === 1 && r.payment_status === 'verified')) ? r.room_password : ''
        }));

        return json({ user, deposits: deposits || [], withdrawals: withdrawals || [], registrations: safeRegs });
      }

      if (method === 'PUT' && path === '/api/auth/profile') {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Login required' }, 401);

        const b = await readBody(request);
        const fullName = String(b.full_name || user.full_name).trim();
        const avatarUrl = b.avatar_url !== undefined ? String(b.avatar_url) : user.avatar_url;

        await db
          .prepare('UPDATE users SET full_name = ?1, avatar_url = ?2 WHERE id = ?3')
          .bind(fullName, avatarUrl, user.id)
          .run();

        const updated = await db
          .prepare('SELECT id, username, email, full_name, age, is_age_verified, avatar_url, wallet_balance, created_at FROM users WHERE id = ?1')
          .bind(user.id)
          .first();

        return json({ ok: true, user: updated });
      }

      if (method === 'POST' && path === '/api/wallet/deposit') {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Money add karne ke liye pehle Login karein.' }, 401);

        const b = await readBody(request);
        const amount = Number(b.amount);
        const screenshotUrl = String(b.screenshot_url || '').trim();
        const utrNumber = String(b.utr_number || '').trim();
        const note = String(b.note || '').trim();

        if (!Number.isFinite(amount) || amount < 5) {
          return json({ error: 'Minimum deposit ₹5 hai!' }, 400);
        }
        if (!screenshotUrl) {
          return json({ error: 'Payment Screenshot upload karna zaroori hai!' }, 400);
        }

        const res = await db
          .prepare("INSERT INTO deposit_requests (user_id, amount, screenshot_url, utr_number, note, status) VALUES (?1, ?2, ?3, ?4, ?5, 'pending')")
          .bind(user.id, amount, screenshotUrl, utrNumber, note)
          .run();

        await pushNotification(db, 'admin', null, '💰 New Deposit Request', `@${user.username} (${user.full_name}) ne ₹${amount} add karne ki request bheji hai!`);

        return json({
          ok: true,
          id: res.meta?.last_row_id,
          message: `₹${amount} ki deposit request Admin ko bhej di gayi hai! Verify hote hi aapke wallet me add ho jayegi.`
        }, 201);
      }

      if (method === 'POST' && path === '/api/wallet/withdraw') {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Withdraw karne ke liye pehle Login karein.' }, 401);

        const b = await readBody(request);
        const amount = Number(b.amount);
        const upiId = String(b.upi_id || '').trim();
        const note = String(b.note || '').trim();

        if (!Number.isFinite(amount) || amount < 20) {
          return json({ error: 'Minimum withdrawal ₹20 hai!' }, 400);
        }
        if (!upiId) {
          return json({ error: 'Apna UPI ID ya PhonePe/GPay number daalein.' }, 400);
        }
        if (user.wallet_balance < amount) {
          return json({ error: `Wallet me itna balance nahi hai (Available: ₹${user.wallet_balance}).` }, 400);
        }

        const deduct = await db
          .prepare('UPDATE users SET wallet_balance = wallet_balance - ?1 WHERE id = ?2 AND wallet_balance >= ?1')
          .bind(amount, user.id)
          .run();
        if (!deduct.meta?.changes) {
          return json({ error: 'Insufficient wallet balance.' }, 400);
        }

        const res = await db
          .prepare("INSERT INTO withdrawal_requests (user_id, amount, upi_id, note, status) VALUES (?1, ?2, ?3, ?4, 'pending')")
          .bind(user.id, amount, upiId, note)
          .run();

        await pushNotification(db, 'admin', null, '💸 New Withdrawal Request', `@${user.username} ne ₹${amount} withdraw (${upiId}) ki request bheji hai!`);

        return json({
          ok: true,
          id: res.meta?.last_row_id,
          message: `₹${amount} ki withdrawal request Admin ko bhej di gayi hai!`
        }, 201);
      }

      if (method === 'GET' && path === '/api/notifications') {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Login required' }, 401);
        const { results } = await db
          .prepare("SELECT id, title, message, is_read, created_at FROM notifications WHERE target_role = 'user' AND user_id = ?1 ORDER BY id DESC LIMIT 20")
          .bind(user.id)
          .all();
        return json({ notifications: results || [] });
      }

      if (method === 'POST' && path === '/api/fcm/register') {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Login required' }, 401);
        const b = await readBody(request);
        const fcmToken = String(b.token || '').trim();
        if (!fcmToken) return json({ error: 'Token required' }, 400);
        await db
          .prepare(`
            INSERT INTO fcm_tokens (token, role, user_id, updated_at)
            VALUES (?1, 'user', ?2, CURRENT_TIMESTAMP)
            ON CONFLICT(token) DO UPDATE SET role = 'user', user_id = excluded.user_id, updated_at = CURRENT_TIMESTAMP
          `)
          .bind(fcmToken, user.id)
          .run();
        return json({ ok: true });
      }

      if (method === 'POST' && path === '/api/notifications/read') {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Login required' }, 401);
        await db
          .prepare("UPDATE notifications SET is_read = 1 WHERE target_role = 'user' AND user_id = ?1 AND is_read = 0")
          .bind(user.id)
          .run();
        return json({ ok: true });
      }

      // ==================== GLOBAL & TOURNAMENT CHAT ====================

      if (method === 'GET' && path === '/api/chat/global') {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Login required' }, 401);
        const { results } = await db
          .prepare('SELECT id, user_id, sender_name, sender_avatar, message, created_at FROM chat_messages WHERE tournament_id IS NULL ORDER BY id DESC LIMIT 50')
          .all();
        return json({ messages: (results || []).reverse() });
      }

      if (method === 'POST' && path === '/api/chat/global') {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Chat karne ke liye pehle Login karein.' }, 401);

        const b = await readBody(request);
        const message = String(b.message || '').trim().slice(0, 400);
        if (!message) return json({ error: 'Message likhein.' }, 400);

        await db
          .prepare('INSERT INTO chat_messages (tournament_id, user_id, sender_name, sender_avatar, message) VALUES (NULL, ?1, ?2, ?3, ?4)')
          .bind(user.id, user.full_name, user.avatar_url || '', message)
          .run();

        return json({ ok: true }, 201);
      }

      // ==================== PUBLIC TOURNAMENT ROUTES ====================

      if (method === 'GET' && path === '/api/bootstrap') {
        const settings = await getSettingsMap(db, false);
        const user = await getAuthUser(request, db);
        if (!user) {
          return json({
            requires_auth: true,
            settings: {
              site_name: settings.site_name || 'RUSH ARENA',
              site_tagline: settings.site_tagline || '',
              theme_accent: settings.theme_accent || '#ff4655'
            },
            modes: [],
            tournaments: []
          });
        }
        await autoStartDueTournaments(db);
        const { results: modes } = await db
          .prepare('SELECT id, slug, name, description, badge, default_slots, is_active, sort_order FROM game_modes WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
          .all();

        const { results: rawTournaments } = await db
          .prepare(`
            SELECT
              t.*,
              m.name AS mode_name,
              m.badge AS mode_badge,
              COALESCE(COUNT(CASE WHEN r.payment_status != 'rejected' THEN 1 END), 0) AS filled_slots
            FROM tournaments t
            LEFT JOIN game_modes m ON m.slug = t.mode_slug
            LEFT JOIN registrations r ON r.tournament_id = t.id
            GROUP BY t.id
            ORDER BY t.is_featured DESC, t.id DESC
          `)
          .all();

        const { results: allWinners } = await db
          .prepare('SELECT tournament_id, slot_number, in_game_name, player_name, winner_rank, prize_won FROM registrations WHERE winner_rank IN (1, 2, 3) ORDER BY winner_rank ASC')
          .all();

        const winnersByT = new Map();
        for (const w of allWinners || []) {
          if (!winnersByT.has(w.tournament_id)) winnersByT.set(w.tournament_id, []);
          winnersByT.get(w.tournament_id).push(w);
        }

        const tournaments = (rawTournaments || []).map((t) => ({
          ...t,
          room_id: t.room_visible === 2 ? t.room_id : '',
          room_password: t.room_visible === 2 ? t.room_password : '',
          effective_qr_url: t.custom_qr_url || settings.payment_qr_url || '',
          effective_upi_id: t.custom_upi_id || settings.upi_id || '',
          winners: winnersByT.get(t.id) || []
        }));

        return json({ settings, modes: modes || [], tournaments });
      }

      let match;
      if (method === 'GET' && (match = path.match(/^\/api\/tournaments\/(\d+)$/))) {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Login required' }, 401);
        await autoStartDueTournaments(db);
        const id = Number(match[1]);
        const settings = await getSettingsMap(db, false);

        const tournament = await db
          .prepare(`
            SELECT
              t.*,
              m.name AS mode_name,
              m.badge AS mode_badge,
              COALESCE(COUNT(CASE WHEN r.payment_status != 'rejected' THEN 1 END), 0) AS filled_slots
            FROM tournaments t
            LEFT JOIN game_modes m ON m.slug = t.mode_slug
            LEFT JOIN registrations r ON r.tournament_id = t.id
            WHERE t.id = ?1
            GROUP BY t.id
          `)
          .bind(id)
          .first();

        if (!tournament) return json({ error: 'Tournament not found' }, 404);

        const { results: registrations } = await db
          .prepare(`
            SELECT id, tournament_id, user_id, slot_number, player_name, game_uid, in_game_name,
                   payment_status, winner_rank, prize_won, created_at
            FROM registrations
            WHERE tournament_id = ?1 AND payment_status != 'rejected'
            ORDER BY slot_number ASC
          `)
          .bind(id)
          .all();

        const safeTournament = {
          ...tournament,
          room_id: tournament.room_visible === 2 ? tournament.room_id : '',
          room_password: tournament.room_visible === 2 ? tournament.room_password : '',
          effective_qr_url: tournament.custom_qr_url || settings.payment_qr_url || '',
          effective_upi_id: tournament.custom_upi_id || settings.upi_id || ''
        };

        const safeRegistrations = (registrations || []).map((r) => ({
          slot_number: r.slot_number,
          is_mine: r.user_id === user.id,
          in_game_name: r.user_id === user.id ? r.in_game_name : '',
          game_uid: r.user_id === user.id ? r.game_uid : '',
          payment_status: r.payment_status,
          winner_rank: r.winner_rank,
          prize_won: r.prize_won
        }));

        const winners = (registrations || [])
          .filter((r) => r.winner_rank === 1 || r.winner_rank === 2 || r.winner_rank === 3)
          .sort((a, b) => a.winner_rank - b.winner_rank)
          .map((r) => ({
            slot_number: r.slot_number,
            in_game_name: r.in_game_name,
            player_name: r.player_name,
            winner_rank: r.winner_rank,
            prize_won: r.prize_won
          }));

        return json({ tournament: safeTournament, registrations: safeRegistrations, winners });
      }

      if (method === 'POST' && (match = path.match(/^\/api\/tournaments\/(\d+)\/room-access$/))) {
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Login required' }, 401);
        await autoStartDueTournaments(db);
        const id = Number(match[1]);
        const body = await readBody(request);
        const gameUid = String(body.game_uid || '').trim();
        if (!gameUid) return json({ error: 'Free Fire UID is required' }, 400);

        const tournament = await db
          .prepare('SELECT id, title, room_id, room_password, room_visible, match_time FROM tournaments WHERE id = ?1')
          .bind(id)
          .first();

        if (!tournament) return json({ error: 'Tournament not found' }, 404);

        if (tournament.room_visible === 0) {
          return json({ unlocked: false, message: 'Room ID & Password abhi Admin ne release nahi kiya hai. Match se 15 min pehle check karein!' });
        }

        const reg = await db
          .prepare("SELECT id, user_id, slot_number, in_game_name, payment_status FROM registrations WHERE tournament_id = ?1 AND game_uid = ?2 AND payment_status != 'rejected'")
          .bind(id, gameUid)
          .first();

        if (!reg) {
          return json({ unlocked: false, message: 'Is UID se is tournament me koi registration nahi mili.' }, 403);
        }
        if (reg.user_id !== user.id) {
          return json({ unlocked: false, message: 'This is not your UID! Sirf apna khud ka enrolled UID daalein.' }, 403);
        }
        if (reg.payment_status !== 'verified') {
          return json({ unlocked: false, message: 'Aapka payment abhi Pending hai. Admin verify karne ke baad Room ID unlock hogi.' }, 403);
        }

        return json({
          unlocked: true,
          slot_number: reg.slot_number,
          in_game_name: reg.in_game_name,
          room_id: tournament.room_id,
          room_password: tournament.room_password,
          match_time: tournament.match_time
        });
      }

      if (method === 'POST' && (match = path.match(/^\/api\/tournaments\/(\d+)\/register$/))) {
        await autoStartDueTournaments(db);
        const id = Number(match[1]);
        const body = await readBody(request);
        const authUser = await getAuthUser(request, db);
        if (!authUser) return json({ error: 'Slot book karne ke liye pehle Login karein.' }, 401);

        const playerName = String(body.player_name || authUser?.full_name || '').trim();
        const gameUid = String(body.game_uid || '').trim();
        const inGameName = String(body.in_game_name || '').trim();
        const phone = String(body.phone || '').trim();
        const paymentMethod = 'wallet';
        const utrNumber = 'WALLET_PAY';
        let slotNumber = body.slot_number ? Number(body.slot_number) : null;

        if (!playerName || !gameUid || !inGameName) {
          return json({ error: 'Player Name, Free Fire UID, aur In-Game Name zaroori hai.' }, 400);
        }
        if (paymentMethod === 'qr' && !utrNumber) {
          return json({ error: 'UPI Transaction ID / UTR Number daalein.' }, 400);
        }

        const tournament = await db.prepare('SELECT * FROM tournaments WHERE id = ?1').bind(id).first();
        if (!tournament) return json({ error: 'Tournament not found' }, 404);
        if (tournament.status !== 'open') {
          return json({ error: `Registration closed (Tournament status: ${tournament.status})` }, 400);
        }

        const totalFee = Number(tournament.entry_fee || 0) + Number(tournament.platform_fee || 0);

        // Enforce: 1 user can enroll only ONCE per match!
        const existingUserReg = await db
          .prepare("SELECT id, slot_number FROM registrations WHERE tournament_id = ?1 AND user_id = ?2 AND payment_status != 'rejected'")
          .bind(id, authUser.id)
          .first();
        if (existingUserReg) {
          return json({ error: `Aap pehle se is match me Slot #${existingUserReg.slot_number} par enrolled hain! Ek user ek match me sirf ek baar hi enroll kar sakta hai.` }, 409);
        }

        if (paymentMethod === 'wallet') {
          if (authUser.wallet_balance < totalFee) {
            return json({ error: `Please add more balance to enroll in this game! (Required: ₹${totalFee}, Available: ₹${authUser.wallet_balance})` }, 400);
          }
        }

        const existingUid = await db
          .prepare("SELECT id, slot_number FROM registrations WHERE tournament_id = ?1 AND game_uid = ?2 AND payment_status != 'rejected'")
          .bind(id, gameUid)
          .first();
        if (existingUid) {
          return json({ error: `Ye Free Fire UID pehle se Slot #${existingUid.slot_number} me registered hai.` }, 409);
        }

        const { results: occupiedRows } = await db
          .prepare("SELECT slot_number FROM registrations WHERE tournament_id = ?1 AND payment_status != 'rejected'")
          .bind(id)
          .all();
        const occupied = new Set((occupiedRows || []).map((r) => r.slot_number));

        if (occupied.size >= tournament.max_slots) {
          return json({ error: 'Sabhi slots full ho chuke hain!' }, 409);
        }

        if (slotNumber !== null) {
          if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > tournament.max_slots) {
            return json({ error: `Slot number 1 se ${tournament.max_slots} ke beech hona chahiye.` }, 400);
          }
          if (occupied.has(slotNumber)) {
            return json({ error: `Slot #${slotNumber} pehle se booked hai. Koi aur khali slot chunein.` }, 409);
          }
        } else {
          for (let s = 1; s <= tournament.max_slots; s++) {
            if (!occupied.has(s)) {
              slotNumber = s;
              break;
            }
          }
        }

        await db
          .prepare("DELETE FROM registrations WHERE tournament_id = ?1 AND slot_number = ?2 AND payment_status = 'rejected'")
          .bind(id, slotNumber)
          .run();

        const initialStatus = paymentMethod === 'wallet' ? 'verified' : 'pending';

        if (paymentMethod === 'wallet') {
          const deduct = await db
            .prepare('UPDATE users SET wallet_balance = wallet_balance - ?1 WHERE id = ?2 AND wallet_balance >= ?1')
            .bind(totalFee, authUser.id)
            .run();
          if (!deduct.meta?.changes) {
            return json({ error: 'Insufficient wallet balance.' }, 400);
          }
        }

        const insertRes = await db
          .prepare(`
            INSERT INTO registrations (
              tournament_id, user_id, slot_number, player_name, game_uid, in_game_name,
              phone, utr_number, amount_paid, payment_status
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
          `)
          .bind(id, authUser ? authUser.id : null, slotNumber, playerName, gameUid, inGameName, phone, utrNumber, totalFee, initialStatus)
          .run();

        if (occupied.size + 1 >= tournament.max_slots) {
          await db.prepare("UPDATE tournaments SET status = 'full' WHERE id = ?1 AND status = 'open'").bind(id).run();
        }

        return json({
          ok: true,
          message: paymentMethod === 'wallet'
            ? `Slot #${slotNumber} Wallet se instantly book & verify ho gaya!`
            : `Slot #${slotNumber} booked! Payment verification pending.`,
          registration_id: insertRes.meta?.last_row_id,
          slot_number: slotNumber
        }, 201);
      }

      // Per-Tournament Private Chat (Only paid/enrolled players in that tournament!)
      if (method === 'GET' && (match = path.match(/^\/api\/tournaments\/(\d+)\/chat$/))) {
        const tid = Number(match[1]);
        const user = await getAuthUser(request, db);
        if (!user) {
          return json({ allowed: false, error: 'Tournament chat dekhne ke liye Login karein.' }, 401);
        }
        const enrolled = await db
          .prepare("SELECT id FROM registrations WHERE tournament_id = ?1 AND user_id = ?2 AND payment_status != 'rejected'")
          .bind(tid, user.id)
          .first();
        if (!enrolled) {
          return json({ allowed: false, error: 'Sirf is match me paise dekar join hue players hi chat kar sakte hain!' }, 403);
        }
        const { results } = await db
          .prepare('SELECT id, user_id, sender_name, sender_avatar, message, created_at FROM chat_messages WHERE tournament_id = ?1 ORDER BY id DESC LIMIT 50')
          .bind(tid)
          .all();
        return json({ allowed: true, messages: (results || []).reverse() });
      }

      if (method === 'POST' && (match = path.match(/^\/api\/tournaments\/(\d+)\/chat$/))) {
        const tid = Number(match[1]);
        const user = await getAuthUser(request, db);
        if (!user) return json({ error: 'Login required' }, 401);

        const enrolled = await db
          .prepare("SELECT id FROM registrations WHERE tournament_id = ?1 AND user_id = ?2 AND payment_status != 'rejected'")
          .bind(tid, user.id)
          .first();
        if (!enrolled) {
          return json({ error: 'Sirf is match me paise dekar join hue players hi message bhej sakte hain!' }, 403);
        }

        const b = await readBody(request);
        const message = String(b.message || '').trim().slice(0, 400);
        if (!message) return json({ error: 'Message likhein.' }, 400);

        await db
          .prepare('INSERT INTO chat_messages (tournament_id, user_id, sender_name, sender_avatar, message) VALUES (?1, ?2, ?3, ?4, ?5)')
          .bind(tid, user.id, user.full_name, user.avatar_url || '', message)
          .run();

        return json({ ok: true }, 201);
      }

      // ==================== ADMIN ROUTES ====================

      if (method === 'POST' && path === '/api/admin/login') {
        const body = await readBody(request);
        const password = String(body.password || '');
        const row = await db.prepare("SELECT value FROM site_settings WHERE key = 'admin_password'").first();
        const expected = (row && row.value) ? row.value : (env.ADMIN_PASSWORD || 'admin123');

        if (password !== expected) {
          return json({ error: 'Galat Admin Password!' }, 401);
        }
        return json({ ok: true, token: expected });
      }

      if (path.startsWith('/api/admin/')) {
        const isAdmin = await verifyAdmin(request, env);
        if (!isAdmin) {
          return json({ error: 'Unauthorized: Invalid admin password' }, 401);
        }

        if (method === 'GET' && path === '/api/admin/dashboard') {
          const settings = await getSettingsMap(db, false);
          const { results: modes } = await db.prepare('SELECT * FROM game_modes ORDER BY sort_order ASC, id ASC').all();
          const { results: tournaments } = await db
            .prepare(`
              SELECT
                t.*,
                m.name AS mode_name,
                COALESCE(COUNT(CASE WHEN r.payment_status != 'rejected' THEN 1 END), 0) AS filled_slots,
                COALESCE(COUNT(CASE WHEN r.payment_status = 'verified' THEN 1 END), 0) AS verified_slots,
                COALESCE(COUNT(CASE WHEN r.payment_status = 'pending' THEN 1 END), 0) AS pending_slots
              FROM tournaments t
              LEFT JOIN game_modes m ON m.slug = t.mode_slug
              LEFT JOIN registrations r ON r.tournament_id = t.id
              GROUP BY t.id
              ORDER BY t.id DESC
            `)
            .all();

          const stats = await db
            .prepare(`
              SELECT
                (SELECT COUNT(*) FROM tournaments) AS total_tournaments,
                (SELECT COUNT(*) FROM users) AS total_users,
                (SELECT COUNT(*) FROM deposit_requests WHERE status = 'pending') AS pending_deposits,
                (SELECT COUNT(*) FROM withdrawal_requests WHERE status = 'pending') AS pending_withdrawals,
                COUNT(CASE WHEN payment_status = 'verified' THEN 1 END) AS verified_players,
                COUNT(CASE WHEN payment_status = 'pending' THEN 1 END) AS pending_players,
                COALESCE(SUM(CASE WHEN payment_status = 'verified' THEN amount_paid ELSE 0 END), 0) AS total_collected,
                COALESCE(SUM(prize_won), 0) AS total_prizes_awarded
              FROM registrations
            `)
            .first();

          return json({ settings, modes: modes || [], tournaments: tournaments || [], stats: stats || {} });
        }

        if (method === 'GET' && path === '/api/admin/deposits') {
          const { results } = await db
            .prepare(`
              SELECT d.*, u.username, u.email, u.full_name, u.age, u.avatar_url, u.wallet_balance
              FROM deposit_requests d
              JOIN users u ON u.id = d.user_id
              ORDER BY CASE WHEN d.status = 'pending' THEN 0 ELSE 1 END, d.id DESC
            `)
            .all();
          return json({ deposits: results || [] });
        }

        if (method === 'PUT' && (match = path.match(/^\/api\/admin\/deposits\/(\d+)$/))) {
          await autoStartDueTournaments(db);
        const id = Number(match[1]);
          const b = await readBody(request);
          const action = b.action;
          const adminNote = String(b.admin_note || '').trim();

          const dep = await db.prepare('SELECT * FROM deposit_requests WHERE id = ?1').bind(id).first();
          if (!dep) return json({ error: 'Deposit request not found' }, 404);
          if (dep.status !== 'pending') return json({ error: `Already ${dep.status}` }, 400);

          if (action === 'approve') {
            await db.batch([
              db.prepare("UPDATE deposit_requests SET status = 'approved', admin_note = ?1, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?2").bind(adminNote, id),
              db.prepare('UPDATE users SET wallet_balance = wallet_balance + ?1 WHERE id = ?2').bind(dep.amount, dep.user_id)
            ]);
            await pushNotification(db, 'user', dep.user_id, '✅ Money Added!', `Admin ne aapke wallet me ₹${dep.amount} add kar diye hain!`);
            return json({ ok: true, message: `₹${dep.amount} user ke wallet me add kar diye gaye!` });
          } else if (action === 'reject') {
            await db
              .prepare("UPDATE deposit_requests SET status = 'rejected', admin_note = ?1, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?2")
              .bind(adminNote, id)
              .run();
            await pushNotification(db, 'user', dep.user_id, '❌ Deposit Rejected', `Aapki ₹${dep.amount} ki deposit request reject ho gayi hai.`);
            return json({ ok: true, message: 'Deposit request rejected.' });
          }
          return json({ error: 'Invalid action' }, 400);
        }

        if (method === 'GET' && path === '/api/admin/withdrawals') {
          const { results } = await db
            .prepare(`
              SELECT w.*, u.username, u.email, u.full_name, u.avatar_url, u.wallet_balance
              FROM withdrawal_requests w
              JOIN users u ON u.id = w.user_id
              ORDER BY CASE WHEN w.status = 'pending' THEN 0 ELSE 1 END, w.id DESC
            `)
            .all();
          return json({ withdrawals: results || [] });
        }

        if (method === 'PUT' && (match = path.match(/^\/api\/admin\/withdrawals\/(\d+)$/))) {
          await autoStartDueTournaments(db);
        const id = Number(match[1]);
          const b = await readBody(request);
          const action = b.action;
          const adminNote = String(b.admin_note || '').trim();

          const wd = await db.prepare('SELECT * FROM withdrawal_requests WHERE id = ?1').bind(id).first();
          if (!wd) return json({ error: 'Withdrawal request not found' }, 404);
          if (wd.status !== 'pending') return json({ error: `Already ${wd.status}` }, 400);

          if (action === 'approve') {
            await db
              .prepare("UPDATE withdrawal_requests SET status = 'approved', admin_note = ?1, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?2")
              .bind(adminNote, id)
              .run();
            await pushNotification(db, 'user', wd.user_id, '✅ Withdrawal Paid!', `Aapke ₹${wd.amount} aapke UPI (${wd.upi_id}) par bhej diye gaye hain!`);
            return json({ ok: true, message: `₹${wd.amount} withdrawal marked as Paid!` });
          } else if (action === 'reject') {
            await db.batch([
              db.prepare("UPDATE withdrawal_requests SET status = 'rejected', admin_note = ?1, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?2").bind(adminNote, id),
              db.prepare('UPDATE users SET wallet_balance = wallet_balance + ?1 WHERE id = ?2').bind(wd.amount, wd.user_id)
            ]);
            await pushNotification(db, 'user', wd.user_id, '❌ Withdrawal Rejected', `Aapki ₹${wd.amount} withdrawal request reject hui aur paise wallet me refund kar diye gaye.`);
            return json({ ok: true, message: `Withdrawal rejected & ₹${wd.amount} refunded to user wallet.` });
          }
          return json({ error: 'Invalid action' }, 400);
        }

        if (method === 'POST' && (match = path.match(/^\/api\/admin\/registrations\/(\d+)\/credit-prize$/))) {
          await autoStartDueTournaments(db);
        const id = Number(match[1]);
          const b = await readBody(request);
          const rank = b.winner_rank ? Number(b.winner_rank) : null;
          const prize = Number(b.prize_won || 0);

          const reg = await db.prepare('SELECT * FROM registrations WHERE id = ?1').bind(id).first();
          if (!reg) return json({ error: 'Registration not found' }, 404);

          const prevPrize = Number(reg.prize_won || 0);
          const diff = prize - prevPrize;

          const batch = [
            db.prepare('UPDATE registrations SET winner_rank = ?1, prize_won = ?2 WHERE id = ?3').bind(rank, prize, id)
          ];
          if (reg.user_id && diff !== 0) {
            batch.push(db.prepare('UPDATE users SET wallet_balance = MAX(0, wallet_balance + ?1) WHERE id = ?2').bind(diff, reg.user_id));
          }
          await db.batch(batch);
          if (reg.user_id && prize > 0) {
            await pushNotification(db, 'user', reg.user_id, '🏆 Prize Won!', `Badhai ho! Aapne #${rank} rank jeet kar ₹${prize} hasil kiye aur wallet me add ho gaye!`);
          }
          return json({
            ok: true,
            credited_to_wallet: Boolean(reg.user_id && diff !== 0),
            message: reg.user_id ? `Prize ₹${prize} updated & credited to user wallet!` : `Prize ₹${prize} updated (Guest player - no user account linked).`
          });
        }

        if (method === 'GET' && path === '/api/admin/notifications') {
          const { results } = await db
            .prepare("SELECT id, title, message, is_read, created_at FROM notifications WHERE target_role = 'admin' ORDER BY id DESC LIMIT 25")
            .all();
          return json({ notifications: results || [] });
        }

        if (method === 'POST' && path === '/api/admin/fcm/register') {
          const b = await readBody(request);
          const fcmToken = String(b.token || '').trim();
          if (!fcmToken) return json({ error: 'Token required' }, 400);
          await db
            .prepare(`
              INSERT INTO fcm_tokens (token, role, user_id, updated_at)
              VALUES (?1, 'admin', NULL, CURRENT_TIMESTAMP)
              ON CONFLICT(token) DO UPDATE SET role = 'admin', user_id = NULL, updated_at = CURRENT_TIMESTAMP
            `)
            .bind(fcmToken)
            .run();
          return json({ ok: true });
        }

        if (method === 'POST' && path === '/api/admin/notifications/read') {
          await db.prepare("UPDATE notifications SET is_read = 1 WHERE target_role = 'admin' AND is_read = 0").run();
          return json({ ok: true });
        }

        if (method === 'GET' && path === '/api/admin/users') {
          const { results } = await db
            .prepare('SELECT id, username, email, full_name, age, is_age_verified, avatar_url, wallet_balance, created_at FROM users ORDER BY id DESC')
            .all();
          return json({ users: results || [] });
        }

        if (method === 'PUT' && (match = path.match(/^\/api\/admin\/users\/(\d+)\/wallet$/))) {
          await autoStartDueTournaments(db);
        const id = Number(match[1]);
          const b = await readBody(request);
          const balance = Number(b.wallet_balance);
          if (!Number.isFinite(balance) || balance < 0) {
            return json({ error: 'Valid wallet balance required' }, 400);
          }
          await db.prepare('UPDATE users SET wallet_balance = ?1 WHERE id = ?2').bind(balance, id).run();
          return json({ ok: true });
        }

        if (method === 'PUT' && path === '/api/admin/settings') {
          const body = await readBody(request);
          const stmt = db.prepare(`
            INSERT INTO site_settings (key, value, updated_at)
            VALUES (?1, ?2, CURRENT_TIMESTAMP)
            ON CONFLICT(key) DO UPDATE SET
              value = excluded.value,
              updated_at = CURRENT_TIMESTAMP
          `);
          const batch = [];
          for (const [key, val] of Object.entries(body)) {
            if (key === 'admin_password' && !String(val).trim()) continue;
            batch.push(stmt.bind(key, String(val ?? '')));
          }
          if (batch.length > 0) await db.batch(batch);
          return json({ ok: true, message: 'Site settings updated!' });
        }

        if (method === 'POST' && path === '/api/admin/modes') {
          const b = await readBody(request);
          const slug = String(b.slug || b.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const name = String(b.name || '').trim();
          if (!slug || !name) return json({ error: 'Mode name and slug required' }, 400);

          await db
            .prepare('INSERT INTO game_modes (slug, name, description, badge, default_slots, is_active, sort_order) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
            .bind(slug, name, String(b.description || ''), String(b.badge || ''), Number(b.default_slots || 48), b.is_active === 0 ? 0 : 1, Number(b.sort_order || 0))
            .run();
          return json({ ok: true });
        }

        if (method === 'PUT' && (match = path.match(/^\/api\/admin\/modes\/(\d+)$/))) {
          await autoStartDueTournaments(db);
        const id = Number(match[1]);
          const b = await readBody(request);
          await db
            .prepare('UPDATE game_modes SET name = ?1, description = ?2, badge = ?3, default_slots = ?4, is_active = ?5, sort_order = ?6 WHERE id = ?7')
            .bind(String(b.name || ''), String(b.description || ''), String(b.badge || ''), Number(b.default_slots || 48), b.is_active ? 1 : 0, Number(b.sort_order || 0), id)
            .run();
          return json({ ok: true });
        }

        if (method === 'DELETE' && (match = path.match(/^\/api\/admin\/modes\/(\d+)$/))) {
          await autoStartDueTournaments(db);
        const id = Number(match[1]);
          await db.prepare('DELETE FROM game_modes WHERE id = ?1').bind(id).run();
          return json({ ok: true });
        }

        if (method === 'POST' && path === '/api/admin/tournaments') {
          const b = await readBody(request);
          if (!b.title || !b.mode_slug) return json({ error: 'Title and Mode are required' }, 400);

          const res = await db
            .prepare(`
              INSERT INTO tournaments (
                title, game_name, mode_slug, entry_fee, platform_fee, max_slots,
                prize_1st, prize_2nd, prize_3rd, admin_share,
                status, match_time, map_name, room_id, room_password, room_visible,
                custom_qr_url, custom_upi_id, rules, is_featured
              ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)
            `)
            .bind(
              String(b.title), String(b.game_name || 'Free Fire'), String(b.mode_slug),
              Number(b.entry_fee ?? 1), Number(b.platform_fee ?? 1), Number(b.max_slots ?? 48),
              Number(b.prize_1st ?? 15), Number(b.prize_2nd ?? 10), Number(b.prize_3rd ?? 5), Number(b.admin_share ?? 20),
              String(b.status || 'open'), String(b.match_time || 'Today • 8:30 PM IST'), String(b.map_name || 'Bermuda'),
              String(b.room_id || ''), String(b.room_password || ''), Number(b.room_visible ?? 0),
              String(b.custom_qr_url || ''), String(b.custom_upi_id || ''), String(b.rules || ''), b.is_featured ? 1 : 0
            )
            .run();
          return json({ ok: true, id: res.meta?.last_row_id }, 201);
        }

        if (method === 'PUT' && (match = path.match(/^\/api\/admin\/tournaments\/(\d+)$/))) {
          const id = Number(match[1]);
          const b = await readBody(request);
          const prev = await db.prepare('SELECT status FROM tournaments WHERE id = ?1').bind(id).first();
          await db
            .prepare(`
              UPDATE tournaments SET
                title = ?1, game_name = ?2, mode_slug = ?3, entry_fee = ?4, platform_fee = ?5, max_slots = ?6,
                prize_1st = ?7, prize_2nd = ?8, prize_3rd = ?9, admin_share = ?10,
                status = ?11, match_time = ?12, map_name = ?13,
                room_id = ?14, room_password = ?15, room_visible = ?16,
                custom_qr_url = ?17, custom_upi_id = ?18, rules = ?19, is_featured = ?20
              WHERE id = ?21
            `)
            .bind(
              String(b.title), String(b.game_name || 'Free Fire'), String(b.mode_slug),
              Number(b.entry_fee ?? 1), Number(b.platform_fee ?? 1), Number(b.max_slots ?? 48),
              Number(b.prize_1st ?? 15), Number(b.prize_2nd ?? 10), Number(b.prize_3rd ?? 5), Number(b.admin_share ?? 20),
              String(b.status || 'open'), String(b.match_time || ''), String(b.map_name || 'Bermuda'),
              String(b.room_id || ''), String(b.room_password || ''), Number(b.room_visible ?? 0),
              String(b.custom_qr_url || ''), String(b.custom_upi_id || ''), String(b.rules || ''), b.is_featured ? 1 : 0, id
            )
            .run();
          if (prev && prev.status !== 'live' && b.status === 'live') {
            await notifyMatchStarted(db, id, String(b.title));
          }
          return json({ ok: true });
        }

        if (method === 'DELETE' && (match = path.match(/^\/api\/admin\/tournaments\/(\d+)$/))) {
          await autoStartDueTournaments(db);
        const id = Number(match[1]);
          await db.prepare('DELETE FROM tournaments WHERE id = ?1').bind(id).run();
          return json({ ok: true });
        }

        if (method === 'GET' && (match = path.match(/^\/api\/admin\/tournaments\/(\d+)\/registrations$/))) {
          await autoStartDueTournaments(db);
        const id = Number(match[1]);
          const { results } = await db
            .prepare('SELECT * FROM registrations WHERE tournament_id = ?1 ORDER BY slot_number ASC, id DESC')
            .bind(id)
            .all();
          return json({ registrations: results || [] });
        }

        if (method === 'PUT' && (match = path.match(/^\/api\/admin\/registrations\/(\d+)$/))) {
          await autoStartDueTournaments(db);
        const id = Number(match[1]);
          const b = await readBody(request);
          const existing = await db.prepare('SELECT * FROM registrations WHERE id = ?1').bind(id).first();
          if (!existing) return json({ error: 'Registration not found' }, 404);

          const paymentStatus = b.payment_status ?? existing.payment_status;
          const winnerRank = b.winner_rank !== undefined ? (b.winner_rank ? Number(b.winner_rank) : null) : existing.winner_rank;
          const prizeWon = b.prize_won !== undefined ? Number(b.prize_won) : existing.prize_won;
          const slotNumber = b.slot_number !== undefined ? Number(b.slot_number) : existing.slot_number;

          await db
            .prepare('UPDATE registrations SET payment_status = ?1, winner_rank = ?2, prize_won = ?3, slot_number = ?4 WHERE id = ?5')
            .bind(paymentStatus, winnerRank, prizeWon, slotNumber, id)
            .run();
          return json({ ok: true });
        }

        if (method === 'DELETE' && (match = path.match(/^\/api\/admin\/registrations\/(\d+)$/))) {
          await autoStartDueTournaments(db);
        const id = Number(match[1]);
          await db.prepare('DELETE FROM registrations WHERE id = ?1').bind(id).run();
          return json({ ok: true });
        }
      }

      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return json({ error: 'Route not found' }, 404);
    } catch (err) {
      return json({ error: err.message || 'Internal server error' }, 500);
    }
  }
};
