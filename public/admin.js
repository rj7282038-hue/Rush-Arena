let adminToken = localStorage.getItem('rush_arena_admin_token') || '';
let adminData = { settings: {}, modes: [], tournaments: [], stats: {} };

const esc = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

async function api(path, options = {}) {
  const url = typeof window.apiUrl === 'function' ? window.apiUrl(path) : path;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      ...(options.headers || {})
    }
  });
  if (res.status === 401 && path !== '/api/admin/login') {
    logout();
    throw new Error('Unauthorized');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const password = document.getElementById('admin-pass-input').value;
  const msg = document.getElementById('login-msg');
  try {
    const data = await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password })
    });
    adminToken = data.token;
    localStorage.setItem('rush_arena_admin_token', adminToken);
    showDashboard();
  } catch (err) {
    msg.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
});

function logout() {
  adminToken = '';
  localStorage.removeItem('rush_arena_admin_token');
  document.getElementById('login-view').style.display = 'block';
  document.getElementById('dashboard-view').style.display = 'none';
  document.getElementById('logout-btn').style.display = 'none';
}

function switchTab(name, btn) {
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById(`tab-${name}`).classList.add('active');
}

async function showDashboard() {
  try {
    adminData = await api('/api/admin/dashboard');
    document.getElementById('login-view').style.display = 'none';
    document.getElementById('dashboard-view').style.display = 'block';
    document.getElementById('logout-btn').style.display = 'inline-flex';
    renderStats();
    renderModeOptions();
    renderTournamentsTable();
    renderModesTable();
    renderSettingsForm();
    loadTournamentPlayers();
    loadDepositsAndUsers();
  } catch (err) {
    logout();
  }
}

function renderStats() {
  const s = adminData.stats || {};
  document.getElementById('stats-grid').innerHTML = `
    <div class="stat-card"><span>Total Tournaments</span><strong>${s.total_tournaments || 0}</strong></div>
    <div class="stat-card"><span>Registered Users (18+)</span><strong style="color:#93c5fd;">${s.total_users || 0}</strong></div>
    <div class="stat-card"><span>Pending Deposits</span><strong style="color:var(--amber);">${s.pending_deposits || 0}</strong></div>
    <div class="stat-card"><span>Pending Withdrawals</span><strong style="color:var(--accent);">${s.pending_withdrawals || 0}</strong></div>
    <div class="stat-card"><span>Verified Players</span><strong style="color:var(--green);">${s.verified_players || 0}</strong></div>
    <div class="stat-card"><span>Total Collected</span><strong>₹${s.total_collected || 0}</strong></div>
    <div class="stat-card"><span>Prizes Awarded</span><strong style="color:#93c5fd;">₹${s.total_prizes_awarded || 0}</strong></div>
  `;
}

function renderModeOptions() {
  const select = document.getElementById('tf-mode');
  select.innerHTML = adminData.modes
    .map((m) => `<option value="${esc(m.slug)}">${esc(m.name)} (${m.default_slots} slots)</option>`)
    .join('');

  const pSelect = document.getElementById('player-t-select');
  const prev = pSelect.value;
  pSelect.innerHTML = adminData.tournaments
    .map((t) => `<option value="${t.id}">#${t.id} — ${esc(t.title)} (${t.filled_slots}/${t.max_slots})</option>`)
    .join('');
  if (prev) pSelect.value = prev;
}

function renderTournamentsTable() {
  const tbody = document.getElementById('admin-tournaments-tbody');
  tbody.innerHTML = adminData.tournaments
    .map(
      (t) => `
      <tr>
        <td>#${t.id}</td>
        <td><strong>${esc(t.title)}</strong><br/><small style="color:var(--text-muted);">${esc(t.match_time)}</small></td>
        <td>${esc(t.mode_name || t.mode_slug)}</td>
        <td>₹${t.entry_fee} + ₹${t.platform_fee || 0} Fee</td>
        <td>${t.filled_slots}/${t.max_slots} <small>(${t.pending_slots} pend)</small></td>
        <td><strong>Pool: ₹${Number(t.prize_1st || 0) + Number(t.prize_2nd || 0) + Number(t.prize_3rd || 0)}</strong><br/><small>₹${t.prize_1st} / ₹${t.prize_2nd} / ₹${t.prize_3rd} (Admin ₹${t.admin_share})</small></td>
        <td>${t.room_id ? `<code>${esc(t.room_id)}</code> / <code>${esc(t.room_password)}</code>` : '<span style="color:var(--text-muted);">Not Set</span>'}<br/><small>Vis: ${t.room_visible === 2 ? 'Public' : t.room_visible === 1 ? 'Players' : 'Hidden'}</small></td>
        <td><span class="badge badge-${esc(t.status)}">${esc(t.status)}</span></td>
        <td style="display:flex; gap:5px; flex-wrap:wrap;">
          ${(t.status === 'open' || t.status === 'full') ? `<button class="btn btn-success btn-sm" onclick="quickStatus(${t.id}, 'live')">▶ Start</button>` : ''}
          ${t.status === 'live' ? `<button class="btn btn-secondary btn-sm" onclick="quickStatus(${t.id}, 'completed')">🏁 Finish</button>` : ''}
          <button class="btn btn-secondary btn-sm" onclick="editTournament(${t.id})">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteTournament(${t.id})">Del</button>
        </td>
      </tr>`
    )
    .join('');
}

function editTournament(id) {
  const t = adminData.tournaments.find((x) => x.id === id);
  if (!t) return;
  document.getElementById('t-form-title').textContent = `✏️ Edit Tournament #${t.id}`;
  document.getElementById('tf-id').value = t.id;
  document.getElementById('tf-title').value = t.title;
  document.getElementById('tf-game').value = t.game_name;
  document.getElementById('tf-mode').value = t.mode_slug;
  document.getElementById('tf-status').value = t.status;
  document.getElementById('tf-fee').value = t.entry_fee;
  document.getElementById('tf-platform-fee').value = t.platform_fee ?? 1;
  document.getElementById('tf-slots').value = t.max_slots;
  document.getElementById('tf-p1').value = t.prize_1st;
  document.getElementById('tf-p2').value = t.prize_2nd;
  document.getElementById('tf-p3').value = t.prize_3rd;
  document.getElementById('tf-admin-share').value = t.admin_share;
  document.getElementById('tf-time').value = t.match_time;
  document.getElementById('tf-time-picker').value = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t.match_time || '') ? t.match_time.slice(0, 16) : '';
  document.getElementById('tf-map').value = t.map_name;
  document.getElementById('tf-room-id').value = t.room_id || '';
  document.getElementById('tf-room-pass').value = t.room_password || '';
  document.getElementById('tf-room-vis').value = String(t.room_visible || 0);
  document.getElementById('tf-featured').value = String(t.is_featured || 0);
  document.getElementById('tf-rules').value = t.rules || '';
  updatePoolPreview();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updatePoolPreview() {
  const p1 = Number(document.getElementById('tf-p1').value || 0);
  const p2 = Number(document.getElementById('tf-p2').value || 0);
  const p3 = Number(document.getElementById('tf-p3').value || 0);
  document.getElementById('tf-pool-total').textContent = `(Total Pool: ₹${p1 + p2 + p3})`;
}

async function quickStatus(id, newStatus) {
  const t = adminData.tournaments.find((x) => x.id === id);
  if (!t) return;
  await api(`/api/admin/tournaments/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ ...t, status: newStatus })
  });
  await showDashboard();
}

function resetTournamentForm() {
  document.getElementById('t-form-title').textContent = '➕ Create / Edit Tournament';
  document.getElementById('tournament-form').reset();
  document.getElementById('tf-id').value = '';
}

document.getElementById('tournament-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('tf-id').value;
  const payload = {
    title: document.getElementById('tf-title').value,
    game_name: document.getElementById('tf-game').value,
    mode_slug: document.getElementById('tf-mode').value,
    status: document.getElementById('tf-status').value,
    entry_fee: Number(document.getElementById('tf-fee').value),
    platform_fee: Number(document.getElementById('tf-platform-fee').value),
    max_slots: Number(document.getElementById('tf-slots').value),
    prize_1st: Number(document.getElementById('tf-p1').value),
    prize_2nd: Number(document.getElementById('tf-p2').value),
    prize_3rd: Number(document.getElementById('tf-p3').value),
    admin_share: Number(document.getElementById('tf-admin-share').value),
    match_time: document.getElementById('tf-time').value,
    map_name: document.getElementById('tf-map').value,
    room_id: document.getElementById('tf-room-id').value,
    room_password: document.getElementById('tf-room-pass').value,
    room_visible: Number(document.getElementById('tf-room-vis').value),
    is_featured: Number(document.getElementById('tf-featured').value),
    rules: document.getElementById('tf-rules').value
  };

  const msg = document.getElementById('tf-msg');
  try {
    if (id) {
      await api(`/api/admin/tournaments/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      msg.innerHTML = '<div class="alert alert-success">✅ Tournament updated!</div>';
    } else {
      await api('/api/admin/tournaments', { method: 'POST', body: JSON.stringify(payload) });
      msg.innerHTML = '<div class="alert alert-success">✅ New tournament created!</div>';
      resetTournamentForm();
    }
    await showDashboard();
  } catch (err) {
    msg.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
});

async function deleteTournament(id) {
  if (!confirm('Delete this tournament and all its registrations?')) return;
  await api(`/api/admin/tournaments/${id}`, { method: 'DELETE' });
  await showDashboard();
}

// Players Tab
async function loadTournamentPlayers() {
  const tid = document.getElementById('player-t-select').value;
  const tbody = document.getElementById('admin-players-tbody');
  if (!tid) {
    tbody.innerHTML = '<tr><td colspan="9">No tournament selected.</td></tr>';
    return;
  }
  const t = adminData.tournaments.find((x) => String(x.id) === String(tid));
  const data = await api(`/api/admin/tournaments/${tid}/registrations`);
  const rows = data.registrations || [];
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="9" style="color:var(--text-muted);">Abhi koi player register nahi hua hai.</td></tr>';
    return;
  }

  tbody.innerHTML = rows
    .map(
      (r) => `
      <tr>
        <td><strong>#${r.slot_number}</strong></td>
        <td>${esc(r.player_name)}</td>
        <td><code>${esc(r.game_uid)}</code></td>
        <td>${esc(r.in_game_name)}</td>
        <td>${esc(r.phone)}</td>
        <td><code>${esc(r.utr_number)}</code></td>
        <td><span class="badge badge-${r.payment_status === 'verified' ? 'open' : r.payment_status === 'pending' ? 'full' : 'live'}">${esc(r.payment_status)}</span></td>
        <td>${r.winner_rank ? `🏆 #${r.winner_rank} (₹${r.prize_won})` : '-'}</td>
        <td style="display:flex; gap:5px; flex-wrap:wrap;">
          <button class="btn btn-success btn-sm" onclick="updateReg(${r.id}, {payment_status:'verified'})">Verify</button>
          <button class="btn btn-secondary btn-sm" onclick="updateReg(${r.id}, {payment_status:'rejected'})">Reject</button>
          <select class="form-control" style="width:auto; padding:4px 6px; font-size:0.75rem;" onchange="setWinner(${r.id}, this.value, ${t?.prize_1st || 15}, ${t?.prize_2nd || 10}, ${t?.prize_3rd || 5})">
            <option value="">Set Winner</option>
            <option value="1" ${r.winner_rank === 1 ? 'selected' : ''}>🥇 1st (₹${t?.prize_1st || 15})</option>
            <option value="2" ${r.winner_rank === 2 ? 'selected' : ''}>🥈 2nd (₹${t?.prize_2nd || 10})</option>
            <option value="3" ${r.winner_rank === 3 ? 'selected' : ''}>🥉 3rd (₹${t?.prize_3rd || 5})</option>
            <option value="0">Clear</option>
          </select>
          <button class="btn btn-danger btn-sm" onclick="deleteReg(${r.id})">✕</button>
        </td>
      </tr>`
    )
    .join('');
}

async function updateReg(id, body) {
  await api(`/api/admin/registrations/${id}`, { method: 'PUT', body: JSON.stringify(body) });
  await showDashboard();
}

async function setWinner(id, rankStr, p1, p2, p3) {
  const rank = Number(rankStr);
  const prize = rank === 1 ? p1 : rank === 2 ? p2 : rank === 3 ? p3 : 0;
  const res = await api(`/api/admin/registrations/${id}/credit-prize`, {
    method: 'POST',
    body: JSON.stringify({ winner_rank: rank || null, prize_won: prize })
  });
  alert(res.message);
  await showDashboard();
}

async function deleteReg(id) {
  if (!confirm('Remove player and free slot?')) return;
  await api(`/api/admin/registrations/${id}`, { method: 'DELETE' });
  await showDashboard();
}

// Modes Tab
function renderModesTable() {
  document.getElementById('admin-modes-tbody').innerHTML = adminData.modes
    .map(
      (m) => `
      <tr>
        <td><code>${esc(m.slug)}</code></td>
        <td><strong>${esc(m.name)}</strong></td>
        <td>${esc(m.badge)}</td>
        <td>${m.default_slots}</td>
        <td>${m.is_active ? '✅ Active' : '❌ Hidden'}</td>
        <td>
          <button class="btn btn-secondary btn-sm" onclick='toggleMode(${JSON.stringify(m)})'>${m.is_active ? 'Disable' : 'Enable'}</button>
          <button class="btn btn-danger btn-sm" onclick="deleteMode(${m.id})">Del</button>
        </td>
      </tr>`
    )
    .join('');
}

document.getElementById('mode-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/admin/modes', {
    method: 'POST',
    body: JSON.stringify({
      name: document.getElementById('mf-name').value,
      badge: document.getElementById('mf-badge').value,
      default_slots: Number(document.getElementById('mf-slots').value),
      description: document.getElementById('mf-desc').value
    })
  });
  document.getElementById('mode-form').reset();
  await showDashboard();
});

async function toggleMode(m) {
  await api(`/api/admin/modes/${m.id}`, {
    method: 'PUT',
    body: JSON.stringify({ ...m, is_active: m.is_active ? 0 : 1 })
  });
  await showDashboard();
}

async function deleteMode(id) {
  if (!confirm('Delete this mode?')) return;
  await api(`/api/admin/modes/${id}`, { method: 'DELETE' });
  await showDashboard();
}

// Settings & QR Tab
const SETTING_KEYS = [
  'site_name', 'site_tagline', 'upi_id', 'theme_accent', 'payment_qr_url',
  'notification_sound_url', 'announcement_text', 'hero_title', 'hero_subtitle',
  'payment_instructions', 'default_rules', 'whatsapp_link', 'telegram_link',
  'instagram_link', 'footer_text'
];

function renderSettingsForm() {
  const s = adminData.settings || {};
  for (const key of SETTING_KEYS) {
    const el = document.getElementById(`sf-${key}`);
    if (el) el.value = s[key] || '';
  }
  const preview = document.getElementById('sf-qr-preview');
  if (s.payment_qr_url) {
    preview.src = s.payment_qr_url;
    preview.style.display = 'block';
  } else {
    preview.style.display = 'none';
  }
}

function handleQrUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const maxDim = 280;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      document.getElementById('sf-payment_qr_url').value = dataUrl;
      const preview = document.getElementById('sf-qr-preview');
      preview.src = dataUrl;
      preview.style.display = 'block';
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

document.getElementById('settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {};
  for (const key of SETTING_KEYS) {
    const el = document.getElementById(`sf-${key}`);
    if (el) payload[key] = el.value;
  }
  const newPass = document.getElementById('sf-admin_password').value.trim();
  if (newPass) payload.admin_password = newPass;

  const msg = document.getElementById('sf-msg');
  try {
    await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
    if (newPass) {
      adminToken = newPass;
      localStorage.setItem('rush_arena_admin_token', adminToken);
      document.getElementById('sf-admin_password').value = '';
    }
    msg.innerHTML = '<div class="alert alert-success">✅ All website settings & QR saved!</div>';
    await showDashboard();
  } catch (err) {
    msg.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
});

if (adminToken) {
  showDashboard();
}

// ==================== DEPOSITS & USERS MANAGEMENT ====================

async function loadDepositsAndUsers() {
  const [depData, wdData, userData] = await Promise.all([
    api('/api/admin/deposits'),
    api('/api/admin/withdrawals'),
    api('/api/admin/users')
  ]);

  const depBody = document.getElementById('admin-deposits-tbody');
  const deps = depData.deposits || [];
  depBody.innerHTML = deps.length
    ? deps
        .map(
          (d) => `
        <tr>
          <td>#${d.id}</td>
          <td>
            <div style="display:flex; align-items:center; gap:8px;">
              ${d.avatar_url ? `<img src="${esc(d.avatar_url)}" class="avatar-sm" />` : `<div class="avatar-sm">${esc((d.full_name || 'U')[0])}</div>`}
              <div>
                <strong>${esc(d.full_name)}</strong> <span class="badge-18">${d.age} yrs</span><br/>
                <small style="color:var(--text-muted);">@${esc(d.username)} • ${esc(d.email)}</small>
              </div>
            </div>
          </td>
          <td><strong style="color:var(--green); font-size:1rem;">₹${d.amount}</strong></td>
          <td>
            <a href="${esc(d.screenshot_url)}" target="_blank" title="Click to zoom">
              <img src="${esc(d.screenshot_url)}" style="width:52px; height:52px; object-fit:cover; border-radius:6px; border:1px solid var(--border);" />
            </a>
          </td>
          <td><code>${esc(d.utr_number || '-')}</code></td>
          <td><span class="badge badge-${d.status === 'approved' ? 'open' : d.status === 'pending' ? 'full' : 'live'}">${esc(d.status)}</span></td>
          <td>
            ${
              d.status === 'pending'
                ? `<button class="btn btn-success btn-sm" onclick="handleDeposit(${d.id}, 'approve')">✓ Approve & Add ₹${d.amount}</button>
                   <button class="btn btn-danger btn-sm" onclick="handleDeposit(${d.id}, 'reject')">✕ Reject</button>`
                : '<small style="color:var(--text-muted);">Reviewed</small>'
            }
          </td>
        </tr>`
        )
        .join('')
    : '<tr><td colspan="7" style="color:var(--text-muted);">Abhi koi deposit request nahi hai.</td></tr>';

  const wdBody = document.getElementById('admin-withdrawals-tbody');
  const wds = wdData.withdrawals || [];
  wdBody.innerHTML = wds.length
    ? wds
        .map(
          (w) => `
        <tr>
          <td>#${w.id}</td>
          <td><strong>${esc(w.full_name)}</strong><br/><small style="color:var(--text-muted);">@${esc(w.username)} • ${esc(w.email)}</small></td>
          <td><strong style="color:var(--accent); font-size:1rem;">₹${w.amount}</strong></td>
          <td><code>${esc(w.upi_id)}</code></td>
          <td>${esc(w.note || '-')}</td>
          <td><span class="badge badge-${w.status === 'approved' ? 'open' : w.status === 'pending' ? 'full' : 'live'}">${esc(w.status)}</span></td>
          <td>
            ${
              w.status === 'pending'
                ? `<button class="btn btn-success btn-sm" onclick="handleWithdrawal(${w.id}, 'approve')">✓ Mark Paid</button>
                   <button class="btn btn-danger btn-sm" onclick="handleWithdrawal(${w.id}, 'reject')">✕ Reject & Refund</button>`
                : '<small style="color:var(--text-muted);">Reviewed</small>'
            }
          </td>
        </tr>`
        )
        .join('')
    : '<tr><td colspan="7" style="color:var(--text-muted);">Abhi koi withdrawal request nahi hai.</td></tr>';

  const usersBody = document.getElementById('admin-users-tbody');
  const users = userData.users || [];
  usersBody.innerHTML = users.length
    ? users
        .map(
          (u) => `
        <tr>
          <td>#${u.id}</td>
          <td>
            <div style="display:flex; align-items:center; gap:8px;">
              ${u.avatar_url ? `<img src="${esc(u.avatar_url)}" class="avatar-sm" />` : `<div class="avatar-sm">${esc((u.full_name || 'U')[0])}</div>`}
              <strong>${esc(u.full_name)}</strong>
            </div>
          </td>
          <td>${esc(u.email)}</td>
          <td><code>@${esc(u.username)}</code></td>
          <td><span class="badge-18">✓ ${u.age} yrs (18+)</span></td>
          <td><strong style="color:var(--green);">₹${u.wallet_balance}</strong></td>
          <td style="display:flex; gap:6px; align-items:center;">
            <input id="uw-${u.id}" type="number" step="0.5" class="form-control" style="width:90px; padding:4px 8px;" value="${u.wallet_balance}" />
            <button class="btn btn-secondary btn-sm" onclick="editUserWallet(${u.id})">Save</button>
          </td>
        </tr>`
        )
        .join('')
    : '<tr><td colspan="7" style="color:var(--text-muted);">No registered users yet.</td></tr>';
}

async function handleDeposit(id, action) {
  await api(`/api/admin/deposits/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ action })
  });
  await showDashboard();
}

async function editUserWallet(id) {
  const val = Number(document.getElementById(`uw-${id}`).value);
  await api(`/api/admin/users/${id}/wallet`, {
    method: 'PUT',
    body: JSON.stringify({ wallet_balance: val })
  });
  await showDashboard();
}

async function handleWithdrawal(id, action) {
  await api(`/api/admin/withdrawals/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ action })
  });
  await showDashboard();
}

// ==================== ADMIN LIVE MOBILE & IN-APP NOTIFICATIONS ====================

let lastAdminNotifId = Number(localStorage.getItem('rush_last_admin_notif') || 0);

function handleRingtoneUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 600 * 1024) {
    alert('Audio file 600KB se chhoti honi chahiye! Ya URL paste karein.');
    return;
  }
  const reader = new FileReader();
  reader.onload = (e) => {
    document.getElementById('sf-notification_sound_url').value = e.target.result;
    playRingtone(e.target.result);
  };
  reader.readAsDataURL(file);
}

function playRingtone(customUrl) {
  try {
    if (customUrl && customUrl.trim()) {
      const audio = new Audio(customUrl.trim());
      audio.play().catch(() => playDefaultChime());
      return;
    }
    playDefaultChime();
  } catch (_) {}
}

function playDefaultChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [784, 988, 1318].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const t = ctx.currentTime + idx * 0.11;
      gain.gain.setValueAtTime(0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  } catch (_) {}
}

function showAdminNotification(title, message) {
  playRingtone(adminData.settings?.notification_sound_url);
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.showNotification === 'function') {
      window.AndroidBridge.showNotification(title, message);
    }
  } catch (_) {}

  const box = document.getElementById('toast-container');
  if (box) {
    const el = document.createElement('div');
    el.className = 'panel-box';
    el.style.cssText = 'margin:0; border-color:var(--green); box-shadow:0 8px 24px rgba(0,0,0,0.5);';
    el.innerHTML = `<strong style="color:var(--green); font-size:0.88rem;">${esc(title)}</strong><div style="font-size:0.8rem; margin-top:3px;">${esc(message)}</div>`;
    box.appendChild(el);
    setTimeout(() => el.remove(), 7000);
  }
}

async function pollAdminNotifications() {
  if (!adminToken) return;
  try {
    const data = await api('/api/admin/notifications');
    const list = (data.notifications || []).filter((n) => n.is_read === 0 && n.id > lastAdminNotifId);
    if (list.length > 0) {
      for (const n of list.reverse()) {
        showAdminNotification(n.title, n.message);
        if (n.id > lastAdminNotifId) lastAdminNotifId = n.id;
      }
      localStorage.setItem('rush_last_admin_notif', String(lastAdminNotifId));
      await api('/api/admin/notifications/read', { method: 'POST' });
      await showDashboard();
    }
  } catch (_) {}
}

setInterval(pollAdminNotifications, 3000);

let adminFcmRegistered = false;
async function registerAdminFcmDevice() {
  if (adminFcmRegistered || !adminToken) return;
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.getFcmToken === 'function') {
      const fcmToken = window.AndroidBridge.getFcmToken();
      if (fcmToken) {
        await api('/api/admin/fcm/register', {
          method: 'POST',
          body: JSON.stringify({ token: fcmToken })
        });
        adminFcmRegistered = true;
      }
    }
  } catch (_) {}
}
setInterval(registerAdminFcmDevice, 4000);
