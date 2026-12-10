/* MIY Golf Practice — practice scoring & stats PWA
   Data lives on the phone (localStorage). With cloud sync on, it syncs to the
   coach's Google Sheet (see backend/Code.gs) so parents get live updates. */
'use strict';

const VERSION = '1.0.0';
const LS_KEY = 'miyPractice.v1';
const LOCATIONS = ['XPark Kota Damansara', 'KWASA Driving Range', 'XPark PJ South', 'Puncak Alam Driving Range', 'Semarak Range, Cyberjaya', 'Golf course', 'Home'];
const CATS = [
  { id: 'putting', name: 'Putting' },
  { id: 'short', name: 'Short game' },
  { id: 'full', name: 'Full swing' }
];
const DEFAULT_DRILLS = [
  { id: 'd-putt-1m', name: 'Short putts 1 m', cat: 'putting', attempts: 10, how: '10 balls from 1 m (3 ft). Count putts holed.' },
  { id: 'd-putt-2m', name: 'Putts 2 m', cat: 'putting', attempts: 10, how: '10 balls from 2 m (6 ft). Count putts holed.' },
  { id: 'd-lag-10m', name: 'Lag putts 10 m', cat: 'putting', attempts: 10, how: '10 balls from 10 m. Count balls that stop within 1 m of the hole.' },
  { id: 'd-chip', name: 'Chip shots', cat: 'short', attempts: 10, how: '10 chips from just off the green. Count balls that finish within 2 m.' },
  { id: 'd-pitch-30', name: 'Pitch 30 m', cat: 'short', attempts: 10, how: '10 pitches to a 30 m target. Count balls within 5 m.' },
  { id: 'd-bunker', name: 'Bunker shots', cat: 'short', attempts: 10, how: '10 balls from a greenside bunker. Count balls out and within 5 m.' },
  { id: 'd-wedge', name: 'Wedge 50–80 m', cat: 'full', attempts: 10, how: '10 wedge shots to a 50–80 m target. Count balls within 8 m.' },
  { id: 'd-iron', name: 'Iron target', cat: 'full', attempts: 10, how: '10 mid-iron shots at a target. Count balls inside a 15 m wide zone.' },
  { id: 'd-driver', name: 'Driver fairway', cat: 'full', attempts: 10, how: '10 drives. Count balls that land inside a 30 m wide "fairway".' }
];
const GRADES = [
  { min: 90, label: 'Elite' },
  { min: 75, label: 'Advanced' },
  { min: 60, label: 'Solid' },
  { min: 40, label: 'Developing' },
  { min: 0, label: 'Building' }
];

/* ---------------- storage ---------------- */
function blank() {
  return { mode: null, coachName: 'Coach Iqbal', coach: { api: '', key: '', cursor: 0, lastSync: 0, error: '' },
    links: [], records: {}, dirty: {}, seen: {}, hideIosHint: false, units: 'm', bench: 'hcp' };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY));
    if (s && s.records) { const b = blank(); return Object.assign(b, s, { coach: Object.assign(b.coach, s.coach || {}) }); }
  } catch (e) { /* ignore */ }
  return blank();
}
let S = load();
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(S)); }
  catch (e) { toast('Phone storage is full. Export a backup in Settings.'); }
}

/* ---------------- helpers ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function randomKey() {
  const a = new Uint8Array(16); crypto.getRandomValues(a);
  return btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const enc = obj => btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function dec(str) {
  try {
    let s = str.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
    return JSON.parse(decodeURIComponent(escape(atob(s))));
  } catch (e) { return null; }
}
function today() { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(iso, short) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return short ? `${d} ${MONTHS[m - 1]}` : `${d} ${MONTHS[m - 1]} ${y}`;
}
function ago(ts) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
const num = v => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
const mean = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
const round = v => v == null ? null : Math.round(v);
const grade = score => (GRADES.find(g => score >= g.min) || GRADES[GRADES.length - 1]).label;
const catName = id => (CATS.find(c => c.id === id) || { name: 'Other' }).name;
const signed = v => v > 0 ? '+' + v : v === 0 ? 'E' : String(v);
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const appBase = () => new URL('./', location.href.split('#')[0].split('?')[0]).href;
function waNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('0')) d = '6' + d;
  return d;
}

/* ---------------- records ---------------- */
function put(rec) {
  const now = Date.now();
  if (!rec.createdAt) rec.createdAt = now;
  rec.updatedAt = Math.max(now, (rec.updatedAt || 0) + 1);
  S.records[rec.id] = rec;
  S.dirty[rec.id] = 1;
  save();
  queueSync();
  return rec;
}
const all = type => Object.values(S.records).filter(r => r.type === type && !r.deleted);
function students() {
  let list = all('student');
  if (S.mode === 'family') { const ids = S.links.map(l => l.studentId); list = list.filter(s => ids.includes(s.id)); }
  return list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
}
const byDateDesc = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0);
const sessionsOf = sid => all('session').filter(r => r.studentId === sid).sort(byDateDesc);
const roundsOf = sid => all('round').filter(r => r.studentId === sid).sort(byDateDesc);
const drills = () => DEFAULT_DRILLS.concat(all('drill').sort((a, b) => a.createdAt - b.createdAt));
const drillById = id => drills().find(d => d.id === id);
const myRole = () => S.mode === 'family' ? 'family' : 'coach';

/* ---------------- scoring ---------------- */
const pct = (made, att) => att > 0 ? Math.min(made, att) / att * 100 : null;
function sessionScore(s) {
  const v = (s.results || []).map(r => pct(r.made, r.attempts)).filter(x => x != null);
  return v.length ? Math.round(mean(v)) : null;
}
function catScore(s, cat) {
  const v = (s.results || []).filter(r => r.cat === cat).map(r => pct(r.made, r.attempts)).filter(x => x != null);
  return v.length ? mean(v) : null;
}
function practiceStats(sid) {
  const ss = sessionsOf(sid);
  const scored = ss.map(s => ({ s, score: sessionScore(s) })).filter(x => x.score != null);
  const last5 = scored.slice(0, 5).map(x => x.score), prev5 = scored.slice(5, 10).map(x => x.score);
  const month = today().slice(0, 7);
  const cats = CATS.map(c => {
    const v = ss.map(s => catScore(s, c.id)).filter(x => x != null).slice(0, 5);
    return { id: c.id, name: c.name, value: round(mean(v)), n: v.length };
  });
  const perDrill = {};
  ss.forEach(s => (s.results || []).forEach(r => {
    if (!(r.attempts > 0)) return;
    (perDrill[r.drillId] = perDrill[r.drillId] || { name: r.name, cat: r.cat, list: [] }).list.push(r);
  }));
  const drillRows = Object.keys(perDrill).map(id => {
    const d = perDrill[id], ps = d.list.map(r => pct(r.made, r.attempts));
    return { id, name: d.name, cat: d.cat, last: d.list[0], avg: round(mean(ps.slice(0, 5))), best: round(Math.max.apply(null, ps)), n: ps.length };
  }).sort((a, b) => CATS.findIndex(c => c.id === a.cat) - CATS.findIndex(c => c.id === b.cat) || a.name.localeCompare(b.name));
  return {
    sessions: ss, scored,
    latest: scored[0] || null,
    avg5: round(mean(last5)), prevAvg5: round(mean(prev5)),
    best: scored.length ? Math.max.apply(null, scored.map(x => x.score)) : null,
    thisMonth: ss.filter(s => (s.date || '').startsWith(month)).length,
    cats, drillRows
  };
}
const has = v => v !== '' && v != null;
function roundCalc(r) {
  const card = r.mode === 'card' ? cardSummary(r) : null;
  const t = card || r;
  const holes = card ? card.holes : (num(r.holes) || 18);
  const toPar = num(t.score) && num(t.par) ? num(t.score) - num(t.par) : null;
  const sg18 = card && card.sg && card.holes ? Object.fromEntries(Object.entries(card.sg).map(([k, v]) => [k, v * 18 / card.holes])) : null;
  return {
    holes, toPar, card, sg18, score: num(t.score) || null,
    fir: has(t.fir) && num(t.firOf) > 0 ? num(t.fir) / num(t.firOf) * 100 : null,
    gir: has(t.gir) && num(t.girOf) > 0 ? num(t.gir) / num(t.girOf) * 100 : null,
    putts18: num(t.putts) > 0 && holes > 0 ? num(t.putts) * 18 / holes : null,
    ud: has(t.ud) && num(t.udOf) > 0 ? num(t.ud) / num(t.udOf) * 100 : null
  };
}
function roundStats(sid) {
  const rs = roundsOf(sid), c = rs.map(roundCalc);
  const pick = k => c.map(x => x[k]).filter(x => x != null);
  const per18 = c.filter(x => x.toPar != null && x.holes).map(x => x.toPar * 18 / x.holes);
  let best = null;
  rs.forEach((r, i) => { if (c[i].toPar != null && c[i].holes && (!best || c[i].toPar * 18 / c[i].holes < best.v)) best = { r, v: c[i].toPar * 18 / c[i].holes }; });
  // shot-by-shot numbers from hole-by-hole rounds
  const cards = c.map(x => x.card).filter(x => x && x.holes);
  let card = null;
  if (cards.length) {
    const H = cards.reduce((t, x) => t + x.holes, 0);
    const add = k => cards.reduce((t, x) => t + x[k], 0);
    const flat = k => [].concat(...cards.map(x => x[k]));
    const sg = {};
    ['ott', 'app', 'arg', 'putt', 'total'].forEach(k => { sg[k] = cards.reduce((t, x) => t + x.sg[k], 0) * 18 / H; });
    const dist = { eagle: 0, birdie: 0, par: 0, bogey: 0, dbl: 0 };
    cards.forEach(x => { for (const k in dist) dist[k] += x.dist[k]; });
    const byPar = {};
    [3, 4, 5].forEach(p => { byPar[p] = mean([].concat(...cards.map(x => x.byPar[p] || []))); });
    card = {
      rounds: cards.length, holes: H, sg, dist, byPar,
      threePutts18: add('threePutts') * 18 / H, penalties18: add('penalties') * 18 / H,
      puttsGir: mean(flat('puttsGir')), drive: mean(flat('drives')), prox: mean(flat('prox')),
      sand: add('sandOf') ? add('sand') / add('sandOf') * 100 : null
    };
  }
  return { rounds: rs, n: rs.length, toPar18: per18.length ? Math.round(mean(per18) * 10) / 10 : null,
    fir: round(mean(pick('fir'))), gir: round(mean(pick('gir'))), putts18: pick('putts18').length ? Math.round(mean(pick('putts18')) * 10) / 10 : null,
    ud: round(mean(pick('ud'))), best: best && best.r, card };
}
function isNew(rec) {
  return rec.by && rec.by !== myRole() && (rec.createdAt || 0) > (S.seen[rec.studentId] || 0);
}
const hasNew = sid => sessionsOf(sid).concat(roundsOf(sid)).some(isNew);

/* ---------------- on the course: hole by hole & strokes gained ---------------- */
const LIES = [{ id: 'T', name: 'Tee' }, { id: 'F', name: 'Fairway' }, { id: 'R', name: 'Rough' }, { id: 'S', name: 'Sand' }, { id: 'X', name: 'Trees / trouble' }, { id: 'G', name: 'Green' }];
const lieName = id => (LIES.find(l => l.id === id) || { name: id }).name;
const SG_CATS = [{ id: 'ott', name: 'Off the tee', skill: 'full' }, { id: 'app', name: 'Approach', skill: 'full' }, { id: 'arg', name: 'Around green', skill: 'short' }, { id: 'putt', name: 'Putting', skill: 'putting' }];
const sgCatName = id => (SG_CATS.find(c => c.id === id) || { name: id }).name;
// Average strokes to hole out from a spot: approximate PGA Tour benchmark (after Mark Broadie).
// Off the green the distance is in yards, on the green in feet.
const SG_BASE = {
  T: [[100, 2.92], [120, 2.99], [140, 2.97], [160, 2.99], [180, 3.05], [200, 3.12], [220, 3.17], [240, 3.25], [260, 3.45], [280, 3.65], [300, 3.71], [320, 3.79], [340, 3.86], [360, 3.92], [380, 3.96], [400, 3.99], [420, 4.02], [440, 4.08], [460, 4.17], [480, 4.28], [500, 4.41], [520, 4.54], [540, 4.65], [560, 4.74], [580, 4.79], [600, 4.82]],
  F: [[5, 2.10], [10, 2.18], [20, 2.40], [40, 2.60], [60, 2.70], [80, 2.75], [100, 2.80], [120, 2.85], [140, 2.91], [160, 2.98], [180, 3.08], [200, 3.19], [220, 3.32], [240, 3.45], [260, 3.58], [280, 3.69], [300, 3.78], [320, 3.84], [340, 3.88], [360, 3.95], [380, 4.03], [400, 4.11], [420, 4.15], [440, 4.20], [460, 4.29], [480, 4.40], [500, 4.53], [520, 4.66], [540, 4.78], [560, 4.86], [580, 4.94], [600, 5.01]],
  R: [[5, 2.30], [10, 2.40], [20, 2.59], [40, 2.78], [60, 2.91], [80, 2.96], [100, 3.02], [120, 3.08], [140, 3.15], [160, 3.23], [180, 3.31], [200, 3.42], [220, 3.53], [240, 3.64], [260, 3.74], [280, 3.83], [300, 3.90], [320, 3.95], [340, 4.02], [360, 4.11], [380, 4.21], [400, 4.30], [420, 4.34], [440, 4.39], [460, 4.48], [480, 4.59], [500, 4.70], [520, 4.81], [540, 4.92], [560, 5.02], [580, 5.10], [600, 5.18]],
  S: [[5, 2.40], [10, 2.43], [20, 2.53], [40, 2.82], [60, 3.15], [80, 3.24], [100, 3.23], [120, 3.21], [140, 3.22], [160, 3.28], [180, 3.40], [200, 3.55], [220, 3.70], [240, 3.84], [260, 3.93], [280, 4.00], [300, 4.04], [320, 4.12], [340, 4.26], [360, 4.41], [380, 4.55], [400, 4.69], [420, 4.73], [440, 4.78], [460, 4.87], [480, 4.98], [500, 5.09], [520, 5.20], [540, 5.30], [560, 5.40], [580, 5.48], [600, 5.56]],
  X: [[20, 3.20], [60, 3.50], [100, 3.80], [120, 3.78], [140, 3.80], [160, 3.81], [180, 3.82], [200, 3.87], [220, 3.92], [240, 3.97], [260, 4.03], [280, 4.10], [300, 4.20], [320, 4.31], [340, 4.44], [360, 4.56], [380, 4.66], [400, 4.75], [420, 4.84], [440, 4.94], [460, 5.03], [480, 5.13], [500, 5.22], [520, 5.32], [540, 5.41], [560, 5.51], [580, 5.60], [600, 5.70]],
  G: [[1, 1.00], [2, 1.01], [3, 1.04], [4, 1.13], [5, 1.23], [6, 1.34], [7, 1.42], [8, 1.50], [9, 1.56], [10, 1.61], [15, 1.78], [20, 1.87], [30, 1.98], [40, 2.06], [50, 2.14], [60, 2.21], [90, 2.40]]
};
// Who strokes gained compares with (Settings, or the switch next to any strokes gained): 'hcp' = a typical 8–16
// handicap golfer (handicap 12), 'tour' = the PGA Tour table above on its own. For 'hcp', each shot gets the
// strokes a handicap-12 golfer loses to the Tour per 18, shared over a typical round: Broadie's Golfmetrics amateur
// data + the Tour's edge over scratch (Every Shot Counts, 2014), as published in Shotto's MIT-licensed tables
// (github.com/shottogolf/strokes-gained); handicap 12 = 40% of the way from their 10 row to their 15 row.
// Same numbers as the MIY Golf Performance app.
const at12 = (h10, h15) => h10 + 0.4 * (h15 - h10);
const SG_ADJ = {
  long: (3.7 + at12(5.2, 8.1)) / 38,                                   // per tee shot or approach (14 + 24 a round)
  short: (0.9 + 0.15 + at12(1.9, 3.0) + at12(0.4, 0.5)) / 8,           // per shot around the green, sand included
  hole: (0.65 + at12(1.4, 2.0)) / 18                                   // per putted hole, shared by its putts
};
const BENCHES = [{ id: 'hcp', name: '8–16 handicap' }, { id: 'tour', name: 'PGA Tour' }];
const bench = () => (S.bench === 'tour' ? 'tour' : 'hcp');
const benchVs = () => (bench() === 'tour' ? 'vs tour benchmark' : 'vs 8–16 handicap');
const benchNote = () => bench() === 'tour'
  ? 'Compared with a tour pro (approximate PGA Tour benchmark, after Mark Broadie). Almost every golfer is below zero — what matters is which area loses the most, and whether that gets smaller.'
  : 'Compared with a typical 8–16 handicap golfer. 0 means played like one, plus is better.';
function benchSwitch() {
  return `<div class="bench-sw"><span class="t-label">Compare with</span><div class="seg" role="radiogroup" aria-label="Compare with">${BENCHES.map(b => `<button type="button" role="radio" aria-checked="${bench() === b.id}" class="segbtn${bench() === b.id ? ' on' : ''}" data-act="bench" data-v="${b.id}">${b.name}</button>`).join('')}</div></div>`;
}
function expected(lie, d) {
  if (lie === 'T' && d < 100) lie = 'F';
  const t = SG_BASE[lie] || SG_BASE.F;
  if (d <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (d <= t[i][0]) { const [x0, y0] = t[i - 1], [x1, y1] = t[i]; return y0 + (y1 - y0) * (d - x0) / (x1 - x0); }
  }
  const [x0, y0] = t[t.length - 2], [x1, y1] = t[t.length - 1];
  return y1 + (y1 - y0) / (x1 - x0) * (d - x1);
}
function units() {
  return S.units === 'yd'
    ? { long: 'yd', short: 'ft', toLong: v => v, fromLong: v => v, toShort: v => v, fromShort: v => v }
    : { long: 'm', short: 'm', toLong: v => v * 0.9144, fromLong: v => v / 0.9144, toShort: v => v * 0.3048, fromShort: v => v / 0.3048 };
}
const fmtLong = y => `${Math.round(units().toLong(y))} ${units().long}`;
function fmtShort(ft) { const u = units(), v = u.toShort(ft); return `${u.short === 'm' ? (Math.round(v * 10) / 10) : Math.round(v)} ${u.short}`; }
const fmtD = (lie, d) => lie === 'G' ? fmtShort(d) : fmtLong(d);
function fmtSG(v, dp = 1) { const r = Number(v.toFixed(dp)); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(dp); }
function scoreName(d) {
  return d <= -3 ? 'Albatross' : d === -2 ? 'Eagle' : d === -1 ? 'Birdie' : d === 0 ? 'Par' : d === 1 ? 'Bogey' : d === 2 ? 'Double bogey' : signed(d);
}
const scoreCls = d => d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'dbl';

// One hole: what happened, and strokes gained for each shot.
function holeInfo(h) {
  const shots = h.shots || [], par = num(h.par) || 4;
  let strokes = 0, firstGreen = null, putts = 0, pens = 0;
  const sg = { ott: 0, app: 0, arg: 0, putt: 0 };
  const greenShots = shots.filter(s => s.lie === 'G').length, hcp = bench() === 'hcp';
  const per = shots.map((s, i) => {
    const before = strokes, pen = num(s.pen) || 0;
    strokes += 1 + pen; pens += pen;
    if (s.lie === 'G') { putts++; if (firstGreen == null) firstGreen = before; }
    const cat = s.lie === 'G' ? 'putt' : (s.lie === 'T' && par >= 4) ? 'ott' : (num(s.d) <= 30 ? 'arg' : 'app');
    const next = shots[i + 1];
    const end = next ? expected(next.lie, num(next.d)) : (h.holed ? 0 : null);
    const adj = !hcp ? 0 : cat === 'putt' ? SG_ADJ.hole / greenShots : cat === 'arg' ? SG_ADJ.short : SG_ADJ.long;
    const v = end == null ? null : expected(s.lie, num(s.d)) - end - 1 - pen + adj;
    if (v != null) sg[cat] += v;
    return { cat, sg: v };
  });
  const holed = !!h.holed && shots.length > 0;
  const score = holed ? strokes : null;
  const tee = shots[0], after = shots[1];
  const fir = par >= 4 && holed ? (shots.length === 1 || (!num(tee.pen) && (after.lie === 'F' || after.lie === 'G'))) : null;
  const gir = !holed ? null : firstGreen != null ? firstGreen <= par - 2 : score <= par - 1;
  const ud = holed && gir === false ? score <= par : null;
  const sand = holed && shots.some(s => s.lie === 'S' && num(s.d) <= 30) ? score <= par : null;
  const drive = par >= 4 && tee && tee.lie === 'T' && after && !num(tee.pen) && after.lie !== 'T' && after.lie !== 'G' && num(tee.d) - num(after.d) > 0 ? num(tee.d) - num(after.d) : null;
  const prox = [];
  shots.forEach((s, i) => { if (per[i].cat === 'app' && shots[i + 1] && shots[i + 1].lie === 'G') prox.push(num(shots[i + 1].d)); });
  return { par, score, putts: holed ? putts : null, pens, fir, gir, ud, sand, drive, prox, per, sg: holed ? sg : null };
}
function cardSummary(rec) {
  const hs = (rec.card || []).map(holeInfo).filter(i => i.score != null);
  const sum = f => hs.reduce((t, i) => t + (f(i) || 0), 0);
  const cnt = f => hs.filter(f).length;
  const sg = { ott: 0, app: 0, arg: 0, putt: 0 };
  hs.forEach(i => { for (const k in sg) sg[k] += i.sg[k]; });
  sg.total = sg.ott + sg.app + sg.arg + sg.putt;
  const dist = { eagle: 0, birdie: 0, par: 0, bogey: 0, dbl: 0 };
  const byPar = { 3: [], 4: [], 5: [] };
  hs.forEach(i => { dist[scoreCls(i.score - i.par)]++; (byPar[i.par] = byPar[i.par] || []).push(i.score - i.par); });
  return {
    holes: hs.length, score: sum(i => i.score), par: sum(i => i.par), putts: sum(i => i.putts),
    fir: cnt(i => i.fir === true), firOf: cnt(i => i.fir != null), gir: cnt(i => i.gir === true), girOf: hs.length,
    ud: cnt(i => i.ud === true), udOf: cnt(i => i.ud != null), sand: cnt(i => i.sand === true), sandOf: cnt(i => i.sand != null),
    penalties: sum(i => i.pens), threePutts: cnt(i => i.putts >= 3), onePutts: cnt(i => i.putts === 1),
    puttsGir: hs.filter(i => i.gir).map(i => i.putts),
    drives: hs.map(i => i.drive).filter(v => v != null), prox: [].concat(...hs.map(i => i.prox)),
    sg: hs.length ? sg : null, dist, byPar
  };
}
function sgBars(sg) {
  const rows = SG_CATS.map(c => [c.name, sg[c.id]]).concat([['Total', sg.total]]);
  const max = Math.max(0.5, ...rows.map(r => Math.abs(r[1])));
  return `<div class="dbars">${rows.map(([name, v], i) => `<div class="dbar-row${i === rows.length - 1 ? ' total' : ''}"><span class="bar-label">${esc(name)}</span><div class="dbar-track"><div class="dbar-fill ${v < 0 ? 'neg' : 'pos'}" style="${v < 0 ? 'right' : 'left'}:50%;width:${Math.abs(v) / max * 50}%"></div></div><span class="bar-val">${fmtSG(v)}</span></div>`).join('')}</div>`;
}
function sgFocus(sg) {
  const worst = SG_CATS.slice().sort((a, b) => sg[a.id] - sg[b.id])[0];
  if (sg[worst.id] >= 0) return '';
  const ds = drills().filter(d => d.cat === worst.skill).slice(0, 3).map(d => d.name);
  return `<p class="callout">Most strokes lost: <b>${esc(worst.name)}</b> (${fmtSG(sg[worst.id])}). ${ds.length ? `Practise: ${esc(ds.join(', '))}.` : ''}</p>`;
}
function scorecardHtml(card) {
  const chunks = [];
  for (let i = 0; i < card.length; i += 9) chunks.push(card.slice(i, i + 9));
  return chunks.map(ch => {
    const inf = ch.map(holeInfo);
    const tot = k => inf.reduce((t, x) => t + (x[k] || 0), 0);
    return `<div class="table-wrap"><table class="sc">
      <tr><th>Hole</th>${ch.map(h => `<td>${h.n}</td>`).join('')}<td><b>Tot</b></td></tr>
      <tr><th>Par</th>${ch.map(h => `<td>${h.par}</td>`).join('')}<td>${ch.reduce((t, h) => t + num(h.par), 0)}</td></tr>
      <tr><th>Score</th>${inf.map(x => `<td>${x.score != null ? `<span class="sc-s ${scoreCls(x.score - x.par)}">${x.score}</span>` : ''}</td>`).join('')}<td><b>${tot('score') || ''}</b></td></tr>
      <tr><th>Putts</th>${inf.map(x => `<td>${x.putts != null ? x.putts : ''}</td>`).join('')}<td>${tot('putts') || ''}</td></tr>
    </table></div>`;
  }).join('');
}
function makeCard(plan, start, course) {
  const first = plan === 9 ? (num(start) || 1) : 1;
  const key = (course || '').trim().toLowerCase();
  const prev = key ? all('round').filter(r => r.mode === 'card' && r.id !== (F && F.id) && (r.course || '').trim().toLowerCase() === key).sort(byDateDesc)[0] : null;
  const out = [];
  for (let n = first; n < first + plan; n++) {
    const p = prev && (prev.card || []).find(h => h.n === n);
    const len = p && p.len ? p.len : null;
    out.push({ n, par: p ? p.par : 4, len, shots: len ? [{ lie: 'T', d: len }] : [], holed: false });
  }
  return out;
}
const cardProgress = () => F.card.some(h => h.holed || h.shots.length > 1);
const firstOpenHole = () => { const i = F.card.findIndex(h => !h.holed); return i < 0 ? F.card.length - 1 : i; };
function defaultLie(h) {
  const last = h.shots[h.shots.length - 1];
  if (!last) return 'F';
  if (last.lie === 'T' && num(h.par) >= 4) return 'F';
  return 'G';
}
function cardAreaHtml() {
  const sum = cardSummary(F);
  return `<div class="card round-sum">
      <div class="rs-top">
        <div><span class="t-label">${sum.holes ? 'Thru ' + sum.holes : 'Not started'}</span><b class="t-value">${sum.holes ? sum.score : '–'}</b><span class="t-sub">${sum.holes ? `${signed(sum.score - sum.par)} · ${sum.putts} putts` : 'Score each hole below'}</span></div>
        ${sum.sg ? `<div class="rs-right"><span class="t-label">Strokes gained</span><b class="t-value">${fmtSG(sum.sg.total)}</b><span class="t-sub">${benchVs()}</span></div>` : ''}
      </div>
      ${sum.sg ? sgBars(sum.sg) + benchSwitch() : ''}
    </div>
    <div class="hole-strip" role="tablist">${F.card.map((h, i) => { const x = holeInfo(h); return `<button type="button" class="hole-chip${i === F.cur ? ' on' : ''}${x.score != null ? ' done' : ''}" data-act="goHole" data-i="${i}" aria-label="Hole ${h.n}"><small>${h.n}</small><b class="${x.score != null ? 'sc-s ' + scoreCls(x.score - x.par) : ''}">${x.score != null ? x.score : '·'}</b></button>`; }).join('')}</div>
    <div class="card hole" id="holePanel">${holePanelHtml()}</div>
    <details class="card"><summary><b>Scorecard</b></summary>${scorecardHtml(F.card)}</details>`;
}
function holePanelHtml() {
  const h = F.card[F.cur], x = holeInfo(h), u = units(), ro = F.readOnly;
  if (!F.next || F.next.hole !== F.cur) F.next = { hole: F.cur, lie: defaultLie(h), d: '', pen: false };
  return `<div class="hole-head"><h2>Hole ${h.n}</h2>${x.score != null ? `<span class="badge res ${scoreCls(x.score - x.par)}">${x.score} · ${scoreName(x.score - x.par)}</span>` : ''}</div>
    <div class="two">
      <div class="field"><span>Par</span><div class="seg">${[3, 4, 5].map(p => `<button type="button" class="segbtn${num(h.par) === p ? ' on' : ''}" data-act="holePar" data-v="${p}" ${ro ? 'disabled' : ''}>${p}</button>`).join('')}</div></div>
      <label class="field"><span>Length (${u.long})</span><input id="holeLen" inputmode="numeric" pattern="[0-9]*" value="${h.len ? Math.round(u.toLong(h.len)) : ''}" placeholder="e.g. ${u.long === 'm' ? 320 : 350}" ${ro ? 'disabled' : ''}></label>
    </div>
    <ol class="shots" id="shotList">${shotListHtml(h)}</ol>
    <div id="entry">${entryHtml(h)}</div>`;
}
function shotListHtml(h) {
  const x = holeInfo(h);
  return h.shots.map((s, i) => `<li><span class="shot-n">${i + 1}</span><span class="shot-main"><b>${esc(lieName(s.lie))}</b> · ${fmtD(s.lie, num(s.d))}<small>${sgCatName(x.per[i].cat)}${num(s.pen) ? ` · <span class="down">+${s.pen} penalty</span>` : ''}</small></span><span class="shot-sg" title="Strokes gained">${x.per[i].sg != null ? fmtSG(x.per[i].sg, 2) : ''}</span></li>`).join('')
    + (h.holed ? '<li class="holed"><span class="shot-n">⛳</span><span class="shot-main"><b>Holed</b></span></li>' : '');
}
function entryHtml(h) {
  if (F.readOnly) return '';
  const u = units(), n = F.next;
  const hasNext = F.cur < F.card.length - 1;
  if (!h.shots.length) return '<p class="muted small">Enter the hole length to start. The tee shot is shot 1.</p>';
  if (h.holed) {
    return `<div class="row-btns"><button class="btn ghost-dark" data-act="undoShot">Undo</button>${hasNext ? `<button class="btn" data-act="goHole" data-i="${F.cur + 1}">Next hole ›</button>` : '<button class="btn" data-act="finishRound">Finish round</button>'}</div>`;
  }
  return `<div class="entry">
      <p class="entry-q">Where did shot ${h.shots.length} finish?</p>
      <div class="lie-chips">${LIES.map(l => `<button type="button" class="chip${n.lie === l.id ? ' on' : ''}" data-act="pickLie" data-lie="${l.id}">${l.name}</button>`).join('')}</div>
      <div class="entry-row">
        <label class="field"><span>Distance to hole (${n.lie === 'G' ? u.short : u.long})</span><input id="nextD" inputmode="decimal" value="${esc(n.d)}" placeholder="${n.lie === 'G' ? (u.short === 'm' ? 'e.g. 3.5' : 'e.g. 12') : 'e.g. 140'}" autocomplete="off"></label>
        <label class="pen"><input type="checkbox" id="nextPen" ${n.pen ? 'checked' : ''}><span>+1 penalty<small>water, OB, unplayable</small></span></label>
      </div>
      <div class="row-btns"><button class="btn" data-act="addShot">Add shot</button><button class="btn green" data-act="holeOut">⛳ Holed</button></div>
      ${h.shots.length > 1 ? '<button class="btn link" data-act="undoShot">Undo last shot</button>' : ''}
    </div>`;
}
function refreshCard(scrollPanel) {
  const area = $('#cardArea'); if (!area) return;
  area.innerHTML = cardAreaHtml();
  const lr = $('#liveRound'); if (lr) lr.innerHTML = liveRoundHtml();
  if (scrollPanel) { const p = $('#holePanel'); if (p) p.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  const chip = $('.hole-chip.on'); if (chip) chip.scrollIntoView({ inline: 'center', block: 'nearest' });
}
let persistT = null;
function persistCard(now) {
  if (!F || F.readOnly || F.mode !== 'card') return;
  clearTimeout(persistT);
  if (now) doPersist(); else persistT = setTimeout(doPersist, 700);
}
function doPersist() {
  if (!F || F.kind !== 'round' || F.mode !== 'card') return;
  const sum = cardSummary(F);
  const old = F.id !== 'new' ? S.records[F.id] : null;
  const rec = Object.assign({}, old || {}, {
    id: old ? old.id : uid(), type: 'round', studentId: F.studentId, by: old ? old.by : myRole(), deleted: false,
    date: F.date || today(), course: (F.course || '').trim(), notes: (F.notes || '').trim(),
    mode: 'card', plan: F.plan, start: F.start, card: JSON.parse(JSON.stringify(F.card)),
    holes: sum.holes, par: sum.par, score: sum.score, putts: sum.putts, fir: sum.fir, firOf: sum.firOf,
    gir: sum.gir, girOf: sum.girOf, ud: sum.ud, udOf: sum.udOf, penalties: sum.penalties
  });
  put(rec);
  if (F.id === 'new') { F.id = rec.id; history.replaceState(null, '', '#/round/' + rec.id); }
}
function roundSummaryText(rec) {
  const s = S.records[rec.studentId] || {};
  const c = roundCalc(rec), t = c.card || rec;
  const lines = [`⛳ MIY Golf — round update for ${s.name}`, `${fmtDate(rec.date)}${rec.course ? ' · ' + rec.course : ''}`, '',
    `Score: ${c.score || '–'}${c.toPar != null ? ` (${signed(c.toPar)})` : ''} · ${c.holes} holes`];
  if (has(t.fir) && num(t.firOf)) lines.push(`Fairways: ${t.fir}/${t.firOf}`);
  if (has(t.gir) && num(t.girOf)) lines.push(`Greens in regulation: ${t.gir}/${t.girOf}`);
  if (num(t.putts)) lines.push(`Putts: ${t.putts}`);
  if (has(t.ud) && num(t.udOf)) lines.push(`Up & down: ${t.ud}/${t.udOf}`);
  if (c.card && c.card.sg) {
    lines.push('', `Strokes gained (${benchVs()}):`);
    SG_CATS.forEach(k => lines.push(`• ${k.name}: ${fmtSG(c.card.sg[k.id])}`));
    lines.push(`• Total: ${fmtSG(c.card.sg.total)}`);
  }
  if (rec.notes) lines.push('', 'Notes: ' + rec.notes);
  if (S.mode === 'coach' && S.coach.api && s.key) lines.push('', 'Full progress: ' + joinLinkFor(s));
  lines.push('', '— ' + (S.coachName || 'MIY Golf'));
  return lines.join('\n');
}

/* ---------------- sync ---------------- */
let syncing = false, syncTimer = null, online = navigator.onLine;
function syncConfigured() {
  return S.mode === 'coach' ? !!(S.coach.api && S.coach.key) : S.mode === 'family' ? S.links.length > 0 : false;
}
function queueSync(delay = 1200) {
  if (!syncConfigured()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncAll, delay);
}
async function callApi(url, body) {
  const res = await fetch(url, { method: 'POST', body: JSON.stringify(body), redirect: 'follow' });
  if (!res.ok) throw new Error('Server error ' + res.status);
  let data;
  try { data = await res.json(); } catch (e) { throw new Error('The sync link did not answer correctly. Check the Web app URL and that access is "Anyone".'); }
  return data;
}
async function syncOne(holder, auth, filter) {
  const pushed = {};
  const push = Object.keys(S.dirty).map(id => S.records[id]).filter(r => r && filter(r));
  push.forEach(r => { pushed[r.id] = r.updatedAt; });
  const res = await callApi(holder.api, Object.assign({ action: 'sync', push, since: holder.cursor || 0 }, auth));
  if (!res.ok) throw new Error(res.error || 'Sync failed');
  (res.accepted || []).forEach(id => { if (S.records[id] && S.records[id].updatedAt === pushed[id]) delete S.dirty[id]; });
  let changed = false;
  (res.records || []).forEach(r => {
    const local = S.records[r.id];
    if (!local || (r.updatedAt || 0) >= (local.updatedAt || 0)) {
      if (!local || JSON.stringify(local) !== JSON.stringify(r)) changed = true;
      S.records[r.id] = r; delete S.dirty[r.id];
    }
  });
  holder.cursor = res.cursor || holder.cursor;
  holder.lastSync = Date.now(); holder.error = '';
  return changed;
}
async function syncAll() {
  if (syncing || !syncConfigured()) return;
  if (!navigator.onLine) { online = false; updateTop(); return; }
  syncing = true; updateTop();
  let changed = false;
  try {
    if (S.mode === 'coach') {
      try { changed = await syncOne(S.coach, { coachKey: S.coach.key }, () => true) || changed; }
      catch (e) { S.coach.error = e.message; }
    } else {
      for (const link of S.links) {
        try {
          changed = await syncOne(link, { studentId: link.studentId, studentKey: link.key },
            r => r.studentId === link.studentId && (r.type === 'session' || r.type === 'round') && r.by === 'family') || changed;
        } catch (e) { link.error = e.message; }
      }
    }
    online = true;
  } finally {
    syncing = false; save(); updateTop();
    if (changed && !(F && F.touched)) render(false);
  }
}
function syncError() {
  if (S.mode === 'coach') return S.coach.error;
  const bad = S.links.find(l => l.error);
  return bad ? bad.error : '';
}
function lastSync() {
  if (S.mode === 'coach') return S.coach.lastSync;
  return S.links.reduce((m, l) => Math.max(m, l.lastSync || 0), 0);
}

/* ---------------- join links ---------------- */
function joinLinkFor(student) {
  return appBase() + '?join=F' + enc({ a: S.coach.api, s: student.id, k: student.key, n: student.name });
}
function coachDeviceLink() {
  return appBase() + '?join=C' + enc({ a: S.coach.api, c: S.coach.key, n: S.coachName });
}
function applyJoin(token) {
  if (!token) return null;
  const type = token[0], d = dec(token.slice(1));
  if (!d || !d.a) return null;
  if (type === 'F' && d.s && d.k) {
    if (S.mode === 'coach') return S.records[d.s] ? { go: '#/s/' + d.s } : { error: 'This is a parent link. This phone is set up as the coach.' };
    S.mode = 'family';
    const ex = S.links.find(l => l.studentId === d.s);
    if (ex) { ex.api = d.a; ex.key = d.k; ex.error = ''; }
    else S.links.push({ api: d.a, studentId: d.s, key: d.k, name: d.n || '', cursor: 0, lastSync: 0, error: '' });
    if (!S.records[d.s]) S.records[d.s] = { id: d.s, type: 'student', name: d.n || 'Student', createdAt: 0, updatedAt: 0 };
    save();
    return { go: '#/s/' + d.s, family: true };
  }
  if (type === 'C' && d.c) {
    if (S.mode === 'family') return { error: 'This phone is set up for a parent. Reset it in Settings first.' };
    const fresh = !(S.mode === 'coach' && S.coach.key === d.c && S.coach.api === d.a);
    S.mode = 'coach';
    if (fresh) {
      S.coach = { api: d.a, key: d.c, cursor: 0, lastSync: 0, error: '' };
      if (d.n) S.coachName = d.n;
      Object.keys(S.records).forEach(id => { S.dirty[id] = 1; });
    }
    save();
    return { go: '#/', coach: true };
  }
  return null;
}
function tokenFromText(text) {
  const m = String(text || '').match(/join=([CF][A-Za-z0-9_\-]+)/) || String(text || '').trim().match(/^([CF][A-Za-z0-9_\-]{20,})$/);
  return m ? m[1] : null;
}

/* ---------------- UI shell ---------------- */
const app = $('#app');
let F = null; // open form state
let deferredPrompt = null;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
function openModal(html) {
  const m = $('#modal');
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  m.classList.add('open');
}
function closeModal() { const m = $('#modal'); m.classList.remove('open'); m.innerHTML = ''; }

function updateTop() {
  const pill = $('#syncPill');
  if (!pill) return;
  let cls = 'idle', txt = 'Local only';
  if (S.mode === null) { pill.hidden = true; return; }
  pill.hidden = false;
  if (!syncConfigured()) { cls = 'idle'; txt = 'Local only'; }
  else if (syncing) { cls = 'busy'; txt = 'Syncing…'; }
  else if (!navigator.onLine) { cls = 'warn'; txt = 'Offline'; }
  else if (syncError()) { cls = 'warn'; txt = 'Sync problem'; }
  else { cls = 'ok'; txt = 'Synced ' + ago(lastSync()); }
  const pending = Object.keys(S.dirty).length && syncConfigured() && !syncing ? ` · ${Object.keys(S.dirty).length} to send` : '';
  pill.className = 'pill ' + cls;
  pill.innerHTML = `<span class="dot"></span>${esc(txt + pending)}`;
}

function parseRoute() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  return { parts: path.split('/').filter(Boolean), q: new URLSearchParams(qs || '') };
}

function render(scrollTop = true) {
  const { parts, q } = parseRoute();
  let html;
  if (S.mode === null && parts[0] !== 'settings') html = welcomeView();
  else if (parts[0] === 's' && parts[2] === 'edit') html = studentFormView(parts[1]);
  else if (parts[0] === 's' && parts[1]) html = studentView(parts[1], q.get('t') || 'overview');
  else if (parts[0] === 'new-student') html = studentFormView(null);
  else if (parts[0] === 'session') html = sessionFormView(parts[1], q.get('s'));
  else if (parts[0] === 'round') html = roundFormView(parts[1], q.get('s'));
  else if (parts[0] === 'settings') html = settingsView();
  else html = homeView();
  if (!/^(session|round|new-student)$/.test(parts[0]) && parts[2] !== 'edit') F = null;
  app.innerHTML = html;
  if (scrollTop) window.scrollTo(0, 0);
  drawCharts();
  updateTop();
  if (parts[0] === 'settings' && !backendCode) fetch('backend/Code.gs').then(r => r.ok ? r.text() : null).then(t => { backendCode = t; }).catch(() => {});
}
let backendCode = null;

/* ---------------- views ---------------- */
function installBanner() {
  if (isStandalone()) return '';
  if (deferredPrompt) {
    return `<div class="banner"><div><b>Install the app</b><span>Keep MIY Practice on your home screen. Works offline.</span></div><button class="btn small" data-act="install">Install</button></div>`;
  }
  if (isIOS && !S.hideIosHint) {
    return `<div class="banner"><div><b>Add to Home Screen</b><span>In Safari, tap the Share button <span aria-hidden="true">⬆︎</span>, then “Add to Home Screen”.</span></div><button class="icon-btn" data-act="hideIos" aria-label="Hide">✕</button></div>`;
  }
  return '';
}

// The coach button only shows on the coach's own link: miygolf.github.io/practice/?coach
// (parents and students only see the box for their link).
const coachEntry = () => /[?&]coach\b/.test(location.search);
function welcomeView() {
  return `
  <section class="welcome">
    <img src="icons/icon-192.png" alt="" class="welcome-logo">
    <h1>MIY Golf Practice</h1>
    <p class="lead">Score every practice session, track rounds and see progress over time.</p>
    <div class="card">
      <h2>Parent or student</h2>
      <p class="muted">Open the link your coach sent you on WhatsApp. If the app opens empty, paste that link here once.</p>
      <label class="field"><span>Link from coach</span><input id="pasteLink" placeholder="https://miygolf.github.io/practice/?join=…" autocomplete="off"></label>
      <div class="row-btns"><button class="btn" data-act="joinPaste">Open link</button><button class="btn ghost" data-act="pasteClip">Paste</button></div>
    </div>
    ${coachEntry() ? `<div class="card">
      <h2>Coach</h2>
      <p class="muted">Keep scores for all your students on this phone. Turn on cloud sync later to share live progress with parents.</p>
      <button class="btn green" data-act="beCoach">I'm the coach</button>
    </div>` : ''}
    ${installBanner()}
  </section>`;
}

function sparkline(sid) {
  const pts = practiceStats(sid).scored.slice(0, 10).reverse().map(x => x.score);
  if (pts.length < 2) return '';
  const W = 84, H = 30, step = W / (pts.length - 1);
  const y = v => 3 + (100 - v) / 100 * (H - 6);
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const lx = (pts.length - 1) * step, ly = y(pts[pts.length - 1]);
  return `<svg class="spark" viewBox="-4 0 ${W + 8} ${H}" width="${W + 8}" height="${H}" aria-hidden="true"><path d="${d}" fill="none" stroke="var(--green-500)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${lx}" cy="${ly}" r="3.5" fill="var(--green-500)" stroke="var(--paper)" stroke-width="2"/></svg>`;
}

function studentCard(s) {
  const st = practiceStats(s.id);
  const last = st.sessions[0], lastRound = roundsOf(s.id)[0];
  const lastDate = [last && last.date, lastRound && lastRound.date].filter(Boolean).sort().pop();
  return `<a class="student-card" href="#/s/${esc(s.id)}">
    <div class="sc-main">
      <div class="sc-name">${esc(s.name)} ${hasNew(s.id) ? '<span class="badge new">New</span>' : ''}</div>
      <div class="sc-meta">${esc([s.level, s.handicap !== '' && s.handicap != null ? 'HCP ' + s.handicap : ''].filter(Boolean).join(' · ') || 'Student')}${lastDate ? ' · last ' + fmtDate(lastDate, true) : ''}</div>
    </div>
    ${sparkline(s.id)}
    <div class="sc-score">${st.latest ? `<b>${st.latest.score}</b><span>${grade(st.latest.score)}</span>` : '<span class="muted">No score</span>'}</div>
  </a>`;
}

function homeView() {
  const list = students();
  if (S.mode === 'family') {
    if (list.length === 1 && !parseRoute().q.get('all')) { location.replace('#/s/' + list[0].id); return ''; }
    return `<section>
      ${installBanner()}
      <div class="section-title"><h1>My golfers</h1></div>
      ${list.map(studentCard).join('') || '<p class="muted">No linked students yet.</p>'}
      <a class="btn ghost full" href="#/settings">Add another child's link</a>
    </section>`;
  }
  const qv = (homeView.q || '').toLowerCase();
  const shown = qv ? list.filter(s => (s.name || '').toLowerCase().includes(qv)) : list;
  return `<section>
    ${installBanner()}
    ${!syncConfigured() ? `<a class="banner soft" href="#/settings"><div><b>Share live progress with parents</b><span>Turn on cloud sync (free, uses your Google Sheet). Tap to set up.</span></div><span class="chev">›</span></a>` : ''}
    <div class="section-title"><h1>Students <span class="count">${list.length}</span></h1><a class="btn small" href="#/new-student">+ Add student</a></div>
    ${list.length > 5 ? `<input class="search" id="search" type="search" placeholder="Search student" value="${esc(homeView.q || '')}">` : ''}
    <div id="studentList">${shown.map(studentCard).join('')}</div>
    ${!list.length ? `<div class="empty"><p><b>No students yet.</b></p><p class="muted">Add a student, then score their practice drills after each lesson.</p><a class="btn" href="#/new-student">+ Add first student</a></div>` : ''}
  </section>`;
}

function tile(label, value, sub) {
  return `<div class="tile"><span class="t-label">${esc(label)}</span><b class="t-value">${value == null || value === '' ? '–' : esc(value)}</b>${sub ? `<span class="t-sub">${sub}</span>` : ''}</div>`;
}

function studentView(sid, tab) {
  const s = S.records[sid];
  if (!s || s.deleted) {
    return `<section><p class="muted">Student not found.${S.mode === 'family' ? ' Pull to refresh, or ask your coach for a new link.' : ''}</p><a class="btn" href="#/">Back</a></section>`;
  }
  const wasNew = sessionsOf(sid).concat(roundsOf(sid)).filter(isNew).map(r => r.id);
  studentView.newIds = wasNew;
  S.seen[sid] = Date.now(); save();
  const link = S.mode === 'family' ? S.links.find(l => l.studentId === sid) : null;
  const err = link && link.error;
  const st = practiceStats(sid), rs = roundStats(sid);
  const delta = st.scored.length >= 8 ? st.avg5 - st.prevAvg5 : null;
  const deltaTxt = delta == null ? `last ${Math.min(5, st.scored.length)} session${st.scored.length > 1 ? 's' : ''}` : delta > 0 ? `<span class="up">▲ ${delta}</span> vs previous 5` : delta < 0 ? `<span class="down">▼ ${-delta}</span> vs previous 5` : 'same as previous 5';
  const tabs = [['overview', 'Overview'], ['practice', `Practice (${st.sessions.length})`], ['rounds', `Rounds (${rs.n})`]];
  let body = '';
  if (tab === 'practice') {
    body = st.sessions.length ? `<div class="list">${st.sessions.map(sessionRow).join('')}</div>` : emptyPractice(sid);
  } else if (tab === 'rounds') {
    body = rs.n ? `
      ${rs.card ? roundsDeepHtml(sid, rs) : ''}
      <div class="card"><h3>Score to par</h3><p class="muted small">Each round, as played. Lower is better.</p><div class="chart" data-chart="rounds" data-sid="${esc(sid)}"></div></div>
      <div class="list">${rs.rounds.map(roundRow).join('')}</div>` :
      `<div class="empty"><p><b>No rounds yet.</b></p><p class="muted">Score a round hole by hole to get strokes gained, or just enter the totals.</p><a class="btn" href="#/round/new?s=${esc(sid)}">+ Score a round</a></div>`;
  } else {
    body = st.sessions.length ? `
      <div class="tiles">
        ${tile('Latest score', st.latest ? st.latest.score : null, st.latest ? `${grade(st.latest.score)} · ${fmtDate(st.latest.s.date, true)}` : '')}
        ${tile('Average', st.avg5, deltaTxt)}
        ${tile('Best', st.best, st.best != null ? grade(st.best) : '')}
        ${tile('Sessions', st.sessions.length, `${st.thisMonth} this month`)}
      </div>
      <div class="card"><h3>Practice score trend</h3><p class="muted small">Score out of 100 for each session (average of the drills). Tap a point for details.</p><div class="chart" data-chart="practice" data-sid="${esc(sid)}"></div></div>
      <div class="card"><h3>Skills</h3><p class="muted small">Average of the last 5 sessions that included each skill.</p>
        <div class="bars">${st.cats.map(c => `<div class="bar-row"><span class="bar-label">${esc(c.name)}</span><div class="bar-track">${c.value != null ? `<div class="bar-fill" style="width:${Math.max(c.value, 1)}%"></div>` : ''}</div><span class="bar-val">${c.value != null ? c.value : '–'}</span></div>`).join('')}</div>
      </div>
      <div class="card"><h3>Drills</h3>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>Drill</th><th>Last</th><th>Avg</th><th>Best</th></tr></thead><tbody>
        ${st.drillRows.map(d => `<tr><td>${esc(d.name)}<small>${esc(catName(d.cat))} · ${d.n}×</small></td><td>${d.last.made}/${d.last.attempts}</td><td>${d.avg}%</td><td>${d.best}%</td></tr>`).join('')}
        </tbody></table></div>
      </div>` : emptyPractice(sid);
    if (rs.n) {
      body += `<div class="card"><h3>On the course <span class="muted small">(${rs.n} round${rs.n > 1 ? 's' : ''})</span></h3>
        <div class="tiles">
          ${tile('Avg to par', rs.toPar18 != null ? signed(rs.toPar18) : null, 'per 18 holes')}
          ${tile('Fairways', rs.fir != null ? rs.fir + '%' : null, 'hit')}
          ${tile('Greens (GIR)', rs.gir != null ? rs.gir + '%' : null, 'in regulation')}
          ${tile('Putts', rs.putts18, 'per 18 holes')}
          ${tile('Up & down', rs.ud != null ? rs.ud + '%' : null, 'saved par')}
          ${tile('Best round', rs.best ? roundCalc(rs.best).score : null, rs.best ? `${signed(roundCalc(rs.best).toPar)} · ${esc(rs.best.course || fmtDate(rs.best.date, true))}` : '')}
        </div>
        ${rs.card ? `<h3 class="sub-h">Strokes gained <span class="muted small">per 18 holes, ${benchVs()}</span></h3>${sgBars(rs.card.sg)}${sgFocus(rs.card.sg)}${benchSwitch()}` : ''}
        <a class="btn link" href="#/s/${esc(sid)}?t=rounds">All round stats ›</a></div>`;
    }
  }
  return `<section>
    ${err ? `<div class="banner warn"><div><b>Can't get updates</b><span>${esc(err)} Ask your coach for a new link.</span></div></div>` : ''}
    ${installBanner()}
    <div class="student-head">
      ${S.mode === 'family' && students().length < 2 ? '' : `<a href="#/${S.mode === 'family' ? '?all=1' : ''}" class="back" aria-label="Back">‹</a>`}
      <div class="sh-title"><h1>${esc(s.name)}</h1><div class="muted">${esc([s.level, s.handicap !== '' && s.handicap != null ? 'Handicap ' + s.handicap : ''].filter(Boolean).join(' · '))}</div></div>
      ${S.mode === 'coach' ? `<button class="btn small" data-act="share" data-id="${esc(sid)}">Share</button><a class="icon-btn" href="#/s/${esc(sid)}/edit" aria-label="Edit student">✎</a>` : `<button class="btn small ghost-dark" data-act="sync">↻</button>`}
    </div>
    <div class="tabs" role="tablist">${tabs.map(([id, label]) => `<a role="tab" aria-selected="${tab === id}" class="${tab === id ? 'on' : ''}" href="#/s/${esc(sid)}?t=${id}">${label}</a>`).join('')}</div>
    ${body}
    <div class="action-bar">
      <a class="btn" href="#/session/new?s=${esc(sid)}">+ Practice</a>
      <a class="btn ghost-dark" href="#/round/new?s=${esc(sid)}">+ Round</a>
    </div>
  </section>`;
}
function roundsDeepHtml(sid, rs) {
  const k = rs.card, n = k.rounds;
  const pctOf = v => k.holes ? Math.round(v / k.holes * 100) : 0;
  const mix = [['Birdie or better', k.dist.eagle + k.dist.birdie], ['Par', k.dist.par], ['Bogey', k.dist.bogey], ['Double or worse', k.dist.dbl]];
  const avgPar = v => v == null ? null : fmtSG(v, 2).replace('−', '-');
  const sgRounds = rs.rounds.filter(r => r.mode === 'card' && roundCalc(r).holes).length;
  return `<div class="card"><h3>Strokes gained <span class="muted small">per 18 holes</span></h3>
      <p class="muted small">${benchNote()} From ${n} hole-by-hole round${n > 1 ? 's' : ''} (${k.holes} holes).</p>
      ${sgBars(k.sg)}${sgFocus(k.sg)}${benchSwitch()}
    </div>
    ${sgRounds >= 2 ? `<div class="card"><h3>Strokes gained per round</h3><p class="muted small">Total for each hole-by-hole round, per 18 holes. Higher is better.</p><div class="chart" data-chart="sg" data-sid="${esc(sid)}"></div></div>` : ''}
    <div class="card"><h3>Scoring</h3>
      <div class="tiles three">
        ${tile('Par 3s', avgPar(k.byPar[3]), 'average to par')}
        ${tile('Par 4s', avgPar(k.byPar[4]), 'average to par')}
        ${tile('Par 5s', avgPar(k.byPar[5]), 'average to par')}
      </div>
      <p class="muted small" style="margin-top:12px">Share of holes</p>
      <div class="bars">${mix.map(([l, v]) => `<div class="bar-row"><span class="bar-label">${l}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(pctOf(v), v ? 1 : 0)}%"></div></div><span class="bar-val">${pctOf(v)}%</span></div>`).join('')}</div>
    </div>
    <div class="card"><h3>Shot stats</h3>
      <div class="tiles">
        ${tile('Driving', k.drive != null ? fmtLong(k.drive) : null, 'average (approx.)')}
        ${tile('Fairways', rs.fir != null ? rs.fir + '%' : null, 'hit')}
        ${tile('Greens (GIR)', rs.gir != null ? rs.gir + '%' : null, 'in regulation')}
        ${tile('Approach', k.prox != null ? fmtShort(k.prox) : null, 'left to the hole')}
        ${tile('Putts per GIR', k.puttsGir != null ? k.puttsGir.toFixed(2) : null, 'on greens hit')}
        ${tile('3-putts', k.threePutts18.toFixed(1), 'per 18 holes')}
        ${tile('Up & down', rs.ud != null ? rs.ud + '%' : null, 'saved par')}
        ${tile('Sand saves', k.sand != null ? Math.round(k.sand) + '%' : null, 'from greenside sand')}
        ${tile('Penalties', k.penalties18.toFixed(1), 'per 18 holes')}
      </div>
    </div>`;
}
function emptyPractice(sid) {
  return `<div class="empty"><p><b>No practice sessions yet.</b></p><p class="muted">Score a set of drills (for example 10 putts from 1 m) and the app works out a practice score out of 100.</p><a class="btn" href="#/session/new?s=${esc(sid)}">+ Score a practice session</a></div>`;
}
function byLabel(r) {
  if (r.by === 'family') return S.mode === 'family' ? 'Home practice' : 'Logged by student / parent';
  return 'With coach';
}
function sessionRow(x) {
  const score = sessionScore(x);
  const isN = (studentView.newIds || []).includes(x.id);
  return `<a class="row" href="#/session/${esc(x.id)}">
    <div><b>${fmtDate(x.date)}</b> ${isN ? '<span class="badge new">New</span>' : ''}<div class="muted small">${esc([x.location, byLabel(x)].filter(Boolean).join(' · '))}</div>
    <div class="chips-mini">${(x.results || []).map(r => `<span>${esc(r.name)} ${r.made}/${r.attempts}</span>`).join('')}</div></div>
    <div class="row-score">${score != null ? `<b>${score}</b><span>${grade(score)}</span>` : '–'}</div></a>`;
}
function roundRow(r) {
  const c = roundCalc(r);
  const isN = (studentView.newIds || []).includes(r.id);
  const partial = r.mode === 'card' && c.holes < num(r.plan || 18);
  const bits = [c.sg18 ? `SG ${fmtSG(c.card.sg.total)}` : '', c.fir != null ? `FIR ${Math.round(c.fir)}%` : '', c.gir != null ? `GIR ${Math.round(c.gir)}%` : '', c.card ? (c.card.putts ? `${c.card.putts} putts` : '') : (num(r.putts) ? `${r.putts} putts` : '')].filter(Boolean).join(' · ');
  return `<a class="row" href="#/round/${esc(r.id)}">
    <div><b>${fmtDate(r.date)}</b> ${isN ? '<span class="badge new">New</span>' : ''}${partial ? ` <span class="badge">Thru ${c.holes}</span>` : ''}<div class="muted small">${esc([r.course, (r.mode === 'card' ? num(r.plan || 18) : c.holes) + ' holes', r.mode === 'card' ? 'Hole by hole' : '', byLabel(r)].filter(Boolean).join(' · '))}</div><div class="muted small">${esc(bits)}</div></div>
    <div class="row-score"><b>${esc(c.score || '–')}</b><span>${c.toPar != null ? signed(c.toPar) : ''}</span></div></a>`;
}

function studentFormView(sid) {
  if (S.mode !== 'coach') return '<section><p>Only the coach can edit students.</p></section>';
  const s = sid ? S.records[sid] : null;
  if (sid && !s) return '<section><p>Student not found.</p></section>';
  F = { kind: 'student', touched: false };
  const v = s || { name: '', level: 'Junior', handicap: '', phone: '', notes: '' };
  return `<section>
    <div class="student-head"><a href="${s ? '#/s/' + esc(s.id) : '#/'}" class="back" aria-label="Back">‹</a><div class="sh-title"><h1>${s ? 'Edit student' : 'New student'}</h1></div></div>
    <form class="card form" id="studentForm">
      <label class="field"><span>Name</span><input name="name" required value="${esc(v.name)}" placeholder="e.g. Adam Hakimi" autocomplete="off"></label>
      <div class="field"><span>Level</span><div class="seg">${['Junior', 'Adult'].map(l => `<label><input type="radio" name="level" value="${l}" ${v.level === l ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
      <label class="field"><span>Handicap <em>(optional)</em></span><input name="handicap" inputmode="decimal" value="${esc(v.handicap)}" placeholder="e.g. 18"></label>
      <label class="field"><span>Parent WhatsApp <em>(optional, for sharing)</em></span><input name="phone" type="tel" inputmode="tel" value="${esc(v.phone)}" placeholder="e.g. 012 345 6789"></label>
      <label class="field"><span>Notes <em>(only you and the parent see this)</em></span><textarea name="notes" rows="3" placeholder="Goals, clubs, what we are working on">${esc(v.notes)}</textarea></label>
      <button class="btn green" type="submit">Save student</button>
      ${s ? `<button class="btn danger-link" type="button" data-act="delStudent" data-id="${esc(s.id)}">Delete student</button>` : ''}
    </form>
  </section>`;
}

/* ----- practice session form ----- */
function sessionFormView(id, sidParam) {
  const isNewRec = id === 'new';
  const rec = isNewRec ? null : S.records[id];
  if (!isNewRec && (!rec || rec.deleted)) return '<section><p class="muted">Session not found.</p><a class="btn" href="#/">Back</a></section>';
  const sid = rec ? rec.studentId : sidParam;
  const s = S.records[sid];
  if (!s) return '<section><p class="muted">Student not found.</p><a class="btn" href="#/">Back</a></section>';
  if (!F || F.kind !== 'session' || F.id !== (rec ? rec.id : 'new') || F.studentId !== sid) {
    let results;
    if (rec) results = JSON.parse(JSON.stringify(rec.results || []));
    else {
      const last = sessionsOf(sid)[0];
      const ids = last ? (last.results || []).map(r => r.drillId).filter(drillById) : [];
      results = (ids.length ? ids.map(drillById) : DEFAULT_DRILLS).map(d => ({ drillId: d.id, name: d.name, cat: d.cat, made: 0, attempts: d.attempts }));
    }
    F = { kind: 'session', id: rec ? rec.id : 'new', studentId: sid, date: rec ? rec.date : today(), location: rec ? rec.location || '' : (sessionsOf(sid)[0] || {}).location || '',
      notes: rec ? rec.notes || '' : '', results, by: rec ? rec.by : myRole(), touched: false,
      readOnly: !!(rec && S.mode === 'family' && rec.by !== 'family') };
  }
  const ro = F.readOnly;
  const selected = new Set(F.results.map(r => r.drillId));
  const chips = CATS.map(c => {
    const ds = drills().filter(d => d.cat === c.id);
    return `<div class="chip-group"><span class="chip-cat">${c.name}</span>${ds.map(d => `<button type="button" class="chip ${selected.has(d.id) ? 'on' : ''}" data-act="toggleDrill" data-id="${esc(d.id)}" aria-pressed="${selected.has(d.id)}">${esc(d.name)}</button>`).join('')}</div>`;
  }).join('');
  return `<section class="form-page">
    <div class="student-head"><a href="#/s/${esc(sid)}?t=practice" class="back" aria-label="Back">‹</a><div class="sh-title"><h1>${rec ? 'Practice session' : 'New practice session'}</h1><div class="muted">${esc(s.name)}${rec ? ' · ' + esc(byLabel(rec)) : ''}</div></div></div>
    ${ro ? '<div class="banner soft"><div><b>Scored by your coach</b><span>You can view this session. Only the coach can change it.</span></div></div>' : ''}
    <div class="card form">
      <div class="two">
        <label class="field"><span>Date</span><input type="date" data-f="date" value="${esc(F.date)}" ${ro ? 'disabled' : ''}></label>
        <label class="field"><span>Location</span><input list="locs" data-f="location" value="${esc(F.location)}" placeholder="Driving range" ${ro ? 'disabled' : ''}></label>
      </div>
      <datalist id="locs">${LOCATIONS.map(l => `<option value="${esc(l)}">`).join('')}</datalist>
    </div>
    ${ro ? '' : `<details class="card picker" ${F.results.length ? '' : 'open'}><summary>Drills for this session <span class="muted">(${F.results.length} chosen)</span></summary>${chips}<p class="muted small">Add your own drills in Settings › Drills.</p></details>`}
    <div id="drillList">${drillCards()}</div>
    <div class="card form"><label class="field"><span>Notes & homework</span><textarea data-f="notes" rows="3" placeholder="What went well, what to practise at home" ${ro ? 'disabled' : ''}>${esc(F.notes)}</textarea></label></div>
    ${rec && !ro ? `<button class="btn danger-link" data-act="delRecord" data-id="${esc(rec.id)}">Delete session</button>` : ''}
    <div class="save-bar">
      <div class="live-score" id="liveScore">${liveScoreHtml()}</div>
      ${ro ? `<button class="btn" data-act="sendSummary" data-id="${esc(rec.id)}">WhatsApp</button>` : `<button class="btn" data-act="saveSession">Save</button>`}
    </div>
  </section>`;
}
function drillCards() {
  if (!F.results.length) return '<div class="empty small"><p class="muted">Choose at least one drill above.</p></div>';
  const ro = F.readOnly;
  return CATS.concat([{ id: '_other', name: 'Other' }]).map(c => {
    const items = F.results.map((r, i) => ({ r, i })).filter(x => (CATS.some(k => k.id === x.r.cat) ? x.r.cat : '_other') === c.id);
    if (!items.length) return '';
    return `<h3 class="cat-head">${esc(c.name)}</h3>` + items.map(({ r, i }) => {
      const d = drillById(r.drillId);
      const p = pct(r.made, r.attempts);
      return `<div class="drill" data-i="${i}">
        <div class="drill-top"><div><b>${esc(r.name)}</b>${d && d.how ? `<p class="muted small">${esc(d.how)}</p>` : ''}</div><span class="drill-pct" data-pct="${i}">${p == null ? '–' : Math.round(p) + '%'}</span></div>
        <div class="stepper">
          <button type="button" class="step" data-act="step" data-i="${i}" data-d="-1" aria-label="Minus one" ${ro ? 'disabled' : ''}>−</button>
          <input class="made" inputmode="numeric" pattern="[0-9]*" data-f="made" data-i="${i}" value="${r.made}" aria-label="${esc(r.name)} made" ${ro ? 'disabled' : ''}>
          <span class="of">of</span>
          <input class="att" inputmode="numeric" pattern="[0-9]*" data-f="attempts" data-i="${i}" value="${r.attempts}" aria-label="Attempts" ${ro ? 'disabled' : ''}>
          <button type="button" class="step plus" data-act="step" data-i="${i}" data-d="1" aria-label="Plus one" ${ro ? 'disabled' : ''}>+</button>
        </div>
        <div class="mini-track"><div class="mini-fill" data-bar="${i}" style="width:${p || 0}%"></div></div>
      </div>`;
    }).join('');
  }).join('');
}
function liveScoreHtml() {
  const sc = sessionScore(F);
  return sc == null ? '<span class="muted">Session score</span><b>–</b>' : `<span class="muted">Session score</span><b>${sc}</b><em>${grade(sc)}</em>`;
}
function refreshDrill(i) {
  const r = F.results[i]; const p = pct(r.made, r.attempts);
  const pe = $(`[data-pct="${i}"]`); if (pe) pe.textContent = p == null ? '–' : Math.round(p) + '%';
  const be = $(`[data-bar="${i}"]`); if (be) be.style.width = (p || 0) + '%';
  const ls = $('#liveScore'); if (ls) ls.innerHTML = liveScoreHtml();
}

/* ----- round form ----- */
function roundFormView(id, sidParam) {
  const isNewRec = id === 'new';
  const rec = isNewRec ? null : S.records[id];
  if (!isNewRec && (!rec || rec.deleted)) return '<section><p class="muted">Round not found.</p><a class="btn" href="#/">Back</a></section>';
  const sid = rec ? rec.studentId : sidParam;
  const s = S.records[sid];
  if (!s) return '<section><p class="muted">Student not found.</p><a class="btn" href="#/">Back</a></section>';
  if (!F || F.kind !== 'round' || F.id !== (rec ? rec.id : 'new') || F.studentId !== sid) {
    F = Object.assign({ kind: 'round', id: 'new', studentId: sid, date: today(), course: '', mode: 'card', plan: 18, start: 1, card: null,
      holes: 18, par: 72, score: '', fir: '', firOf: 14, gir: '', girOf: 18, putts: '', ud: '', udOf: '', penalties: '', notes: '', by: myRole() },
      rec ? JSON.parse(JSON.stringify(rec)) : {}, { kind: 'round', id: rec ? rec.id : 'new', touched: false, next: null, readOnly: !!(rec && S.mode === 'family' && rec.by !== 'family') });
    if (rec && rec.mode !== 'card') F.mode = 'quick';
    if (F.mode === 'card') { if (!F.card) F.card = makeCard(F.plan, F.start, F.course); F.cur = firstOpenHole(); }
  }
  const ro = F.readOnly, dis = ro ? 'disabled' : '';
  const canSwitch = !ro && !rec;
  const n = (f, label, ph) => `<label class="field"><span>${label}</span><input inputmode="numeric" pattern="[0-9]*" data-f="${f}" value="${esc(F[f])}" placeholder="${ph || ''}" ${dis}></label>`;
  const pair = (a, b, label, hint) => `<div class="field"><span>${label}</span><div class="pair"><input inputmode="numeric" pattern="[0-9]*" data-f="${a}" value="${esc(F[a])}" placeholder="hit" aria-label="${label} hit" ${dis}><span>of</span><input inputmode="numeric" pattern="[0-9]*" data-f="${b}" value="${esc(F[b])}" aria-label="${label} chances" ${dis}></div>${hint ? `<small class="muted">${hint}</small>` : ''}</div>`;
  const locked = F.mode === 'card' && cardProgress();
  const setup = F.mode === 'card' ? `
      <div class="field"><span>Holes</span><div class="seg">${[9, 18].map(h => `<label><input type="radio" name="plan" data-f="plan" value="${h}" ${num(F.plan) === h ? 'checked' : ''} ${dis || (locked ? 'disabled' : '')}><span>${h} holes</span></label>`).join('')}</div></div>
      ${num(F.plan) === 9 ? `<div class="field"><span>Start on</span><div class="seg">${[1, 10].map(h => `<label><input type="radio" name="start" data-f="start" value="${h}" ${num(F.start) === h ? 'checked' : ''} ${dis || (locked ? 'disabled' : '')}><span>Hole ${h}</span></label>`).join('')}</div></div>` : ''}
      ${!ro && !locked ? '<p class="muted small">Tip: type the course name first — pars and lengths from your last round there fill in by themselves.</p>' : ''}` : `
      <div class="field"><span>Holes</span><div class="seg">${[9, 18].map(h => `<label><input type="radio" name="holes" data-f="holes" value="${h}" ${num(F.holes) === h ? 'checked' : ''} ${dis}><span>${h} holes</span></label>`).join('')}</div></div>
      <div class="two">${n('par', 'Par', '72')}${n('score', 'Score', 'strokes')}</div>
      ${pair('fir', 'firOf', 'Fairways hit', 'Tee shots on par 4 and par 5 holes')}
      ${pair('gir', 'girOf', 'Greens in regulation', 'On the green in par minus 2 strokes')}
      <div class="two">${n('putts', 'Total putts', '')}${n('penalties', 'Penalty strokes', '0')}</div>
      ${pair('ud', 'udOf', 'Up & down', 'Missed greens where par was still made')}`;
  return `<section class="form-page">
    <div class="student-head"><a href="#/s/${esc(sid)}?t=rounds" class="back" aria-label="Back">‹</a><div class="sh-title"><h1>${rec ? 'Round' : 'New round'}</h1><div class="muted">${esc(s.name)}${rec ? ' · ' + esc(byLabel(rec)) : ''}</div></div></div>
    ${ro ? '<div class="banner soft"><div><b>Logged by your coach</b><span>Only the coach can change it.</span></div></div>' : ''}
    <div class="card form">
      ${canSwitch ? `<div class="field"><span>How to score it</span><div class="seg">${[['card', 'Hole by hole'], ['quick', 'Totals only']].map(([v, l]) => `<label><input type="radio" name="mode" data-f="mode" value="${v}" ${F.mode === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div><small class="muted">${F.mode === 'card' ? 'Every shot: where it finished and how far from the hole. Gives strokes gained.' : 'Just the round totals. Quick, but no strokes gained.'}</small></div>` : ''}
      <div class="two">
        <label class="field"><span>Date</span><input type="date" data-f="date" value="${esc(F.date)}" ${dis}></label>
        <label class="field"><span>Course</span><input data-f="course" value="${esc(F.course)}" placeholder="e.g. KGPA" ${dis}></label>
      </div>
      ${setup}
    </div>
    ${F.mode === 'card' ? `<div id="cardArea">${cardAreaHtml()}</div>` : ''}
    <div class="card form"><label class="field"><span>Notes</span><textarea data-f="notes" rows="3" placeholder="Best moments, what cost shots" ${dis}>${esc(F.notes)}</textarea></label></div>
    ${rec && S.mode === 'coach' ? `<a class="btn ghost-dark full" target="_blank" rel="noopener" href="${esc(waUrl(roundSummaryText(rec), s.phone))}">Send round on WhatsApp</a>` : ''}
    ${rec && !ro ? `<button class="btn danger-link" data-act="delRecord" data-id="${esc(rec.id)}">Delete round</button>` : ''}
    <div class="save-bar"><div class="live-score" id="liveRound">${liveRoundHtml()}</div>${ro ? '' : F.mode === 'card' ? '<button class="btn" data-act="finishRound">Done</button>' : '<button class="btn" data-act="saveRound">Save</button>'}</div>
  </section>`;
}
function liveRoundHtml() {
  if (F.mode === 'card') {
    const c = cardSummary(F);
    return `<span class="muted">${c.holes ? 'Thru ' + c.holes : 'To par'}</span><b>${c.holes ? signed(c.score - c.par) : '–'}</b><em>${c.sg ? 'SG ' + fmtSG(c.sg.total) : ''}</em>`;
  }
  const c = roundCalc(F);
  return `<span class="muted">To par</span><b>${c.toPar != null ? signed(c.toPar) : '–'}</b><em>${[c.fir != null ? 'FIR ' + Math.round(c.fir) + '%' : '', c.gir != null ? 'GIR ' + Math.round(c.gir) + '%' : ''].filter(Boolean).join(' · ')}</em>`;
}
function offerRoundSummary(rec) {
  const s = S.records[rec.studentId], c = roundCalc(rec);
  openModal(`<h2>Round saved · ${c.score || '–'} <small class="muted">${c.toPar != null ? signed(c.toPar) : ''}</small></h2>
    ${c.card && c.card.sg ? `<p class="muted small">Strokes gained ${benchVs()}</p>` + sgBars(c.card.sg) : ''}
    <p class="muted">${syncConfigured() ? `${esc(s.name)}'s parent link is already updated.` : 'Send the round to the parent?'}</p>
    <a class="btn green full" target="_blank" rel="noopener" href="${esc(waUrl(roundSummaryText(rec), s.phone))}" data-act="close">Send round on WhatsApp</a>
    <button class="btn link full" data-act="close">Done</button>`);
}

/* ----- settings ----- */
function settingsView() {
  if (S.mode === null) return welcomeView();
  const drillList = CATS.map(c => `<h3 class="cat-head">${c.name}</h3>` + drills().filter(d => d.cat === c.id).map(d => `<div class="row static"><div><b>${esc(d.name)}</b> <span class="muted small">· ${d.attempts} balls</span><div class="muted small">${esc(d.how || '')}</div></div>${d.type === 'drill' && S.mode === 'coach' ? `<button class="icon-btn" data-act="delDrill" data-id="${esc(d.id)}" aria-label="Delete drill">✕</button>` : ''}</div>`).join('')).join('');
  let syncCard;
  if (S.mode === 'coach') {
    syncCard = S.coach.api ? `
      <div class="card"><h2>Cloud sync <span class="badge ok">On</span></h2>
        <p class="muted">Last sync: ${ago(S.coach.lastSync)}${S.coach.error ? ` · <span class="down">${esc(S.coach.error)}</span>` : ''}</p>
        <div class="row-btns"><button class="btn" data-act="sync">Sync now</button><button class="btn ghost-dark" data-act="coachLink">Use on another phone</button></div>
        <button class="btn danger-link" data-act="disconnect">Turn off sync on this phone</button>
      </div>` : `
      <div class="card"><h2>Cloud sync <span class="badge">Off</span></h2>
        <p>Turn this on so parents can open a link and see their child's scores update after every session — and you see the practice they log at home.</p>
        <ol class="steps">
          <li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a> and sign in. On a phone, turn on <b>Desktop site</b> (Chrome menu ⋮) or <b>Request Desktop Website</b> (Safari aA). Make a <b>New project</b>.</li>
          <li>Delete the code that is there and paste the code from <a href="backend/Code.gs" target="_blank" rel="noopener">this file</a> <button class="link" data-act="copyCode">(copy code)</button>. Tap Save 💾.</li>
          <li><b>Deploy › New deployment</b> › ⚙ › <b>Web app</b>. Execute as: <b>Me</b>. Who has access: <b>Anyone</b>. Deploy › Authorize › Advanced › Go to project › Allow.</li>
          <li>Copy the <b>Web app URL</b> (ends with <code>/exec</code>) and paste it below. A Google Sheet called “MIY Practice Data” is made in your Drive for the data.</li>
        </ol>
        <label class="field"><span>Web app URL</span><input id="apiUrl" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
        <button class="btn green" data-act="connect">Connect</button>
        <p class="muted small">Your data stays in your own Google account. Parents only see their own child.</p>
      </div>`;
  } else {
    syncCard = `<div class="card"><h2>Linked golfers</h2>
      ${S.links.map(l => { const s = S.records[l.studentId] || {}; return `<div class="row static"><div><b>${esc(s.name || l.name)}</b><div class="muted small">Updated ${ago(l.lastSync)}${l.error ? ' · ' + esc(l.error) : ''}</div></div><button class="icon-btn" data-act="unlink" data-id="${esc(l.studentId)}" aria-label="Remove">✕</button></div>`; }).join('')}
      <label class="field"><span>Add another child — paste the link from the coach</span><input id="pasteLink" placeholder="https://miygolf.github.io/practice/?join=…"></label>
      <div class="row-btns"><button class="btn" data-act="joinPaste">Add</button><button class="btn ghost-dark" data-act="sync">Refresh now</button></div>
    </div>`;
  }
  return `<section>
    <div class="student-head"><a href="#/" class="back" aria-label="Back">‹</a><div class="sh-title"><h1>Settings</h1></div></div>
    ${S.mode === 'coach' ? `<div class="card form"><label class="field"><span>Coach name (used in messages to parents)</span><input id="coachName" value="${esc(S.coachName)}"></label></div>` : ''}
    ${syncCard}
    <div class="card"><h2>Drills & scoring</h2>
      <p class="muted small">Each drill is scored as balls made out of balls hit. A session score is the average of its drills, out of 100: ${GRADES.slice().reverse().map(g => `${g.min}+ ${g.label}`).join(' · ')}.</p>
      ${drillList}
      ${S.mode === 'coach' ? `<form id="drillForm" class="form add-drill"><h3>Add your own drill</h3>
        <label class="field"><span>Name</span><input name="name" required placeholder="e.g. Gate putting 1.5 m"></label>
        <div class="two"><label class="field"><span>Skill</span><select name="cat">${CATS.map(c => `<option value="${c.id}">${c.name}</option>`).join('')}</select></label>
        <label class="field"><span>Balls</span><input name="attempts" inputmode="numeric" value="10" required></label></div>
        <label class="field"><span>How to score it</span><input name="how" placeholder="What counts as a make"></label>
        <button class="btn" type="submit">Add drill</button></form>` : ''}
    </div>
    <div class="card"><h2>Distances</h2>
      <p class="muted small">Used when scoring rounds hole by hole. Only changes this phone.</p>
      <div class="seg">${[['m', 'Metres'], ['yd', 'Yards & feet']].map(([v, l]) => `<label><input type="radio" name="units" value="${v}" ${(S.units || 'm') === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    </div>
    <div class="card"><h2>Strokes gained</h2>
      <p class="muted small">Who your hole-by-hole rounds are compared with. Only changes this phone.</p>
      ${benchSwitch()}
    </div>
    <div class="card"><h2>Backup</h2>
      <p class="muted small">Save a copy of all data on this phone, or load one back.</p>
      <div class="row-btns"><button class="btn ghost-dark" data-act="export">Export backup</button><label class="btn ghost-dark file-btn">Import<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>
    </div>
    <div class="card"><h2>This phone</h2>
      <p class="muted small">Mode: ${S.mode === 'coach' ? 'Coach' : 'Parent / student'} · App ${VERSION}</p>
      <button class="btn danger-link" data-act="reset">Reset this phone</button>
    </div>
  </section>`;
}

/* ---------------- charts (SVG) ---------------- */
function drawCharts() {
  document.querySelectorAll('.chart[data-chart]').forEach(el => {
    const sid = el.dataset.sid;
    if (el.dataset.chart === 'practice') {
      const pts = practiceStats(sid).scored.slice(0, 20).reverse().map(x => ({ v: x.score, date: x.s.date, tip: `${fmtDate(x.s.date)} · <b>${x.score}</b> ${grade(x.score)}` }));
      lineChart(el, pts, { min: 0, max: 100, ticks: [0, 25, 50, 75, 100], fmt: v => v });
    } else {
      const isSG = el.dataset.chart === 'sg';
      const pts = roundsOf(sid).slice(0, 20).reverse().map(r => ({ r, c: roundCalc(r) })).filter(x => isSG ? x.c.sg18 : x.c.toPar != null)
        .map(x => isSG
          ? ({ v: Math.round(x.c.sg18.total * 10) / 10, date: x.r.date, tip: `${fmtDate(x.r.date)} · <b>${fmtSG(x.c.sg18.total)}</b> per 18${x.r.course ? ' · ' + esc(x.r.course) : ''}` })
          : ({ v: x.c.toPar, date: x.r.date, tip: `${fmtDate(x.r.date)} · <b>${esc(x.c.score)}</b> (${signed(x.c.toPar)}) · ${x.c.holes} holes${x.r.course ? ' · ' + esc(x.r.course) : ''}` }));
      if (!pts.length) { el.innerHTML = '<p class="muted small">Add score and par to see this chart.</p>'; return; }
      let lo = Math.min(0, ...pts.map(p => p.v)), hi = Math.max(0, ...pts.map(p => p.v), isSG ? 0 : 1);
      if (hi === lo) hi = lo + 1;
      const step = niceStep((hi - lo) / 4);
      lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
      const ticks = []; for (let t = lo; t <= hi + 1e-9; t += step) ticks.push(t);
      lineChart(el, pts, { min: lo, max: hi, ticks, fmt: isSG ? (v => fmtSG(v, Math.abs(v) < 10 && v % 1 ? 1 : 0)) : signed });
    }
  });
}
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1))));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
function lineChart(el, pts, o) {
  const W = Math.max(el.clientWidth, 260), H = 200, L = 36, R = 18, T = 22, B = 26;
  const n = pts.length;
  const x = i => n === 1 ? L + (W - L - R) / 2 : L + i * (W - L - R) / (n - 1);
  const y = v => T + (o.max - v) / (o.max - o.min) * (H - T - B);
  const grid = o.ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="grid${t === 0 && o.min < 0 ? ' zero' : ''}"/><text x="${L - 8}" y="${y(t) + 4}" class="axis" text-anchor="end">${o.fmt(t)}</text>`).join('');
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const dots = pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="4" class="pt"/>`).join('');
  const last = pts[n - 1];
  const xl = n > 1 ? `<text x="${x(0)}" y="${H - 6}" class="axis" text-anchor="start">${fmtDate(pts[0].date, true)}</text><text x="${x(n - 1)}" y="${H - 6}" class="axis" text-anchor="end">${fmtDate(last.date, true)}</text>`
    : `<text x="${x(0)}" y="${H - 6}" class="axis" text-anchor="middle">${fmtDate(last.date, true)}</text>`;
  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart, ${n} points, latest ${o.fmt(last.v)}">
    ${grid}${xl}
    <path d="${d}" class="line"/>
    ${dots}
    <text x="${x(n - 1)}" y="${y(last.v) - 10}" class="lastlabel" text-anchor="${n > 1 ? 'end' : 'middle'}">${o.fmt(last.v)}</text>
    <line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>
    <circle class="hl" r="6" visibility="hidden"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="transparent" class="hit"/>
  </svg><div class="tip" hidden></div>`;
  const svg = el.querySelector('svg'), tip = el.querySelector('.tip'), cross = el.querySelector('.cross'), hl = el.querySelector('.hl');
  const show = e => {
    const r = svg.getBoundingClientRect();
    const px = e.clientX - r.left;
    let i = n === 1 ? 0 : Math.round((px - L) / ((W - L - R) / (n - 1)));
    i = Math.max(0, Math.min(n - 1, i));
    const cx = x(i), cy = y(pts[i].v);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    hl.setAttribute('cx', cx); hl.setAttribute('cy', cy); hl.setAttribute('visibility', 'visible');
    tip.innerHTML = pts[i].tip; tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(W - tw, cx - tw / 2)) + 'px';
    tip.style.top = Math.max(0, cy - 46) + 'px';
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); hl.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
}

/* ---------------- share & messages ---------------- */
function summaryText(rec) {
  const s = S.records[rec.studentId] || {};
  const st = practiceStats(rec.studentId);
  const sc = sessionScore(rec);
  const lines = [`⛳ MIY Golf — practice update for ${s.name}`, `${fmtDate(rec.date)}${rec.location ? ' · ' + rec.location : ''}`, '',
    `Session score: ${sc} / 100 (${grade(sc)})`];
  (rec.results || []).forEach(r => lines.push(`• ${r.name}: ${r.made}/${r.attempts}`));
  if (st.avg5 != null && st.scored.length > 1) lines.push('', `Average of last ${Math.min(5, st.scored.length)} sessions: ${st.avg5}` + (st.scored.length >= 8 && st.avg5 !== st.prevAvg5 ? ` (${st.avg5 > st.prevAvg5 ? '▲' : '▼'} ${Math.abs(st.avg5 - st.prevAvg5)})` : ''));
  if (rec.notes) lines.push('', 'Notes: ' + rec.notes);
  if (S.mode === 'coach' && S.coach.api && s.key) lines.push('', 'Full progress: ' + joinLinkFor(s));
  lines.push('', '— ' + (S.coachName || 'MIY Golf'));
  return lines.join('\n');
}
function waUrl(text, phone) {
  const n = waNumber(phone);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}
function shareStudent(sid) {
  const s = S.records[sid];
  const last = sessionsOf(sid)[0];
  if (!s.key) { s.key = randomKey(); put(s); }
  if (!S.coach.api) {
    openModal(`<h2>Share ${esc(s.name)}'s progress</h2>
      <p>To send a <b>live link</b> that updates after every session, turn on cloud sync first. It takes about 5 minutes and uses your own Google Sheet.</p>
      <a class="btn green full" href="#/settings" data-act="close">Set up cloud sync</a>
      ${last ? `<p class="muted small">Or send the latest result as a WhatsApp message now:</p><a class="btn ghost-dark full" target="_blank" rel="noopener" href="${esc(waUrl(summaryText(last), s.phone))}">Send latest result on WhatsApp</a>` : ''}
      <button class="btn link full" data-act="close">Close</button>`);
    return;
  }
  const link = joinLinkFor(s);
  const msg = `Hi! Here is ${s.name}'s golf practice tracker from MIY Golf.\n\nOpen the link to see practice scores and progress. Tap "Install" (Android) or Share › "Add to Home Screen" (iPhone) to keep it on your phone — it updates after every session. You can also log home practice there.\n\n${link}\n\n— ${S.coachName || 'MIY Golf'}`;
  openModal(`<h2>Share ${esc(s.name)}'s progress</h2>
    <p class="muted">Parents and the student open this link to see live scores and log home practice. Only ${esc(s.name)}'s data is shown.</p>
    <div class="linkbox" id="shareLink">${esc(link)}</div>
    <a class="btn green full" target="_blank" rel="noopener" href="${esc(waUrl(msg, s.phone))}">Send link on WhatsApp${s.phone ? ' to parent' : ''}</a>
    <div class="row-btns"><button class="btn ghost-dark" data-act="copy" data-text="${esc(link)}">Copy link</button>${navigator.share ? `<button class="btn ghost-dark" data-act="nativeShare" data-id="${esc(sid)}">More…</button>` : ''}</div>
    ${last ? `<a class="btn ghost-dark full" target="_blank" rel="noopener" href="${esc(waUrl(summaryText(last), s.phone))}">Send latest result (${fmtDate(last.date, true)})</a>` : ''}
    <details class="muted small"><summary>Stop an old link working</summary><p>Makes a new link for ${esc(s.name)}. Anyone with the old link stops getting updates.</p><button class="btn danger-link" data-act="rekey" data-id="${esc(sid)}">Make a new link</button></details>
    <button class="btn link full" data-act="close">Close</button>`);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(text.length > 500 ? 'Code copied' : 'Copied'); }
  catch (e) { prompt('Copy this:', text); }
}

/* ---------------- actions ---------------- */
const actions = {
  beCoach() { S.mode = 'coach'; save(); history.replaceState(null, '', appBase() + '#/'); render(); },
  async pasteClip() {
    try { const t = await navigator.clipboard.readText(); $('#pasteLink').value = t; } catch (e) { toast('Long-press the box and choose Paste'); }
  },
  joinPaste() {
    const token = tokenFromText($('#pasteLink').value);
    if (!token) { toast('That does not look like a link from the coach'); return; }
    const r = applyJoin(token);
    if (!r) { toast('That link is not complete. Ask your coach to send it again.'); return; }
    if (r.error) { toast(r.error); return; }
    if (r.family && isIOS && !isStandalone()) { location.href = appBase() + '?join=' + token + r.go; return; }
    location.hash = r.go; render(); syncAll();
  },
  install() { if (!deferredPrompt) return; deferredPrompt.prompt(); deferredPrompt.userChoice.finally(() => { deferredPrompt = null; render(false); }); },
  hideIos() { S.hideIosHint = true; save(); render(false); },
  sync() {
    if (!syncConfigured()) { location.hash = '#/settings'; return; }
    syncAll().then(() => { const e = syncError(); toast(e ? 'Sync problem: ' + e : 'Up to date'); });
  },
  share(el) { shareStudent(el.dataset.id); },
  close() { closeModal(); },
  copy(el) { copyText(el.dataset.text); },
  nativeShare(el) {
    const s = S.records[el.dataset.id];
    navigator.share({ title: `${s.name} — MIY Golf Practice`, text: `${s.name}'s golf practice tracker from MIY Golf`, url: joinLinkFor(s) }).catch(() => {});
  },
  rekey(el) {
    const s = S.records[el.dataset.id];
    if (!confirm(`Make a new link for ${s.name}? The old link will stop working.`)) return;
    put(Object.assign({}, s, { key: randomKey() }));
    closeModal(); shareStudent(s.id);
  },
  toggleDrill(el) {
    const id = el.dataset.id, i = F.results.findIndex(r => r.drillId === id);
    if (i >= 0) F.results.splice(i, 1);
    else { const d = drillById(id); F.results.push({ drillId: d.id, name: d.name, cat: d.cat, made: 0, attempts: d.attempts }); }
    F.touched = true;
    el.classList.toggle('on', i < 0); el.setAttribute('aria-pressed', i < 0);
    $('#drillList').innerHTML = drillCards();
    $('.picker summary .muted').textContent = `(${F.results.length} chosen)`;
    $('#liveScore').innerHTML = liveScoreHtml();
  },
  step(el) {
    const i = +el.dataset.i, r = F.results[i];
    r.made = Math.max(0, Math.min(r.attempts, num(r.made) + +el.dataset.d));
    F.touched = true;
    $(`input[data-f="made"][data-i="${i}"]`).value = r.made;
    refreshDrill(i);
    if (navigator.vibrate) navigator.vibrate(8);
  },
  saveSession() {
    const results = F.results.filter(r => r.attempts > 0).map(r => ({ drillId: r.drillId, name: r.name, cat: r.cat, made: Math.min(num(r.made), num(r.attempts)), attempts: num(r.attempts) }));
    if (!results.length) { toast('Choose at least one drill'); return; }
    const old = F.id !== 'new' ? S.records[F.id] : null;
    const rec = Object.assign({}, old || {}, { id: old ? old.id : uid(), type: 'session', studentId: F.studentId, date: F.date || today(), location: F.location.trim(), notes: F.notes.trim(), results, by: old ? old.by : myRole() });
    rec.score = sessionScore(rec);
    put(rec);
    const sid = F.studentId; F = null;
    toast(`Saved · score ${rec.score} (${grade(rec.score)})`);
    location.hash = '#/s/' + sid;
    if (S.mode === 'coach' && !old) setTimeout(() => offerSummary(rec), 350);
  },
  saveRound() {
    if (!num(F.score)) { toast('Enter the score'); return; }
    const old = F.id !== 'new' ? S.records[F.id] : null;
    const fields = ['date', 'course', 'holes', 'par', 'score', 'fir', 'firOf', 'gir', 'girOf', 'putts', 'ud', 'udOf', 'penalties', 'notes'];
    const rec = Object.assign({}, old || {}, { id: old ? old.id : uid(), type: 'round', studentId: F.studentId, by: old ? old.by : myRole(), mode: 'quick' });
    fields.forEach(f => { rec[f] = typeof F[f] === 'string' ? F[f].trim() : F[f]; });
    put(rec);
    const sid = F.studentId; F = null;
    toast('Round saved');
    location.hash = '#/s/' + sid + '?t=rounds';
    if (S.mode === 'coach' && !old) setTimeout(() => offerRoundSummary(rec), 350);
  },
  goHole(el) { F.cur = +el.dataset.i; F.next = null; refreshCard(true); },
  bench(el) {
    S.bench = el.dataset.v === 'tour' ? 'tour' : 'hcp'; save();
    if ($('#cardArea')) refreshCard(); else render(false);
    toast('Comparing with ' + (bench() === 'tour' ? 'PGA Tour' : '8–16 handicap'));
  },
  holePar(el) { F.card[F.cur].par = +el.dataset.v; F.next = null; F.touched = true; persistCard(true); refreshCard(); },
  pickLie(el) {
    const d = $('#nextD'); if (d) F.next.d = d.value;
    F.next.lie = el.dataset.lie;
    $('#entry').innerHTML = entryHtml(F.card[F.cur]);
    const inp = $('#nextD'); if (inp) inp.focus();
  },
  addShot() {
    const h = F.card[F.cur], inp = $('#nextD');
    const v = num(inp ? inp.value : F.next.d);
    if (!(v > 0)) { toast('Enter how far the ball is from the hole'); if (inp) inp.focus(); return; }
    const u = units();
    const d = F.next.lie === 'G' ? u.fromShort(v) : u.fromLong(v);
    if (F.next.pen) { const last = h.shots[h.shots.length - 1]; last.pen = (num(last.pen) || 0) + 1; }
    h.shots.push({ lie: F.next.lie, d: Math.round(d * 10) / 10 });
    F.next = null; F.touched = true;
    persistCard(true); refreshCard();
    const ni = $('#nextD'); if (ni) ni.focus();
  },
  holeOut() {
    const h = F.card[F.cur];
    if (!h.shots.length) { toast('Enter the hole length first'); return; }
    if (F.next && F.next.pen) { const last = h.shots[h.shots.length - 1]; last.pen = (num(last.pen) || 0) + 1; }
    h.holed = true; F.touched = true;
    persistCard(true);
    const x = holeInfo(h);
    toast(`Hole ${h.n}: ${x.score} · ${scoreName(x.score - x.par)}`);
    const nx = F.card.findIndex((y, i) => i > F.cur && !y.holed);
    if (nx >= 0) F.cur = nx;
    F.next = null;
    refreshCard(true);
  },
  undoShot() {
    const h = F.card[F.cur];
    if (h.holed) h.holed = false;
    else if (h.shots.length > 1) { h.shots.pop(); h.shots[h.shots.length - 1].pen = 0; }
    F.next = null; F.touched = true;
    persistCard(true); refreshCard();
  },
  finishRound() {
    if (!cardSummary(F).holes) { toast('Finish at least one hole first'); return; }
    persistCard(true);
    const rec = S.records[F.id], sid = F.studentId;
    F = null;
    location.hash = '#/s/' + sid + '?t=rounds';
    if (S.mode === 'coach') setTimeout(() => offerRoundSummary(rec), 350);
  },
  delRecord(el) {
    const r = S.records[el.dataset.id];
    if (!r || !confirm('Delete this? It is removed for the parent too.')) return;
    put(Object.assign({}, r, { deleted: true }));
    F = null;
    location.hash = '#/s/' + r.studentId + (r.type === 'round' ? '?t=rounds' : '?t=practice');
  },
  delStudent(el) {
    const s = S.records[el.dataset.id];
    if (!confirm(`Delete ${s.name}? Their parent link stops working.`)) return;
    put(Object.assign({}, s, { deleted: true }));
    F = null; location.hash = '#/';
  },
  delDrill(el) {
    const d = S.records[el.dataset.id];
    if (!confirm(`Delete the drill "${d.name}"? Past scores stay.`)) return;
    put(Object.assign({}, d, { deleted: true })); render(false);
  },
  copyCode() {
    // Copy straight away inside the tap (iPhone blocks copying after a download).
    if (backendCode) { copyText(backendCode); return; }
    window.open('backend/Code.gs', '_blank');
    toast('Long-press the code › Select all › Copy');
  },
  async connect() {
    const url = ($('#apiUrl').value || '').trim();
    if (!/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec$/.test(url)) { toast('Paste the Web app URL that ends with /exec'); return; }
    const key = S.coach.key || randomKey();
    const btn = $('[data-act="connect"]'); btn.disabled = true; btn.textContent = 'Connecting…';
    try {
      const r = await callApi(url, { action: 'claim', coachKey: key });
      if (!r.ok) throw new Error(r.error);
      S.coach = { api: url, key, cursor: 0, lastSync: 0, error: '' };
      all('student').forEach(s => { if (!s.key) { s.key = randomKey(); s.updatedAt = Date.now(); } });
      Object.keys(S.records).forEach(id => { S.dirty[id] = 1; });
      save();
      await syncAll();
      toast(S.coach.error ? 'Connected, but: ' + S.coach.error : 'Cloud sync is on');
      render(false);
    } catch (e) {
      toast(e.message === 'Failed to fetch' ? 'Could not reach that URL. Check "Who has access: Anyone".' : e.message);
      btn.disabled = false; btn.textContent = 'Connect';
    }
  },
  coachLink() {
    const link = coachDeviceLink();
    openModal(`<h2>Use on another phone or tablet</h2>
      <p>Open this link on your other device to see and edit all students there. <b>Keep it private</b> — it gives full coach access.</p>
      <div class="linkbox">${esc(link)}</div>
      <button class="btn green full" data-act="copy" data-text="${esc(link)}">Copy link</button>
      <button class="btn link full" data-act="close">Close</button>`);
  },
  disconnect() {
    if (!confirm('Turn off sync on this phone? Your data stays on this phone and in the Google Sheet.')) return;
    S.coach = { api: '', key: S.coach.key, cursor: 0, lastSync: 0, error: '' }; save(); render(false);
  },
  unlink(el) {
    if (!confirm('Remove this golfer from this phone?')) return;
    const sid = el.dataset.id;
    S.links = S.links.filter(l => l.studentId !== sid);
    Object.values(S.records).forEach(r => { if (r.id === sid || r.studentId === sid) { delete S.records[r.id]; delete S.dirty[r.id]; } });
    if (!S.links.length) S.mode = null;
    save(); location.hash = '#/'; render();
  },
  export() {
    const data = { app: 'miy-practice', version: VERSION, exportedAt: new Date().toISOString(), records: Object.values(S.records) };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = `miy-practice-backup-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
  },
  reset() {
    if (!confirm('Remove all MIY Practice data from this phone? Data in the Google Sheet is kept.')) return;
    localStorage.removeItem(LS_KEY);
    location.href = appBase();
  }
};

function offerSummary(rec) {
  const s = S.records[rec.studentId];
  openModal(`<h2>Saved · ${rec.score} <small class="muted">${grade(rec.score)}</small></h2>
    <p class="muted">${syncConfigured() ? `${esc(s.name)}'s parent link is already updated.` : 'Send the result to the parent?'}</p>
    <a class="btn green full" target="_blank" rel="noopener" href="${esc(waUrl(summaryText(rec), s.phone))}" data-act="close">Send result on WhatsApp</a>
    <button class="btn link full" data-act="close">Done</button>`);
}

/* ---------------- events ---------------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && actions[el.dataset.act]) {
    if (el.tagName === 'BUTTON') e.preventDefault();
    actions[el.dataset.act](el, e);
    return;
  }
  if (e.target.id === 'modal') closeModal();
});
document.addEventListener('input', e => onField(e.target));
function onField(el) {
  if (el.id === 'search') {
    homeView.q = el.value;
    const qv = el.value.toLowerCase();
    $('#studentList').innerHTML = students().filter(s => (s.name || '').toLowerCase().includes(qv)).map(studentCard).join('');
    return;
  }
  if (el.id === 'coachName') { S.coachName = el.value; save(); return; }
  if (F && F.kind === 'round' && F.mode === 'card') {
    if (el.id === 'nextD') { F.next.d = el.value; return; }
    if (el.id === 'nextPen') { F.next.pen = el.checked; return; }
    if (el.id === 'holeLen') {
      const h = F.card[F.cur], v = num(el.value);
      h.len = v > 0 ? Math.round(units().fromLong(v)) : null;
      if (h.len) { if (!h.shots.length) h.shots = [{ lie: 'T', d: h.len }]; else if (h.shots[0].lie === 'T') h.shots[0].d = h.len; }
      else if (h.shots.length === 1 && !h.holed) h.shots = [];
      F.touched = true;
      $('#shotList').innerHTML = shotListHtml(h);
      if (!F.next || h.shots.length <= 1) { F.next = { hole: F.cur, lie: defaultLie(h), d: F.next ? F.next.d : '', pen: false }; $('#entry').innerHTML = entryHtml(h); }
      persistCard();
      return;
    }
  }
  if (!F || !el.dataset.f) return;
  F.touched = true;
  const f = el.dataset.f;
  if (el.dataset.i != null) {
    const i = +el.dataset.i, r = F.results[i];
    r[f] = el.value === '' ? 0 : Math.max(0, Math.floor(num(el.value)));
    if (f === 'attempts' && r.made > r.attempts) { r.made = r.attempts; $(`input[data-f="made"][data-i="${i}"]`).value = r.made; }
    refreshDrill(i);
    return;
  }
  F[f] = el.value;
  if (F.kind === 'round' && (f === 'mode' || f === 'plan' || f === 'start')) {
    if (f !== 'mode') F[f] = num(el.value);
    if (F.mode === 'card' && (f !== 'mode' || !F.card)) { F.card = makeCard(num(F.plan), num(F.start), F.course); F.cur = 0; F.next = null; }
    render(false);
    return;
  }
  if (F.kind === 'round' && F.mode === 'card') {
    if (f === 'course' && !cardProgress()) {
      const key = el.value.trim().toLowerCase();
      if (key && key !== F.loadedFrom) {
        const fresh = makeCard(num(F.plan), num(F.start), el.value);
        if (fresh.some(h => h.len)) { F.card = fresh; F.loadedFrom = key; F.cur = 0; F.next = null; refreshCard(); toast('Pars & lengths loaded from the last round here'); }
      }
    }
    if (F.id !== 'new') persistCard();
    return;
  }
  if (F.kind === 'round') {
    if (f === 'holes') {
      const h = num(el.value);
      F.holes = h;
      const set = (k, v18, v9) => { F[k] = h === 9 ? v9 : v18; const inp = $(`input[data-f="${k}"]`); if (inp) inp.value = F[k]; };
      if ([72, 71, 70, 36, 35, 34, ''].includes(num(F.par) || '')) set('par', 72, 36);
      if ([14, 7, ''].includes(num(F.firOf) || '')) set('firOf', 14, 7);
      if ([18, 9, ''].includes(num(F.girOf) || '')) set('girOf', 18, 9);
    }
    $('#liveRound').innerHTML = liveRoundHtml();
  }
}
document.addEventListener('focusin', e => { if (e.target.matches('.made, .att')) e.target.select(); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'nextD') { e.preventDefault(); actions.addShot(); } });
document.addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target, fd = new FormData(form);
  if (form.id === 'studentForm') {
    const { parts } = parseRoute();
    const old = parts[0] === 's' ? S.records[parts[1]] : null;
    const name = String(fd.get('name') || '').trim();
    if (!name) return;
    const rec = Object.assign({}, old || {}, { id: old ? old.id : uid(), type: 'student', name, level: fd.get('level') || 'Junior',
      handicap: String(fd.get('handicap') || '').trim(), phone: String(fd.get('phone') || '').trim(), notes: String(fd.get('notes') || '').trim(), key: (old && old.key) || randomKey() });
    put(rec); F = null;
    toast(old ? 'Saved' : 'Student added');
    location.hash = '#/s/' + rec.id;
  }
  if (form.id === 'drillForm') {
    const att = Math.max(1, Math.floor(num(fd.get('attempts'))));
    put({ id: 'c-' + uid(), type: 'drill', studentId: '', name: String(fd.get('name')).trim(), cat: fd.get('cat'), attempts: att, how: String(fd.get('how') || '').trim() });
    toast('Drill added'); render(false);
  }
});
document.addEventListener('change', e => {
  if (e.target.type === 'radio' && e.target.dataset.f) { onField(e.target); return; }
  if (e.target.id === 'nextPen') { onField(e.target); return; }
  if (e.target.name === 'units') { S.units = e.target.value; save(); toast('Distances in ' + (S.units === 'yd' ? 'yards & feet' : 'metres')); return; }
  if (e.target.id !== 'importFile' || !e.target.files[0]) return;
  e.target.files[0].text().then(t => {
    const data = JSON.parse(t);
    if (!data || !Array.isArray(data.records)) throw new Error('bad');
    let n = 0;
    data.records.forEach(r => {
      if (!r || !r.id || !r.type) return;
      const local = S.records[r.id];
      if (!local || (r.updatedAt || 0) > (local.updatedAt || 0)) { S.records[r.id] = r; S.dirty[r.id] = 1; n++; }
    });
    save(); queueSync(); toast(`Imported ${n} item${n === 1 ? '' : 's'}`); render(false);
  }).catch(() => toast('That file is not an MIY Practice backup'));
});
window.addEventListener('hashchange', () => { closeModal(); render(); });
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; render(false); });
window.addEventListener('appinstalled', () => { deferredPrompt = null; toast('App installed'); });
window.addEventListener('online', () => { online = true; syncAll(); });
window.addEventListener('offline', () => { online = false; updateTop(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncAll(); });
setInterval(() => { if (document.visibilityState === 'visible') syncAll(); else updateTop(); }, 60000);
let resizeT; window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(drawCharts, 150); });

/* ---------------- start ---------------- */
(function start() {
  const token = new URLSearchParams(location.search).get('join');
  if (token) {
    const r = applyJoin(token);
    if (r && r.error) toast(r.error);
    if (r && r.coach) { history.replaceState(null, '', appBase() + '#/'); toast('Coach access added to this phone'); }
    else if (r && r.go && (!location.hash || location.hash === '#' || location.hash === '#/')) location.hash = r.go;
  }
  render();
  syncAll();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
