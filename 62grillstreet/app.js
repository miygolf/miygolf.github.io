/* 62 Grill Street Rewards — tap-to-join membership, points and rewards.
   Members open this page by tapping an NFC tag (or scanning a QR). No app download.
   Data lives in Supabase and is reached only through the g62_* functions in supabase.sql.
   Add ?demo to the address to try it with fake data stored on this phone only. */
(function () {
  'use strict';
  var SB_URL = 'https://apbtqdqjlilaixybodiv.supabase.co';
  var SB_KEY = 'sb_publishable_DVmdMyqcQgC6aL-xbwV9yw_xL20yrUg'; // public by design; the tables are locked by RLS
  var qs = new URLSearchParams(location.search);
  var DEMO = qs.has('demo') || localStorage.getItem('g62rw.demo') === '1';
  if (qs.has('demo')) localStorage.setItem('g62rw.demo', '1');
  if (qs.has('nodemo')) { DEMO = false; localStorage.removeItem('g62rw.demo'); }
  var OWNER = qs.has('owner') || location.hash.indexOf('owner') > -1;

  var $app = document.getElementById('app'), $toast = document.getElementById('toast'), $tag = document.getElementById('modeTag');
  var S = { cfg: null, member: null, view: 'join', owner: sessionStorage.getItem('g62rw.pin') || '', ownerData: null, tab: 'pts', found: null, list: null, q: '', busy: false, offline: false };

  var MSG = {
    BAD_NAME: 'Masukkan nama anda.', BAD_PHONE: 'Nombor telefon tak sah.', BAD_PIN_FORMAT: 'PIN mesti nombor sahaja (member: 4 digit, owner: 4–8 digit).',
    PHONE_EXISTS: 'Nombor ni dah berdaftar. Tekan “Log masuk” dan guna PIN anda.', BAD_LOGIN: 'Nombor atau PIN salah.',
    LOCKED: 'Terlalu banyak cubaan salah. Cuba lagi dalam 15 minit.', BAD_PIN: 'PIN owner salah.', NOT_SETUP: 'Sistem belum disediakan.',
    NOT_FOUND: 'Member tak jumpa. Semak nombor telefon.', NOT_ENOUGH: 'Mata tak cukup.', BAD_POINTS: 'Jumlah mata tak sah.',
    NO_REWARD: 'Reward ini tak aktif.', BAD_REWARD: 'Isi nama dan mata untuk reward.', BAD_SETTINGS: 'Semak tetapan (nama, kadar mata, bonus).',
    ALREADY_SETUP: 'Sistem dah disediakan.', NOT_INSTALLED: 'Pangkalan data belum dipasang. Jalankan supabase.sql dahulu (lihat SETUP.md).', NET: 'Tiada internet. Cuba lagi.'
  };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(t) { $toast.textContent = t; $toast.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(function () { $toast.classList.remove('on'); }, 2600); }
  function normPhone(p) { var d = String(p || '').replace(/\D/g, ''); return /^0/.test(d) ? '6' + d : /^60/.test(d) ? d : /^1/.test(d) ? '60' + d : d; }
  function showPhone(p) { p = String(p || ''); return p.indexOf('60') === 0 ? '0' + p.slice(2).replace(/^(\d{2,3})(\d{3,4})(\d+)$/, '$1-$2 $3') : p; }
  function fmtDate(s) { try { return new Date(s).toLocaleDateString('ms-MY', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; } }
  function pts(n) { return Number(n).toLocaleString('en-US'); }

  /* ---------- backend ---------- */
  function rpc(fn, args) {
    if (DEMO) return Promise.resolve(demo[fn](args || {}));
    return fetch(SB_URL + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) })
      .then(function (r) {
        if (r.status === 404) return { error: 'NOT_INSTALLED' };
        return r.json().catch(function () { return { error: 'NET' }; }).then(function (j) {
          if (!r.ok) return { error: (j && j.code === 'PGRST202') ? 'NOT_INSTALLED' : 'NET', detail: j };
          return j;
        });
      }).catch(function () { return { error: 'NET' }; });
  }

  /* demo mode: same behaviour as the SQL, kept in localStorage */
  var demo = (function () {
    function load() { try { return JSON.parse(localStorage.getItem('g62rw.demodb')) || null; } catch (e) { return null; } }
    function db() {
      var d = load();
      if (!d) { d = { owner: null, name: '62 Grill Street Rewards', rate: 1, welcome: 20, members: [], nextR: 4, rewards: [{ id: 1, title: 'Free kopi', cost: 100, active: true }, { id: 2, title: 'Free hash brown', cost: 200, active: true }, { id: 3, title: 'Free breakfast set', cost: 400, active: true }] }; save(d); }
      return d;
    }
    function save(d) { localStorage.setItem('g62rw.demodb', JSON.stringify(d)); }
    function mj(m) { return { name: m.name, phone: m.phone, points: m.points, lifetime: m.lifetime, since: m.since, tx: m.tx.slice(0, 30) }; }
    function find(d, p) { var n = normPhone(p); return d.members.filter(function (m) { return m.phone === n; })[0]; }
    function own(d, pin) { return !d.owner ? 'NOT_SETUP' : d.owner === pin ? null : 'BAD_PIN'; }
    function cfg(d) { return { setup: !!d.owner, name: d.name, rate: d.rate, welcome: d.welcome, rewards: d.rewards.filter(function (r) { return r.active; }).sort(function (a, b) { return a.cost - b.cost; }) }; }
    function add(m, delta, kind, note) { m.points += delta; if (delta > 0) m.lifetime += delta; m.tx.unshift({ delta: delta, kind: kind, note: note || null, at: new Date().toISOString() }); }
    return {
      g62_config: function () { return cfg(db()); },
      g62_join: function (a) {
        var d = db(), ph = normPhone(a.p_phone), nm = String(a.p_name || '').trim();
        if (nm.length < 2) return { error: 'BAD_NAME' }; if (!/^\d{9,13}$/.test(ph)) return { error: 'BAD_PHONE' };
        if (!/^\d{4}$/.test(a.p_pin || '')) return { error: 'BAD_PIN_FORMAT' }; if (find(d, ph)) return { error: 'PHONE_EXISTS' };
        var m = { name: nm.slice(0, 60), phone: ph, pin: a.p_pin, points: 0, lifetime: 0, since: new Date().toISOString(), tx: [] };
        if (d.welcome > 0) add(m, d.welcome, 'join', 'Welcome bonus'); d.members.push(m); save(d); return { ok: true, member: mj(m) };
      },
      g62_login: function (a) { var d = db(), m = find(d, a.p_phone); if (!m || m.pin !== a.p_pin) return { error: 'BAD_LOGIN' }; return { ok: true, member: mj(m) }; },
      g62_setup: function (a) { var d = db(); if (d.owner) return { error: 'ALREADY_SETUP' }; if (!/^\d{4,8}$/.test(a.p_pin || '')) return { error: 'BAD_PIN_FORMAT' }; d.owner = a.p_pin; if ((a.p_name || '').trim()) d.name = a.p_name.trim().slice(0, 40); save(d); return { ok: true }; },
      g62_owner_login: function (a) { var d = db(), e = own(d, a.p_pin); if (e) return { error: e }; return { ok: true, config: cfg(d), members: d.members.length, rewards: d.rewards.slice().sort(function (x, y) { return x.cost - y.cost; }) }; },
      g62_find: function (a) { var d = db(), e = own(d, a.p_pin); if (e) return { error: e }; var m = find(d, a.p_phone); return m ? { ok: true, member: mj(m) } : { error: 'NOT_FOUND' }; },
      g62_add: function (a) {
        var d = db(), e = own(d, a.p_pin); if (e) return { error: e }; var m = find(d, a.p_phone); if (!m) return { error: 'NOT_FOUND' };
        var p = a.p_points != null ? a.p_points : Math.floor((a.p_amount || 0) * d.rate);
        if (!p || Math.abs(p) > 100000) return { error: 'BAD_POINTS' }; if (m.points + p < 0) return { error: 'NOT_ENOUGH' };
        add(m, p, p > 0 ? 'earn' : 'adjust', (a.p_note || '').trim() || (a.p_amount != null && a.p_points == null ? 'RM ' + a.p_amount : null)); save(d); return { ok: true, added: p, member: mj(m) };
      },
      g62_redeem: function (a) {
        var d = db(), e = own(d, a.p_pin); if (e) return { error: e }; var m = find(d, a.p_phone); if (!m) return { error: 'NOT_FOUND' };
        var r = d.rewards.filter(function (x) { return x.id === a.p_reward_id && x.active; })[0]; if (!r) return { error: 'NO_REWARD' };
        if (m.points < r.cost) return { error: 'NOT_ENOUGH' }; add(m, -r.cost, 'redeem', r.title); save(d); return { ok: true, reward: r.title, member: mj(m) };
      },
      g62_members_list: function (a) {
        var d = db(), e = own(d, a.p_pin); if (e) return { error: e }; var q = (a.p_q || '').toLowerCase(), qd = q.replace(/\D/g, '');
        var l = d.members.filter(function (m) { return !q || m.name.toLowerCase().indexOf(q) > -1 || (qd && m.phone.indexOf(qd) > -1); }).sort(function (x, y) { return y.lifetime - x.lifetime; }).slice(0, 300);
        return { ok: true, members: l.map(function (m) { return { name: m.name, phone: m.phone, points: m.points, lifetime: m.lifetime, since: m.since }; }) };
      },
      g62_reward_save: function (a) {
        var d = db(), e = own(d, a.p_pin); if (e) return { error: e }; if (!(a.p_title || '').trim() || !(a.p_cost > 0)) return { error: 'BAD_REWARD' };
        if (a.p_id == null) d.rewards.push({ id: d.nextR++, title: a.p_title.trim().slice(0, 60), cost: a.p_cost, active: a.p_active !== false });
        else d.rewards.forEach(function (r) { if (r.id === a.p_id) { r.title = a.p_title.trim().slice(0, 60); r.cost = a.p_cost; r.active = a.p_active !== false; } });
        save(d); return { ok: true, rewards: d.rewards.slice().sort(function (x, y) { return x.cost - y.cost; }) };
      },
      g62_settings_save: function (a) {
        var d = db(), e = own(d, a.p_pin); if (e) return { error: e };
        if (!(a.p_rate > 0) || !(a.p_welcome >= 0) || !(a.p_name || '').trim()) return { error: 'BAD_SETTINGS' };
        if (a.p_new_pin != null && !/^\d{4,8}$/.test(a.p_new_pin)) return { error: 'BAD_PIN_FORMAT' };
        d.name = a.p_name.trim().slice(0, 40); d.rate = a.p_rate; d.welcome = a.p_welcome; if (a.p_new_pin != null) d.owner = a.p_new_pin; save(d); return { ok: true, config: cfg(d) };
      }
    };
  })();

  /* ---------- helpers ---------- */
  function setView(h) { $app.innerHTML = h; window.scrollTo(0, 0); }
  function field(id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; }
  function setErr(code) { var e = document.getElementById('err'); if (e) e.textContent = code ? (MSG[code] || 'Ada masalah. Cuba lagi.') : ''; }
  function busy(btn, on) { if (btn) btn.disabled = !!on; }
  function nfcIcon() { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 8.5a5 5 0 0 1 0 7"/><path d="M10 6a8.5 8.5 0 0 1 0 12"/><path d="M14 3.5a12 12 0 0 1 0 17"/></svg>'; }

  /* ---------- boot ---------- */
  function boot() {
    $tag.hidden = !DEMO && !OWNER; $tag.textContent = DEMO ? 'Demo' : 'Owner';
    rpc('g62_config').then(function (c) {
      if (c.error) { S.offline = c.error; return setView(notReady(c.error)); }
      S.cfg = c;
      document.title = (c.name || '62 Grill Street Rewards') + ' — tap, jadi member';
      if (OWNER) return ownerBoot();
      var saved = null; try { saved = JSON.parse(localStorage.getItem('g62rw.m')); } catch (e) { }
      if (saved && saved.phone) {
        rpc('g62_login', { p_phone: saved.phone, p_pin: saved.pin }).then(function (r) {
          if (r.ok) { S.member = r.member; renderCard(); } else if (r.error === 'NET') { toast(MSG.NET); renderJoin(); } else { localStorage.removeItem('g62rw.m'); renderJoin(); }
        });
      } else renderJoin();
    });
  }
  function notReady(code) {
    return '<div class="card"><h2>Belum siap</h2><p>' + esc(MSG[code] || MSG.NET) + '</p>' +
      (code === 'NOT_INSTALLED' ? '<p class="small muted">Pemilik: buka Supabase → SQL Editor → tampal fail <code>62grillstreet/supabase.sql</code> → Run.</p>' : '') +
      '<a class="btn gold" href="?demo">Cuba mod demo</a><button class="btn ghost" data-act="retry">Cuba lagi</button></div>';
  }

  /* ---------- member: join / login / card ---------- */
  function renderJoin() {
    S.view = 'join'; var c = S.cfg, w = c.welcome;
    setView('<section class="hero"><div class="pulse">' + nfcIcon() + '</div><h1>Tap je.<br><em>Terus jadi member.</em></h1>' +
      '<p>Tak perlu download app, tak perlu kad. Kumpul mata setiap kali makan, tebus menu percuma.' + (w > 0 ? ' Daftar sekarang dapat <b>' + pts(w) + ' mata</b> percuma.' : '') + '</p></section>' +
      '<form class="card" id="joinForm" autocomplete="on"><h2>Daftar member</h2>' +
      '<label for="jn">Nama</label><input id="jn" autocomplete="name" maxlength="60" placeholder="Nama anda" required>' +
      '<label for="jp">No. telefon</label><input id="jp" type="tel" inputmode="tel" autocomplete="tel" placeholder="012-345 6789" required>' +
      '<label for="jk">PIN 4 digit <span class="muted small">(untuk log masuk di telefon lain)</span></label><input id="jk" type="password" inputmode="numeric" pattern="\\d{4}" maxlength="4" autocomplete="new-password" placeholder="••••" required>' +
      '<div class="err" id="err" role="alert"></div><button class="btn gold" type="submit">Jadi member' + (w > 0 ? ' (+' + pts(w) + ' mata)' : '') + '</button>' +
      '<p class="center" style="margin:10px 0 0"><button type="button" class="link" data-act="gologin">Dah ada akaun? Log masuk</button></p></form>' + rewardsCard(c.rewards, null));
  }
  function renderLogin() {
    S.view = 'login';
    setView('<form class="card" id="loginForm"><h2>Log masuk</h2><p class="muted small">Guna nombor telefon dan PIN yang anda pilih masa daftar.</p>' +
      '<label for="lp">No. telefon</label><input id="lp" type="tel" inputmode="tel" autocomplete="tel" placeholder="012-345 6789" required>' +
      '<label for="lk">PIN</label><input id="lk" type="password" inputmode="numeric" maxlength="4" autocomplete="current-password" placeholder="••••" required>' +
      '<div class="err" id="err" role="alert"></div><button class="btn" type="submit">Log masuk</button>' +
      '<p class="center" style="margin:10px 0 0"><button type="button" class="link" data-act="gojoin">Belum jadi member? Daftar</button></p></form>');
  }
  function rewardsCard(list, points) {
    if (!list || !list.length) return '';
    return '<div class="card"><h2>Reward</h2>' + list.map(function (r) {
      var ok = points != null && points >= r.cost;
      return '<div class="rw"><div><b>' + esc(r.title) + '</b>' + (points != null && !ok ? '<div class="small muted">Lagi ' + pts(r.cost - points) + ' mata</div>' : '') + '</div><span class="chip' + (ok ? ' gold' : points == null ? '' : ' no') + '">' + (ok ? 'Boleh tebus · ' : '') + pts(r.cost) + ' mata</span></div>';
    }).join('') + '</div>';
  }
  function renderCard() {
    S.view = 'card'; var m = S.member, c = S.cfg, next = (c.rewards || []).filter(function (r) { return r.cost > m.points; })[0];
    var ready = (c.rewards || []).filter(function (r) { return r.cost <= m.points; });
    var prog = next ? '<div class="card"><b>Reward seterusnya:</b> ' + esc(next.title) + '<div class="bar"><i style="width:' + Math.min(100, Math.round(m.points / next.cost * 100)) + '%"></i></div><div class="small muted">' + pts(m.points) + ' / ' + pts(next.cost) + ' mata · lagi ' + pts(next.cost - m.points) + '</div></div>' : '';
    var hint = ready.length ? '<div class="card" style="background:#fff7e0;border-color:#ecd28a"><b>🎉 Anda boleh tebus ' + esc(ready[ready.length - 1].title) + '!</b><div class="small">Tunjuk skrin ini kepada coach untuk tebus.</div></div>' : '';
    setView('<section class="pass"><div class="biz">' + esc(c.name) + ' · Member</div><div class="pts">' + pts(m.points) + '<small>mata</small></div>' +
      '<div class="who"><span><b>' + esc(m.name) + '</b></span><span>' + esc(showPhone(m.phone)) + '</span></div></section>' + hint + prog + rewardsCard(c.rewards, m.points) +
      '<div class="card"><h2>Sejarah mata</h2>' + (m.tx.length ? m.tx.map(function (t) {
        return '<div class="tx"><span>' + esc(t.note || (t.kind === 'join' ? 'Bonus daftar' : t.kind === 'earn' ? 'Mata diperoleh' : t.kind === 'redeem' ? 'Tebus' : 'Pelarasan')) + '<div class="small muted">' + esc(fmtDate(t.at)) + '</div></span><span class="' + (t.delta > 0 ? 'up' : 'down') + '">' + (t.delta > 0 ? '+' : '') + pts(t.delta) + '</span></div>';
      }).join('') : '<p class="muted">Belum ada rekod.</p>') + '</div>' +
      '<p class="center small muted">Member sejak ' + esc(fmtDate(m.since)) + '</p><p class="center"><button class="link" data-act="refresh">Muat semula mata</button> · <button class="link" data-act="logout">Bukan saya</button></p>');
  }
  function refreshMember(silent) {
    var saved = null; try { saved = JSON.parse(localStorage.getItem('g62rw.m')); } catch (e) { }
    if (!saved) return;
    rpc('g62_login', { p_phone: saved.phone, p_pin: saved.pin }).then(function (r) { if (r.ok) { S.member = r.member; if (S.view === 'card') renderCard(); if (!silent) toast('Dikemas kini'); } else if (!silent) toast(MSG[r.error] || MSG.NET); });
  }

  /* ---------- owner / staff ---------- */
  function ownerBoot() {
    if (!S.cfg.setup) return renderOwnerSetup();
    if (S.owner) return rpc('g62_owner_login', { p_pin: S.owner }).then(function (r) { if (r.ok) { S.ownerData = r; renderOwner(); } else { S.owner = ''; sessionStorage.removeItem('g62rw.pin'); renderOwnerLogin(r.error); } });
    renderOwnerLogin();
  }
  function renderOwnerSetup() {
    setView('<form class="card" id="setupForm"><h2>Sediakan sistem</h2><p class="muted">Langkah pertama: pilih PIN owner (4–8 digit). PIN ini untuk anda dan staf menambah mata. <b>Jangan kongsi dengan member.</b></p>' +
      '<label for="sn">Nama bisnes</label><input id="sn" value="' + esc(S.cfg.name || '62 Grill Street Rewards') + '" maxlength="40">' +
      '<label for="sp">PIN owner</label><input id="sp" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" placeholder="••••" required>' +
      '<div class="err" id="err" role="alert"></div><button class="btn gold" type="submit">Simpan &amp; mula</button></form>');
  }
  function renderOwnerLogin(code) {
    setView('<form class="card" id="ownerForm"><h2>Owner / staf</h2><p class="muted">Masukkan PIN owner untuk tambah mata dan tebus reward.</p>' +
      '<label for="op">PIN owner</label><input id="op" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password" placeholder="••••" required>' +
      '<div class="err" id="err" role="alert">' + (code ? esc(MSG[code] || '') : '') + '</div><button class="btn" type="submit">Masuk</button></form>');
  }
  function renderOwner() {
    var tabs = [['pts', 'Mata'], ['mem', 'Member'], ['rw', 'Reward'], ['set', 'Tetapan']];
    var h = '<div class="tabs">' + tabs.map(function (t) { return '<button data-tab="' + t[0] + '" class="' + (S.tab === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div>';
    if (S.tab === 'pts') h += ownerPts(); else if (S.tab === 'mem') h += ownerMem(); else if (S.tab === 'rw') h += ownerRw(); else h += ownerSet();
    setView(h); if (S.tab === 'mem' && !S.list) loadList();
  }
  function ownerPts() {
    var h = '<form class="card" id="findForm"><h2>Cari member</h2><label for="fp">No. telefon member</label><div class="row"><input id="fp" type="tel" inputmode="tel" placeholder="012-345 6789" value="' + esc(S.found ? showPhone(S.found.phone) : '') + '"><button class="btn sm gold" style="flex:0 0 auto">Cari</button></div><div class="err" id="err" role="alert"></div></form>';
    var m = S.found; if (!m) return h + '<p class="muted center small">Tanya nombor telefon member, atau pilih dari tab Member.</p>';
    var rate = S.cfg.rate || 1;
    h += '<section class="pass" style="margin-top:14px"><div class="biz">' + esc(m.name) + '</div><div class="pts">' + pts(m.points) + '<small>mata</small></div><div class="who"><span>' + esc(showPhone(m.phone)) + '</span><span>Jumlah sepanjang masa ' + pts(m.lifetime) + '</span></div></section>';
    h += '<form class="card" id="addForm"><h2>Tambah mata</h2><label for="am">Jumlah belanja (RM)</label><input id="am" type="number" inputmode="decimal" min="0" step="0.01" placeholder="cth. 250"><div class="small muted" id="amPrev">Kadar: ' + rate + ' mata setiap RM1</div>' +
      '<button class="btn gold" type="submit">Tambah mata</button>' +
      '<div class="small muted" style="margin-top:12px">Atau tambah terus:</div><div class="quick">' + [10, 25, 50, 100].map(function (n) { return '<button type="button" data-quick="' + n + '">+' + n + '</button>'; }).join('') + '<button type="button" data-quick="-10">−10</button></div>' +
      '<label for="an">Nota (pilihan)</label><input id="an" maxlength="60" placeholder="cth. Set breakfast"></form>';
    var rw = (S.ownerData.rewards || []).filter(function (r) { return r.active; });
    h += '<div class="card"><h2>Tebus reward</h2>' + (rw.length ? rw.map(function (r) {
      var ok = m.points >= r.cost; return '<div class="rw"><div><b>' + esc(r.title) + '</b><div class="small muted">' + pts(r.cost) + ' mata</div></div><button class="btn sm ' + (ok ? 'gold' : 'ghost') + '" data-redeem="' + r.id + '" ' + (ok ? '' : 'disabled') + '>Tebus</button></div>';
    }).join('') : '<p class="muted">Belum ada reward.</p>') + '</div>';
    h += '<div class="card"><h3>Sejarah</h3>' + m.tx.slice(0, 8).map(function (t) { return '<div class="tx"><span>' + esc(t.note || t.kind) + '<div class="small muted">' + esc(fmtDate(t.at)) + '</div></span><span class="' + (t.delta > 0 ? 'up' : 'down') + '">' + (t.delta > 0 ? '+' : '') + pts(t.delta) + '</span></div>'; }).join('') + '</div>';
    return h;
  }
  function ownerMem() {
    var h = '<div class="card"><label for="mq" style="margin-top:0">Cari nama / nombor</label><input id="mq" value="' + esc(S.q) + '" placeholder="Cari…"></div><div class="card" id="mlist">';
    if (!S.list) return h + '<p class="muted">Memuatkan…</p></div>';
    h += S.list.length ? S.list.map(function (m) { return '<button class="mrow" data-open="' + esc(m.phone) + '"><span><b>' + esc(m.name) + '</b><div class="small muted">' + esc(showPhone(m.phone)) + '</div></span><span class="chip gold">' + pts(m.points) + ' mata</span></button>'; }).join('') : '<p class="muted">Tiada member lagi.</p>';
    return h + '</div>';
  }
  function ownerRw() {
    var rw = S.ownerData.rewards || [];
    return '<div class="card"><h2>Reward</h2><p class="small muted">Ubah nama dan mata. Matikan reward dengan buang tanda ✓.</p>' + rw.map(function (r) {
      return '<form class="rwform" data-id="' + r.id + '"><div class="row" style="align-items:end"><div style="flex:2"><label>Nama</label><input name="t" value="' + esc(r.title) + '" maxlength="60"></div><div><label>Mata</label><input name="c" type="number" inputmode="numeric" min="1" value="' + r.cost + '"></div></div>' +
        '<div class="row" style="align-items:center;margin-top:8px"><label style="margin:0;display:flex;gap:8px;align-items:center"><input name="a" type="checkbox" style="width:auto" ' + (r.active ? 'checked' : '') + '> Aktif</label><button class="btn sm ghost" style="text-align:center">Simpan</button></div></form><hr style="border:0;border-top:1px solid var(--line);margin:14px 0">';
    }).join('') + '<h3>Tambah reward baru</h3><form class="rwform" data-id=""><div class="row" style="align-items:end"><div style="flex:2"><label>Nama</label><input name="t" maxlength="60" placeholder="cth. Diskaun RM10"></div><div><label>Mata</label><input name="c" type="number" inputmode="numeric" min="1" placeholder="500"></div></div><input type="hidden" name="a" value="1"><button class="btn gold">Tambah</button></form><div class="err" id="err" role="alert"></div></div>';
  }
  function ownerSet() {
    var c = S.cfg, url = location.origin + location.pathname;
    return '<form class="card" id="setForm"><h2>Tetapan</h2><label for="tn">Nama bisnes</label><input id="tn" value="' + esc(c.name) + '" maxlength="40">' +
      '<div class="row"><div><label for="tr">Mata setiap RM1</label><input id="tr" type="number" step="0.1" min="0.1" value="' + c.rate + '"></div><div><label for="tw">Bonus daftar</label><input id="tw" type="number" min="0" value="' + c.welcome + '"></div></div>' +
      '<label for="tp">PIN owner baru <span class="muted small">(kosongkan jika tak tukar)</span></label><input id="tp" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password">' +
      '<div class="err" id="err" role="alert"></div><button class="btn" type="submit">Simpan tetapan</button></form>' +
      '<div class="card"><h2>Tag NFC &amp; pautan</h2><p class="small muted">Tulis pautan ini ke sticker/tag NFC (jenis NTAG213/215). Member tap telefon → halaman daftar terbuka.</p><p><code id="joinUrl">' + esc(url) + '</code></p>' +
      '<button class="btn gold" data-act="copyurl">Salin pautan</button>' + ('NDEFReader' in window ? '<button class="btn ghost" data-act="writenfc">Tulis pautan ke tag NFC (tap tag pada telefon)</button>' : '<p class="small muted">Telefon ini tak boleh tulis NFC dari browser. Guna app “NFC Tools” (lihat SETUP.md).</p>') + '</div>' +
      '<p class="center"><button class="link" data-act="ownerout">Log keluar owner</button></p>';
  }
  function loadList() { rpc('g62_members_list', { p_pin: S.owner, p_q: S.q }).then(function (r) { if (r.ok) { S.list = r.members; if (S.view !== 'x' && S.tab === 'mem') { var el = document.getElementById('mlist'); if (el) renderOwnerListOnly(); } } else toast(MSG[r.error] || MSG.NET); }); }
  function renderOwnerListOnly() {
    var el = document.getElementById('mlist'); if (!el) return;
    el.innerHTML = S.list.length ? S.list.map(function (m) { return '<button class="mrow" data-open="' + esc(m.phone) + '"><span><b>' + esc(m.name) + '</b><div class="small muted">' + esc(showPhone(m.phone)) + '</div></span><span class="chip gold">' + pts(m.points) + ' mata</span></button>'; }).join('') : '<p class="muted">Tiada member.</p>';
  }
  function ownerFind(phone) {
    return rpc('g62_find', { p_pin: S.owner, p_phone: phone }).then(function (r) { if (r.ok) { S.found = r.member; S.tab = 'pts'; renderOwner(); } else { setErr(r.error); if (r.error === 'BAD_PIN' || r.error === 'LOCKED') ownerLogout(); } return r; });
  }
  function ownerAdd(args) {
    args.p_pin = S.owner; args.p_phone = S.found.phone;
    rpc('g62_add', args).then(function (r) { if (r.ok) { S.found = r.member; toast((r.added > 0 ? '+' : '') + r.added + ' mata'); renderOwner(); } else { toast(MSG[r.error] || MSG.NET); } });
  }
  function ownerLogout() { S.owner = ''; S.ownerData = null; sessionStorage.removeItem('g62rw.pin'); renderOwnerLogin(); }

  /* ---------- events ---------- */
  document.addEventListener('submit', function (e) {
    var f = e.target, id = f.id; e.preventDefault(); var btn = f.querySelector('button[type=submit],button:not([type])');
    if (id === 'joinForm') {
      var n = field('jn'), p = field('jp'), k = field('jk');
      if (n.length < 2) return setErr('BAD_NAME'); if (normPhone(p).length < 9) return setErr('BAD_PHONE'); if (!/^\d{4}$/.test(k)) return setErr('BAD_PIN_FORMAT');
      busy(btn, 1); rpc('g62_join', { p_name: n, p_phone: p, p_pin: k }).then(function (r) { busy(btn, 0); if (r.ok) { localStorage.setItem('g62rw.m', JSON.stringify({ phone: normPhone(p), pin: k })); S.member = r.member; renderCard(); toast('Selamat datang, ' + r.member.name.split(' ')[0] + '!'); } else setErr(r.error); });
    } else if (id === 'loginForm') {
      var p2 = field('lp'), k2 = field('lk'); busy(btn, 1);
      rpc('g62_login', { p_phone: p2, p_pin: k2 }).then(function (r) { busy(btn, 0); if (r.ok) { localStorage.setItem('g62rw.m', JSON.stringify({ phone: normPhone(p2), pin: k2 })); S.member = r.member; renderCard(); } else setErr(r.error); });
    } else if (id === 'setupForm') {
      busy(btn, 1); rpc('g62_setup', { p_pin: field('sp'), p_name: field('sn') }).then(function (r) { busy(btn, 0); if (r.ok) { S.owner = field('sp'); sessionStorage.setItem('g62rw.pin', S.owner); rpc('g62_config').then(function (c) { S.cfg = c; ownerBoot(); }); } else setErr(r.error); });
    } else if (id === 'ownerForm') {
      var pin = field('op'); busy(btn, 1); rpc('g62_owner_login', { p_pin: pin }).then(function (r) { busy(btn, 0); if (r.ok) { S.owner = pin; sessionStorage.setItem('g62rw.pin', pin); S.ownerData = r; S.cfg = r.config; renderOwner(); } else setErr(r.error); });
    } else if (id === 'findForm') { var ph = field('fp'); if (normPhone(ph).length < 9) return setErr('BAD_PHONE'); ownerFind(ph);
    } else if (id === 'addForm') { var amt = parseFloat(field('am')); if (!(amt > 0)) return setErr('BAD_POINTS') || toast(MSG.BAD_POINTS); ownerAdd({ p_amount: amt, p_note: field('an') || null });
    } else if (id === 'setForm') {
      var np = field('tp'); rpc('g62_settings_save', { p_pin: S.owner, p_name: field('tn'), p_rate: parseFloat(field('tr')), p_welcome: parseInt(field('tw'), 10), p_new_pin: np || null }).then(function (r) {
        if (r.ok) { S.cfg = r.config; if (np) { S.owner = np; sessionStorage.setItem('g62rw.pin', np); } toast('Disimpan'); renderOwner(); } else setErr(r.error);
      });
    } else if (f.classList.contains('rwform')) {
      var id2 = f.getAttribute('data-id'), t = f.elements.t.value, c = parseInt(f.elements.c.value, 10), a = f.elements.a.type === 'checkbox' ? f.elements.a.checked : true;
      rpc('g62_reward_save', { p_pin: S.owner, p_id: id2 ? parseInt(id2, 10) : null, p_title: t, p_cost: c, p_active: a }).then(function (r) {
        if (r.ok) { S.ownerData.rewards = r.rewards; S.cfg.rewards = r.rewards.filter(function (x) { return x.active; }); toast('Disimpan'); renderOwner(); } else setErr(r.error);
      });
    }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'am') { var v = parseFloat(e.target.value), r = S.cfg.rate || 1, p = document.getElementById('amPrev'); p.textContent = v > 0 ? '= ' + pts(Math.floor(v * r)) + ' mata' : 'Kadar: ' + r + ' mata setiap RM1'; }
    if (e.target.id === 'mq') { S.q = e.target.value; clearTimeout(ownerMem.t); ownerMem.t = setTimeout(function () { rpc('g62_members_list', { p_pin: S.owner, p_q: S.q }).then(function (r) { if (r.ok) { S.list = r.members; renderOwnerListOnly(); } }); }, 250); }
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act],[data-tab],[data-quick],[data-redeem],[data-open]'); if (!b) return;
    var act = b.getAttribute('data-act');
    if (b.hasAttribute('data-tab')) { S.tab = b.getAttribute('data-tab'); if (S.tab === 'mem') S.list = null; return renderOwner(); }
    if (b.hasAttribute('data-quick')) return ownerAdd({ p_points: parseInt(b.getAttribute('data-quick'), 10), p_note: field('an') || null });
    if (b.hasAttribute('data-redeem')) { var rid = parseInt(b.getAttribute('data-redeem'), 10), rw = S.ownerData.rewards.filter(function (r) { return r.id === rid; })[0]; if (!confirm('Tebus “' + rw.title + '” untuk ' + S.found.name + ' (' + rw.cost + ' mata)?')) return;
      return rpc('g62_redeem', { p_pin: S.owner, p_phone: S.found.phone, p_reward_id: rid }).then(function (r) { if (r.ok) { S.found = r.member; toast('Ditebus: ' + r.reward); renderOwner(); } else toast(MSG[r.error] || MSG.NET); }); }
    if (b.hasAttribute('data-open')) return ownerFind(b.getAttribute('data-open'));
    if (act === 'gologin') renderLogin(); else if (act === 'gojoin') renderJoin(); else if (act === 'retry') location.reload();
    else if (act === 'refresh') refreshMember(false);
    else if (act === 'logout') { if (confirm('Log keluar dari telefon ini?')) { localStorage.removeItem('g62rw.m'); S.member = null; renderJoin(); } }
    else if (act === 'ownerout') ownerLogout();
    else if (act === 'copyurl') { var u = document.getElementById('joinUrl').textContent; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { toast('Pautan disalin'); }, function () { toast('Salin manual: tekan lama pada pautan'); }); }
    else if (act === 'writenfc') {
      var url = document.getElementById('joinUrl').textContent; toast('Dekatkan tag NFC ke telefon…');
      new NDEFReader().write({ records: [{ recordType: 'url', data: url }] }).then(function () { toast('Siap! Tag NFC sudah ditulis.'); }, function (er) { toast('Gagal tulis tag: ' + (er && er.message ? er.message : 'cuba lagi')); });
    }
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && S.view === 'card') refreshMember(true); });

  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) navigator.serviceWorker.register('sw.js').catch(function () { });
  window.addEventListener('hashchange', function () { if (location.hash.indexOf('owner') > -1 && !OWNER) location.reload(); });
  boot();
})();
