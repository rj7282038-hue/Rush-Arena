let state = {
  settings: {},
  modes: [],
  tournaments: [],
  activeMode: 'all',
  activeStatus: 'upcoming',
  currentTournament: null,
  currentRegistrations: [],
  selectedSlot: null,
  userToken: localStorage.getItem('rush_arena_user_token') || '',
  user: null,
  userDeposits: [],
  userWithdrawals: [],
  userRegistrations: []
};

const esc = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

async function loadBootstrap() {
  try {
    const headers = state.userToken ? { 'X-User-Token': state.userToken } : {};
    const res = await fetch(apiUrl('/api/bootstrap'), { headers });
    const data = await res.json();
    state.settings = data.settings || {};
    state.modes = data.modes || [];
    state.tournaments = data.tournaments || [];
    applySettings();
    renderModes();
    renderTournaments();
  } catch (err) {
    document.getElementById('tournaments-grid').innerHTML =
      '<div class="alert alert-error">Failed to load tournaments. Please refresh.</div>';
  }
}

function updateAuthGate() {
  const gate = document.getElementById('auth-gate');
  const shell = document.getElementById('app-shell');
  if (state.user) {
    gate.style.display = 'none';
    shell.style.display = 'block';
  } else {
    gate.style.display = 'flex';
    shell.style.display = 'none';
  }
}

async function loadCurrentUser() {
  if (!state.userToken) {
    state.user = null;
    updateAuthGate();
    renderNavUser();
    renderEnrolledMatches();
    return;
  }
  try {
    const res = await fetch(apiUrl('/api/auth/me'), {
      headers: { 'X-User-Token': state.userToken }
    });
    if (!res.ok) {
      state.userToken = '';
      localStorage.removeItem('rush_arena_user_token');
      state.user = null;
      updateAuthGate();
      renderNavUser();
      renderEnrolledMatches();
      return;
    }
    const data = await res.json();
    state.user = data.user;
    state.userDeposits = data.deposits || [];
    state.userWithdrawals = data.withdrawals || [];
    state.userRegistrations = data.registrations || [];
    updateAuthGate();
    renderNavUser();
    renderEnrolledMatches();
  } catch {
    updateAuthGate();
    renderNavUser();
    renderEnrolledMatches();
  }
}

function renderNavUser() {
  const area = document.getElementById('nav-user-area');
  if (!state.user) {
    area.innerHTML = `<button class="btn btn-secondary btn-sm" onclick="openAuthModal('login')">🔐 Login / Register</button>`;
    return;
  }
  const u = state.user;
  const avatarHtml = u.avatar_url
    ? `<img src="${esc(u.avatar_url)}" class="avatar-sm" alt="Avatar" />`
    : `<div class="avatar-sm">${esc((u.full_name || 'U')[0].toUpperCase())}</div>`;

  area.innerHTML = `
    <div class="wallet-pill" onclick="openDepositModal()" title="Click to Add Money">
      <span>💰 ₹${Number(u.wallet_balance || 0).toFixed(2).replace(/\.00$/, '')}</span>
      <span class="wallet-plus">+</span>
    </div>
    <div class="user-pill" onclick="openProfileModal()">
      ${avatarHtml}
      <span>${esc(u.full_name)}</span>
      <span class="badge-18">18+</span>
    </div>
  `;
}

function applySettings() {
  const s = state.settings;
  if (s.theme_accent) {
    document.documentElement.style.setProperty('--accent', s.theme_accent);
  }
  document.title = `${s.site_name || 'Rush Arena'} — Free Fire Tournaments`;
  document.getElementById('site-name').textContent = s.site_name || 'RUSH ARENA';
  document.getElementById('site-tagline').textContent = s.site_tagline || '';
  const gateName = document.getElementById('gate-site-name');
  const gateTag = document.getElementById('gate-site-tagline');
  if (gateName) gateName.textContent = s.site_name || 'RUSH ARENA';
  if (gateTag) gateTag.textContent = s.site_tagline || 'Free Fire Tournaments • 18+ Only';
  document.getElementById('announcement-bar').textContent = s.announcement_text || '';
  document.getElementById('hero-title').textContent = s.hero_title || 'PLAY FOR ₹1. WIN REAL PRIZES.';
  document.getElementById('hero-subtitle').textContent = s.hero_subtitle || '';
  document.getElementById('default-rules').textContent = s.default_rules || '';
  document.getElementById('footer-text').textContent = s.footer_text || '';

  const links = [];
  if (s.whatsapp_link) links.push(`<a class="btn btn-secondary btn-sm" target="_blank" href="${esc(s.whatsapp_link)}">💬 WhatsApp</a>`);
  if (s.telegram_link) links.push(`<a class="btn btn-secondary btn-sm" target="_blank" href="${esc(s.telegram_link)}">✈️ Telegram</a>`);
  if (s.instagram_link) links.push(`<a class="btn btn-secondary btn-sm" target="_blank" href="${esc(s.instagram_link)}">📸 Instagram</a>`);
  document.getElementById('social-links').innerHTML = links.join('');
}

function renderModes() {
  const bar = document.getElementById('mode-bar');
  const buttons = [
    `<button class="mode-pill ${state.activeMode === 'all' ? 'active' : ''}" onclick="setMode('all')">🎮 All Modes</button>`
  ];
  for (const m of state.modes) {
    buttons.push(
      `<button class="mode-pill ${state.activeMode === m.slug ? 'active' : ''}" onclick="setMode('${esc(m.slug)}')">${esc(m.name)}</button>`
    );
  }
  bar.innerHTML = buttons.join('');
}

function setMode(slug) {
  state.activeMode = slug;
  renderModes();
  renderTournaments();
}

function setStatusFilter(status, btn) {
  state.activeStatus = status;
  document.querySelectorAll('.status-tab').forEach((b) => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  renderTournaments();
}

function renderEnrolledMatches() {
  const sec = document.getElementById('enrolled-section');
  const grid = document.getElementById('enrolled-grid');
  if (!state.user || !state.userRegistrations.length) {
    sec.style.display = 'none';
    return;
  }
  sec.style.display = 'block';
  grid.innerHTML = state.userRegistrations
    .map((r) => `
      <div class="enrolled-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <span class="badge badge-${esc(r.tournament_status)}">${esc(r.tournament_status)}</span>
          <strong>Slot #${r.slot_number}</strong>
        </div>
        <div style="font-weight:800; margin-bottom:4px;">${esc(r.title)}</div>
        <div style="color:var(--text-muted); font-size:0.78rem; margin-bottom:6px;">
          IGN: ${esc(r.in_game_name)} • ⏰ ${esc(r.match_time)}
        </div>
        <div style="font-size:0.78rem; margin-bottom:8px;">
          Payment: <strong style="color:${r.payment_status === 'verified' ? 'var(--green)' : 'var(--amber)'};">${esc(r.payment_status.toUpperCase())}</strong>
          ${r.prize_won > 0 ? ` • 🏆 Won: <strong style="color:var(--gold);">₹${r.prize_won}</strong>` : ''}
        </div>
        ${r.room_id ? `<div style="background:var(--bg); padding:6px 8px; border-radius:6px; font-size:0.76rem; margin-bottom:8px;">🔑 Room: <code>${esc(r.room_id)}</code> / Pass: <code>${esc(r.room_password)}</code></div>` : ''}
        <button class="btn btn-primary btn-sm" style="width:100%;" onclick="openTournament(${r.tournament_id})">Open Match & Chat</button>
      </div>
    `)
    .join('');
}

function formatMatchTiming(matchTime) {
  const raw = String(matchTime || '').trim();
  if (!raw) return { label: 'TBA', ts: null };
  // Parse ISO local datetime like 2026-12-18T20:30
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw)) {
    const dt = new Date(raw);
    if (!isNaN(dt.getTime())) {
      const label = dt.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
      return { label, ts: dt.getTime() };
    }
  }
  return { label: raw, ts: null };
}

function getCountdownText(ts) {
  if (!ts) return '';
  const diff = ts - Date.now();
  if (diff <= 0) return '⚡ Starting Now!';
  const hrs = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return hrs > 0 ? `⏳ Starts in ${hrs}h ${mins}m ${secs}s` : `⏳ Starts in ${mins}m ${secs}s`;
}

let autoStartedRefreshPending = false;
setInterval(() => {
  document.querySelectorAll('.match-countdown[data-ts]').forEach((el) => {
    const ts = Number(el.getAttribute('data-ts'));
    if (ts) {
      el.textContent = getCountdownText(ts);
      if (Date.now() >= ts && !autoStartedRefreshPending) {
        autoStartedRefreshPending = true;
        loadBootstrap().finally(() => {
          setTimeout(() => { autoStartedRefreshPending = false; }, 5000);
        });
      }
    }
  });
}, 1000);

function renderTournaments() {
  const grid = document.getElementById('tournaments-grid');
  let list = state.tournaments;
  if (state.activeMode !== 'all') {
    list = list.filter((t) => t.mode_slug === state.activeMode);
  }
  if (state.activeStatus === 'upcoming') {
    list = list.filter((t) => t.status === 'open' || t.status === 'full');
  } else if (state.activeStatus !== 'all') {
    list = list.filter((t) => t.status === state.activeStatus);
  }

  if (!list.length) {
    grid.innerHTML = `<div class="panel-box" style="grid-column:1/-1; text-align:center;">Is mode me abhi koi tournament nahi hai.</div>`;
    return;
  }

  grid.innerHTML = list
    .map((t) => {
      const pct = Math.min(100, Math.round(((t.filled_slots || 0) / (t.max_slots || 1)) * 100));
      const statusClass = `badge-${t.status || 'open'}`;
      const timing = formatMatchTiming(t.match_time);
      const totalPool = Number(t.prize_1st || 0) + Number(t.prize_2nd || 0) + Number(t.prize_3rd || 0);
      const platFee = Number(t.platform_fee || 0);
      const totalFee = Number(t.entry_fee || 0) + platFee;
      const feeLabel = platFee > 0 ? `₹${t.entry_fee} + ₹${platFee} Fee` : `₹${t.entry_fee} Entry`;
      const winnersHtml = (t.status === 'completed' && t.winners && t.winners.length)
        ? `<div style="background:var(--bg); border:1px solid rgba(251,191,36,0.35); border-radius:9px; padding:8px 10px; font-size:0.78rem;">
            <strong style="color:var(--gold); display:block; margin-bottom:4px;">🏆 Winners List:</strong>
            ${t.winners.map((w) => {
              const medal = w.winner_rank === 1 ? '🥇 1st' : w.winner_rank === 2 ? '🥈 2nd' : '🥉 3rd';
              return `<div style="display:flex; justify-content:space-between;"><span>${medal}: <strong>${esc(w.in_game_name || w.player_name)}</strong></span><span style="color:var(--green);">₹${w.prize_won}</span></div>`;
            }).join('')}
          </div>`
        : '';

      return `
      <div class="t-card">
        <div class="t-card-top">
          <div>
            <span class="badge badge-mode">${esc(t.mode_name || t.mode_slug)}</span>
            <span class="badge ${statusClass}">${esc(t.status)}</span>
          </div>
          <div style="font-weight:900; font-size:0.95rem; color:var(--green); text-align:right;">
            ₹${totalFee} Total<br/>
            <small style="font-size:0.68rem; color:var(--text-muted); font-weight:600;">(${feeLabel})</small>
          </div>
        </div>
        <div>
          <div class="t-title">${esc(t.title)}</div>
          <div class="t-meta">
            <span>🎮 ${esc(t.game_name)}</span>
            <span>🗺️ ${esc(t.map_name)}</span>
            <span>⏰ <strong>${esc(timing.label)}</strong></span>
          </div>
          ${timing.ts && (t.status === 'open' || t.status === 'full') ? `<div class="match-countdown" data-ts="${timing.ts}" style="font-size:0.78rem; color:var(--gold); font-weight:700; margin-top:4px;">${getCountdownText(timing.ts)}</div>` : ''}
        </div>
        <div class="prize-row">
          <div class="prize-box"><span>🥇 1st</span><strong>₹${t.prize_1st}</strong></div>
          <div class="prize-box"><span>🥈 2nd</span><strong>₹${t.prize_2nd}</strong></div>
          <div class="prize-box"><span>🥉 3rd</span><strong>₹${t.prize_3rd}</strong></div>
        </div>
        <div style="font-size:0.78rem; color:var(--text-muted); text-align:center;">Total Prize Pool: <strong style="color:var(--gold);">₹${totalPool}</strong></div>
        ${winnersHtml}
        <div class="progress-wrap">
          <div class="progress-labels">
            <span>Slots Filled</span>
            <strong>${t.filled_slots} / ${t.max_slots} Players</strong>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>
        ${t.status === 'completed'
          ? `<div style="display:flex; gap:8px;">
               <button class="btn btn-secondary" style="flex:1;" onclick="openTournament(${t.id})">🏆 View Winners</button>
               <button class="btn btn-primary" style="flex:1;" onclick="joinNewMatch()">🎮 Join New Match</button>
             </div>`
          : `<button class="btn btn-primary" onclick="openTournament(${t.id})">
               View ${t.max_slots} Slots & Join (₹${totalFee})
             </button>`}
      </div>`;
    })
    .join('');
}

async function openTournament(id) {
  const modal = document.getElementById('t-modal');
  modal.classList.add('open');
  document.getElementById('reg-msg').innerHTML = '';
  document.getElementById('room-result').innerHTML = '';

  const headers = state.userToken ? { 'X-User-Token': state.userToken } : {};
  const res = await fetch(apiUrl(`/api/tournaments/${id}`), { headers });
  const data = await res.json();
  if (!res.ok) {
    alert(data.error || 'Error loading tournament');
    closeModal();
    return;
  }

  state.currentTournament = data.tournament;
  state.currentRegistrations = data.registrations || [];
  state.currentWinners = data.winners || [];
  state.selectedSlot = null;
  renderModal();
}

function joinNewMatch() {
  closeModal();
  const upcomingBtn = document.querySelector('#status-tabs .status-tab');
  setStatusFilter('upcoming', upcomingBtn);
  document.getElementById('tournaments-section').scrollIntoView({ behavior: 'smooth' });
}

function closeModal() {
  document.getElementById('t-modal').classList.remove('open');
}

function toggleUtrField() {
  const method = document.getElementById('reg-pay-method').value;
  const utrGroup = document.getElementById('utr-group');
  const utrInput = document.getElementById('reg-utr');
  if (method === 'wallet') {
    utrGroup.style.display = 'none';
    utrInput.required = false;
  } else {
    utrGroup.style.display = 'block';
    utrInput.required = true;
  }
}

function renderModal() {
  const t = state.currentTournament;
  const regs = state.currentRegistrations;
  const regBySlot = new Map(regs.map((r) => [r.slot_number, r]));

  document.getElementById('m-mode-badge').textContent = t.mode_name || t.mode_slug;
  const sb = document.getElementById('m-status-badge');
  sb.textContent = t.status;
  sb.className = `badge badge-${t.status}`;
  document.getElementById('m-title').textContent = t.title;
  const mTiming = formatMatchTiming(t.match_time);
  document.getElementById('m-meta').innerHTML = `<span>🎮 ${esc(t.game_name)}</span><span>🗺️ ${esc(t.map_name)}</span><span>⏰ <strong>${esc(mTiming.label)}</strong></span>${mTiming.ts ? `<span class="match-countdown" data-ts="${mTiming.ts}" style="color:var(--gold); font-weight:700;">${getCountdownText(mTiming.ts)}</span>` : ''}`;

  document.getElementById('m-p1').textContent = `₹${t.prize_1st}`;
  document.getElementById('m-p2').textContent = `₹${t.prize_2nd}`;
  document.getElementById('m-p3').textContent = `₹${t.prize_3rd}`;
  document.getElementById('m-admin-share').textContent = `₹${t.admin_share}`;
  const platFee = Number(t.platform_fee || 0);
  const totalFee = Number(t.entry_fee || 0) + platFee;
  document.getElementById('m-entry-fee').textContent = platFee > 0 ? `₹${t.entry_fee} + ₹${platFee} Platform Fee = ₹${totalFee}` : `₹${totalFee}`;
  document.getElementById('m-slot-count').textContent = `${regs.length}/${t.max_slots}`;
  document.getElementById('m-rules').textContent = t.rules || state.settings.default_rules || '';

  const bal = Number(state.user?.wallet_balance || 0);
  document.getElementById('m-wallet-bal').textContent = `₹${bal}`;
  const lowBox = document.getElementById('low-balance-box');
  const submitBtn = document.getElementById('reg-submit-btn');
  const regForm = document.getElementById('register-form');
  const myReg = regs.find((r) => r.is_mine);

  if (t.status === 'completed') {
    lowBox.style.display = 'none';
    regForm.style.display = 'none';
    if (!document.getElementById('already-enrolled-banner')) {
      const b = document.createElement('div');
      b.id = 'already-enrolled-banner';
      regForm.parentNode.insertBefore(b, regForm);
    }
    const banner = document.getElementById('already-enrolled-banner');
    banner.className = 'panel-box';
    banner.style.display = 'block';
    const wList = (state.currentWinners || []).length
      ? state.currentWinners.map((w) => {
          const medal = w.winner_rank === 1 ? '🥇 1st Winner' : w.winner_rank === 2 ? '🥈 2nd Winner' : '🥉 3rd Winner';
          return `<div style="display:flex; justify-content:space-between; padding:8px 0; border-bottom:1px solid var(--border);">
            <span>${medal}: <strong>${esc(w.in_game_name || w.player_name)}</strong> <small style="color:var(--text-muted);">(Slot #${w.slot_number})</small></span>
            <strong style="color:var(--green);">₹${w.prize_won}</strong>
          </div>`;
        }).join('')
      : '<p style="color:var(--text-muted); font-size:0.84rem;">Winners abhi announce nahi hue hain.</p>';
    banner.innerHTML = `
      <h4 style="color:var(--gold); margin-bottom:8px;">🏆 Match Ended — Winners List</h4>
      ${wList}
      <button type="button" class="btn btn-primary" style="width:100%; margin-top:12px;" onclick="joinNewMatch()">🎮 Join in New Match</button>
    `;
  } else if (myReg) {
    lowBox.style.display = 'none';
    regForm.style.display = 'none';
    document.getElementById('reg-msg').innerHTML = '';
    if (!document.getElementById('already-enrolled-banner')) {
      const b = document.createElement('div');
      b.id = 'already-enrolled-banner';
      b.className = 'alert alert-success';
      regForm.parentNode.insertBefore(b, regForm);
    }
    const banner = document.getElementById('already-enrolled-banner');
    banner.className = 'alert alert-success';
    banner.style.display = 'block';
    banner.innerHTML = `✅ <strong>Aap pehle se is match me Slot #${myReg.slot_number} par enrolled hain!</strong><br/><small>Ek user ek match me sirf ek hi baar enroll kar sakta hai.</small>`;
  } else {
    const banner = document.getElementById('already-enrolled-banner');
    if (banner) banner.style.display = 'none';
    regForm.style.display = 'block';
    if (bal < totalFee) {
      lowBox.style.display = 'block';
      submitBtn.textContent = `Insufficient Balance (Need ₹${totalFee}) — Add Money First`;
    } else {
      lowBox.style.display = 'none';
      submitBtn.textContent = `Pay ₹${totalFee} from Wallet & Enroll Now`;
    }
  }
  if (state.user && !document.getElementById('reg-name').value) {
    document.getElementById('reg-name').value = state.user.full_name || '';
  }

  const slotsGrid = document.getElementById('slots-grid');
  const slotSelect = document.getElementById('reg-slot');
  const slotHtml = [];
  const optionsHtml = [];

  for (let s = 1; s <= t.max_slots; s++) {
    const r = regBySlot.get(s);
    if (r) {
      slotHtml.push(`
        <div class="slot-box slot-yellow" title="${r.is_mine ? 'Your Enrolled Slot' : 'Enrolled'}">
          <span>#${s}</span>
          ${r.is_mine ? '<span style="font-size:0.6rem;">YOU</span>' : ''}
        </div>
      `);
    } else {
      if (state.selectedSlot === null) state.selectedSlot = s;
      const isSel = state.selectedSlot === s;
      slotHtml.push(`
        <div class="slot-box slot-green ${isSel ? 'slot-selected' : ''}" onclick="selectSlot(${s})" title="Click to select Slot #${s}">
          <span>#${s}</span>
        </div>
      `);
      optionsHtml.push(`<option value="${s}" ${isSel ? 'selected' : ''}>Slot #${s} (Available)</option>`);
    }
  }

  slotsGrid.innerHTML = slotHtml.join('');
  slotSelect.innerHTML = optionsHtml.length ? optionsHtml.join('') : '<option value="">All Slots Full</option>';
  loadTournamentChat();
}

function selectSlot(slotNum) {
  state.selectedSlot = slotNum;
  renderModal();
}

document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = state.currentTournament;
  const totalFee = Number(t.entry_fee || 0) + Number(t.platform_fee || 0);
  const bal = Number(state.user?.wallet_balance || 0);
  if (bal < totalFee) {
    closeModal();
    openDepositModal();
    return;
  }

  const msgEl = document.getElementById('reg-msg');
  msgEl.innerHTML = '<div class="alert alert-info">Enrolling from Wallet...</div>';

  const payload = {
    payment_method: 'wallet',
    slot_number: Number(document.getElementById('reg-slot').value),
    player_name: document.getElementById('reg-name').value.trim(),
    game_uid: document.getElementById('reg-uid').value.trim(),
    in_game_name: document.getElementById('reg-ign').value.trim(),
    phone: document.getElementById('reg-phone').value.trim()
  };

  const headers = { 'Content-Type': 'application/json' };
  if (state.userToken) headers['X-User-Token'] = state.userToken;

  const res = await fetch(apiUrl(`/api/tournaments/${t.id}/register`), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
  const data = await res.json();

  if (!res.ok) {
    msgEl.innerHTML = `<div class="alert alert-error">${esc(data.error)}</div>`;
    return;
  }

  msgEl.innerHTML = `<div class="alert alert-success">✅ ${esc(data.message)}</div>`;
  document.getElementById('register-form').reset();
  await loadCurrentUser();
  await openTournament(t.id);
  await loadBootstrap();
});

async function checkRoomAccess() {
  const t = state.currentTournament;
  const uid = document.getElementById('room-check-uid').value.trim();
  const out = document.getElementById('room-result');
  if (!uid) {
    out.innerHTML = '<div class="alert alert-error">Apna Free Fire UID daalein.</div>';
    return;
  }

  const headers = { 'Content-Type': 'application/json' };
  if (state.userToken) headers['X-User-Token'] = state.userToken;
  const res = await fetch(apiUrl(`/api/tournaments/${t.id}/room-access`), {
    method: 'POST',
    headers,
    body: JSON.stringify({ game_uid: uid })
  });
  const data = await res.json();

  if (!data.unlocked) {
    out.innerHTML = `<div class="alert alert-info">${esc(data.message || data.error)}</div>`;
    return;
  }

  out.innerHTML = `
    <div class="alert alert-success">
      <strong>🔓 Room Unlocked!</strong><br/>
      Room ID: <code>${esc(data.room_id || 'TBA')}</code><br/>
      Password: <code>${esc(data.room_password || 'TBA')}</code>
    </div>`;
}

// ==================== AUTH, PROFILE & ADD MONEY ====================

function openAuthModal(tab = 'login') {
  updateAuthGate();
  switchAuthTab(tab);
}
function closeAuthModal() {
  updateAuthGate();
}
function switchAuthTab(tab) {
  document.getElementById('tab-btn-login').classList.toggle('active', tab === 'login');
  document.getElementById('tab-btn-register').classList.toggle('active', tab === 'register');
  document.getElementById('user-login-form').style.display = tab === 'login' ? 'block' : 'none';
  document.getElementById('user-register-form').style.display = tab === 'register' ? 'block' : 'none';
}

function compressImage(file, maxDim, cb) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      cb(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function compressAvatar(event, hiddenId, previewId) {
  const file = event.target.files[0];
  if (!file) return;
  compressImage(file, 200, (dataUrl) => {
    document.getElementById(hiddenId).value = dataUrl;
    const prev = document.getElementById(previewId);
    prev.src = dataUrl;
    prev.style.display = 'block';
  });
}

function compressScreenshot(event) {
  const file = event.target.files[0];
  if (!file) return;
  compressImage(file, 650, (dataUrl) => {
    document.getElementById('dep-screenshot-data').value = dataUrl;
    const prev = document.getElementById('dep-screenshot-preview');
    prev.src = dataUrl;
    prev.style.display = 'block';
  });
}

document.getElementById('user-login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('ul-msg');
  msg.innerHTML = '<div class="alert alert-info">Logging in...</div>';
  const res = await fetch(apiUrl('/api/auth/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: document.getElementById('ul-identifier').value.trim(),
      password: document.getElementById('ul-password').value
    })
  });
  const data = await res.json();
  if (!res.ok) {
    msg.innerHTML = `<div class="alert alert-error">${esc(data.error)}</div>`;
    return;
  }
  state.userToken = data.token;
  localStorage.setItem('rush_arena_user_token', data.token);
  await loadCurrentUser();
  await loadBootstrap();
});

document.getElementById('user-register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('ur-msg');
  const age = Number(document.getElementById('ur-age').value);
  if (age < 18) {
    msg.innerHTML = '<div class="alert alert-error">Sirf 18+ users hi register kar sakte hain!</div>';
    return;
  }
  msg.innerHTML = '<div class="alert alert-info">Creating account...</div>';
  const res = await fetch(apiUrl('/api/auth/register'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      full_name: document.getElementById('ur-name').value.trim(),
      email: document.getElementById('ur-email').value.trim(),
      username: document.getElementById('ur-username').value.trim(),
      age,
      password: document.getElementById('ur-password').value,
      avatar_url: document.getElementById('ur-avatar-data').value
    })
  });
  const data = await res.json();
  if (!res.ok) {
    msg.innerHTML = `<div class="alert alert-error">${esc(data.error)}</div>`;
    return;
  }
  state.userToken = data.token;
  localStorage.setItem('rush_arena_user_token', data.token);
  await loadCurrentUser();
  await loadBootstrap();
});

// Add Money / Deposit Modal
function openDepositModal() {
  if (!state.user) {
    openAuthModal('login');
    return;
  }
  document.getElementById('dep-msg').innerHTML = '';
  const upiId = state.settings.upi_id || 'rusharena@upi';
  document.getElementById('dep-upi-id').textContent = upiId;
  const qrImg = document.getElementById('dep-qr-img');
  if (state.settings.payment_qr_url) {
    qrImg.src = state.settings.payment_qr_url;
  } else {
    const amt = document.getElementById('dep-amount').value || 10;
    const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(state.settings.site_name || 'Rush Arena')}&am=${amt}&cu=INR`;
    qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(upiUri)}`;
  }
  document.getElementById('deposit-modal').classList.add('open');
}

function closeDepositModal() {
  document.getElementById('deposit-modal').classList.remove('open');
}

function setDepositAmt(amt, btn) {
  document.getElementById('dep-amount').value = amt;
  document.querySelectorAll('.amount-chip').forEach((c) => c.classList.remove('active'));
  btn.classList.add('active');
}

function copyDepositUpi() {
  const upi = document.getElementById('dep-upi-id').textContent;
  navigator.clipboard.writeText(upi);
  alert('UPI ID copied: ' + upi);
}

document.getElementById('deposit-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('dep-msg');
  const amount = Number(document.getElementById('dep-amount').value);
  const screenshotUrl = document.getElementById('dep-screenshot-data').value;
  if (amount < 5) {
    msg.innerHTML = '<div class="alert alert-error">Minimum deposit ₹5 hai!</div>';
    return;
  }
  if (!screenshotUrl) {
    msg.innerHTML = '<div class="alert alert-error">Payment screenshot upload karein!</div>';
    return;
  }
  msg.innerHTML = '<div class="alert alert-info">Sending request to Admin...</div>';

  const res = await fetch(apiUrl('/api/wallet/deposit'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-User-Token': state.userToken
    },
    body: JSON.stringify({
      amount,
      screenshot_url: screenshotUrl,
      utr_number: document.getElementById('dep-utr').value.trim()
    })
  });
  const data = await res.json();
  if (!res.ok) {
    msg.innerHTML = `<div class="alert alert-error">${esc(data.error)}</div>`;
    return;
  }
  msg.innerHTML = `<div class="alert alert-success">✅ ${esc(data.message)}</div>`;
  document.getElementById('deposit-form').reset();
  document.getElementById('dep-screenshot-data').value = '';
  document.getElementById('dep-screenshot-preview').style.display = 'none';
  await loadCurrentUser();
});

// Profile Modal
async function openProfileModal() {
  await loadCurrentUser();
  if (!state.user) return;
  const u = state.user;
  const avatar = u.avatar_url
    ? `<img src="${esc(u.avatar_url)}" class="avatar-lg" />`
    : `<div class="avatar-lg">${esc((u.full_name || 'U')[0].toUpperCase())}</div>`;

  const depRows = state.userDeposits.length
    ? state.userDeposits
        .map((d) => `<div style="display:flex; justify-content:space-between; padding:7px 0; border-bottom:1px solid var(--border); font-size:0.84rem;">
          <span>₹${d.amount} <small style="color:var(--text-muted);">${esc(d.utr_number || '')}</small></span>
          <span class="badge badge-${d.status === 'approved' ? 'open' : d.status === 'pending' ? 'full' : 'live'}">${esc(d.status)}</span>
        </div>`)
        .join('')
    : '<p style="font-size:0.82rem; color:var(--text-muted);">No deposit requests yet.</p>';

  const wdRows = state.userWithdrawals.length
    ? state.userWithdrawals
        .map((w) => `<div style="display:flex; justify-content:space-between; padding:7px 0; border-bottom:1px solid var(--border); font-size:0.84rem;">
          <span>₹${w.amount} <small style="color:var(--text-muted);">(${esc(w.upi_id)})</small></span>
          <span class="badge badge-${w.status === 'approved' ? 'open' : w.status === 'pending' ? 'full' : 'live'}">${esc(w.status)}</span>
        </div>`)
        .join('')
    : '<p style="font-size:0.82rem; color:var(--text-muted);">No withdrawal requests yet.</p>';

  document.getElementById('profile-content').innerHTML = `
    <div style="display:flex; align-items:center; gap:16px; flex-wrap:wrap; margin-bottom:16px;">
      ${avatar}
      <div style="flex:1;">
        <h3 style="display:flex; align-items:center; gap:8px;">${esc(u.full_name)} <span class="badge-18">✓ 18+ Verified (${u.age} yrs)</span></h3>
        <div style="color:var(--text-muted); font-size:0.85rem;">@${esc(u.username)} • ${esc(u.email)}</div>
        <div style="margin-top:8px; display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <span style="font-size:1.15rem; font-weight:900; color:var(--green);">Wallet: ₹${Number(u.wallet_balance || 0).toFixed(2).replace(/\.00$/, '')}</span>
          <button class="btn btn-success btn-sm" onclick="closeProfileModal(); openDepositModal();">+ Add Money</button>
          <button class="btn btn-secondary btn-sm" onclick="closeProfileModal(); openWithdrawModal();">💸 Withdraw</button>
          <button class="btn btn-danger btn-sm" onclick="userLogout()">Logout</button>
        </div>
      </div>
    </div>

    <div class="panel-box">
      <h4 style="margin-bottom:8px;">✏️ Update Photo / Name</h4>
      <div class="two-col" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <input id="prof-edit-name" class="form-control" value="${esc(u.full_name)}" />
        <input type="file" accept="image/*" class="form-control" onchange="compressAvatar(event, 'prof-edit-avatar', 'prof-edit-prev')" />
      </div>
      <input type="hidden" id="prof-edit-avatar" value="${esc(u.avatar_url || '')}" />
      <img id="prof-edit-prev" style="display:none;" />
      <button class="btn btn-primary btn-sm" style="margin-top:8px;" onclick="saveProfile()">Save Profile</button>
    </div>

    <div class="panel-box">
      <h4 style="margin-bottom:8px;">💳 Deposit Requests History</h4>
      ${depRows}
    </div>

    <div class="panel-box">
      <h4 style="margin-bottom:8px;">💸 Withdrawal Requests History</h4>
      ${wdRows}
    </div>
  `;
  document.getElementById('profile-modal').classList.add('open');
}

function closeProfileModal() {
  document.getElementById('profile-modal').classList.remove('open');
}

async function saveProfile() {
  const full_name = document.getElementById('prof-edit-name').value.trim();
  const avatar_url = document.getElementById('prof-edit-avatar').value;
  await fetch(apiUrl('/api/auth/profile'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-User-Token': state.userToken },
    body: JSON.stringify({ full_name, avatar_url })
  });
  await openProfileModal();
}

async function userLogout() {
  await fetch(apiUrl('/api/auth/logout'), {
    method: 'POST',
    headers: { 'X-User-Token': state.userToken }
  });
  state.userToken = '';
  state.user = null;
  state.userRegistrations = [];
  localStorage.removeItem('rush_arena_user_token');
  closeProfileModal();
  updateAuthGate();
  renderNavUser();
  renderEnrolledMatches();
}

// ==================== GLOBAL CHAT, TOURNAMENT CHAT & WITHDRAWAL ====================

function renderChatMessages(containerId, messages) {
  const box = document.getElementById(containerId);
  if (!messages.length) {
    box.innerHTML = '<div style="color:var(--text-muted); font-size:0.82rem; text-align:center; margin:auto;">Abhi koi message nahi hai. Pehla message bhejein!</div>';
    return;
  }
  box.innerHTML = messages
    .map((m) => `
      <div class="chat-msg">
        ${m.sender_avatar ? `<img src="${esc(m.sender_avatar)}" class="avatar-sm" />` : `<div class="avatar-sm">${esc((m.sender_name || 'U')[0].toUpperCase())}</div>`}
        <div class="chat-bubble">
          <div class="chat-sender">${esc(m.sender_name)}</div>
          <div>${esc(m.message)}</div>
        </div>
      </div>
    `)
    .join('');
  box.scrollTop = box.scrollHeight;
}

function openGlobalChat() {
  document.getElementById('global-chat-modal').classList.add('open');
  document.getElementById('global-chat-msg').innerHTML = '';
  loadGlobalChat();
}
function closeGlobalChat() {
  document.getElementById('global-chat-modal').classList.remove('open');
}

async function loadGlobalChat() {
  const headers = state.userToken ? { 'X-User-Token': state.userToken } : {};
  const res = await fetch(apiUrl('/api/chat/global'), { headers });
  const data = await res.json();
  renderChatMessages('global-chat-box', data.messages || []);
}

document.getElementById('global-chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msgEl = document.getElementById('global-chat-msg');
  if (!state.userToken) {
    msgEl.innerHTML = '<div class="alert alert-error">Message bhejne ke liye pehle Login karein!</div>';
    return;
  }
  const input = document.getElementById('global-chat-input');
  const message = input.value.trim();
  if (!message) return;

  const res = await fetch(apiUrl('/api/chat/global'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-User-Token': state.userToken },
    body: JSON.stringify({ message })
  });
  const data = await res.json();
  if (!res.ok) {
    msgEl.innerHTML = `<div class="alert alert-error">${esc(data.error)}</div>`;
    return;
  }
  input.value = '';
  msgEl.innerHTML = '';
  await loadGlobalChat();
});

async function loadTournamentChat() {
  const t = state.currentTournament;
  const locked = document.getElementById('t-chat-locked');
  const area = document.getElementById('t-chat-area');
  if (!t) return;

  const headers = {};
  if (state.userToken) headers['X-User-Token'] = state.userToken;

  const res = await fetch(apiUrl(`/api/tournaments/${t.id}/chat`), { headers });
  const data = await res.json();
  if (!res.ok || !data.allowed) {
    locked.style.display = 'block';
    locked.textContent = data.error || 'Sirf is match me paise dekar join hue players hi chat kar sakte hain.';
    area.style.display = 'none';
    return;
  }
  locked.style.display = 'none';
  area.style.display = 'block';
  renderChatMessages('t-chat-box', data.messages || []);
}

document.getElementById('t-chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = state.currentTournament;
  const input = document.getElementById('t-chat-input');
  const message = input.value.trim();
  if (!t || !message || !state.userToken) return;

  const res = await fetch(apiUrl(`/api/tournaments/${t.id}/chat`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-User-Token': state.userToken },
    body: JSON.stringify({ message })
  });
  if (res.ok) {
    input.value = '';
    await loadTournamentChat();
  }
});

function openWithdrawModal() {
  if (!state.user) {
    openAuthModal('login');
    return;
  }
  document.getElementById('wd-msg').innerHTML = '';
  document.getElementById('wd-avail-bal').textContent = `₹${state.user.wallet_balance || 0}`;
  document.getElementById('withdraw-modal').classList.add('open');
}
function closeWithdrawModal() {
  document.getElementById('withdraw-modal').classList.remove('open');
}

document.getElementById('withdraw-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('wd-msg');
  msg.innerHTML = '<div class="alert alert-info">Sending withdrawal request...</div>';
  const res = await fetch(apiUrl('/api/wallet/withdraw'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-User-Token': state.userToken },
    body: JSON.stringify({
      amount: Number(document.getElementById('wd-amount').value),
      upi_id: document.getElementById('wd-upi').value.trim(),
      note: document.getElementById('wd-note').value.trim()
    })
  });
  const data = await res.json();
  if (!res.ok) {
    msg.innerHTML = `<div class="alert alert-error">${esc(data.error)}</div>`;
    return;
  }
  msg.innerHTML = `<div class="alert alert-success">✅ ${esc(data.message)}</div>`;
  document.getElementById('withdraw-form').reset();
  await loadCurrentUser();
  document.getElementById('wd-avail-bal').textContent = `₹${state.user?.wallet_balance || 0}`;
});

loadCurrentUser().then(() => loadBootstrap());

// ==================== LIVE MOBILE & IN-APP NOTIFICATIONS ====================

let lastUserNotifId = Number(localStorage.getItem('rush_last_user_notif') || 0);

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
    [660, 880, 1100].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = ctx.currentTime + idx * 0.12;
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  } catch (_) {}
}

function showAppNotification(title, message) {
  playRingtone(state.settings?.notification_sound_url);
  // 1. Trigger Native Android Status Bar Notification if inside Rush Arena APK
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.showNotification === 'function') {
      window.AndroidBridge.showNotification(title, message);
    }
  } catch (_) {}

  // 2. Show smooth in-app toast banner
  const box = document.getElementById('toast-container');
  if (box) {
    const el = document.createElement('div');
    el.className = 'panel-box';
    el.style.cssText = 'margin:0; border-color:var(--accent); box-shadow:0 8px 24px rgba(0,0,0,0.5); animation:modalPop 0.2s ease;';
    el.innerHTML = `<strong style="color:var(--gold); font-size:0.88rem;">${esc(title)}</strong><div style="font-size:0.8rem; margin-top:3px;">${esc(message)}</div>`;
    box.appendChild(el);
    setTimeout(() => el.remove(), 6000);
  }
}

async function pollUserNotifications() {
  if (!state.userToken || !state.user) return;
  try {
    const res = await fetch(apiUrl('/api/notifications'), {
      headers: { 'X-User-Token': state.userToken }
    });
    if (!res.ok) return;
    const data = await res.json();
    const list = (data.notifications || []).filter((n) => n.is_read === 0 && n.id > lastUserNotifId);
    if (list.length > 0) {
      for (const n of list.reverse()) {
        showAppNotification(n.title, n.message);
        if (n.id > lastUserNotifId) lastUserNotifId = n.id;
      }
      localStorage.setItem('rush_last_user_notif', String(lastUserNotifId));
      await fetch(apiUrl('/api/notifications/read'), {
        method: 'POST',
        headers: { 'X-User-Token': state.userToken }
      });
      await loadCurrentUser();
      await loadBootstrap();
    }
  } catch (_) {}
}

setInterval(pollUserNotifications, 3000);

let fcmRegistered = false;
async function registerFcmDevice() {
  if (fcmRegistered || !state.userToken || !state.user) return;
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.getFcmToken === 'function') {
      const fcmToken = window.AndroidBridge.getFcmToken();
      if (fcmToken) {
        await fetch(apiUrl('/api/fcm/register'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-Token': state.userToken },
          body: JSON.stringify({ token: fcmToken })
        });
        fcmRegistered = true;
      }
    }
  } catch (_) {}
}
setInterval(registerFcmDevice, 4000);
