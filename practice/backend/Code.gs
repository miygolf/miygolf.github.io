/**
 * MIY Golf Practice — cloud sync backend (Google Apps Script + Google Sheet)
 *
 * Setup (boleh buat dari phone) — tengok juga practice/SETUP.md:
 *  1. Buka script.google.com (Chrome: tick "Desktop site") > New project.
 *  2. Padam semua kod, paste SEMUA fail ni. Save.
 *  3. Deploy > New deployment > Type: Web app
 *       Execute as: Me
 *       Who has access: Anyone
 *     Klik Deploy, benarkan (Authorize) akaun Google anda.
 *  4. Copy "Web app URL" (hujung dia /exec) dan paste dalam app:
 *     Settings > Cloud sync > Connect.
 *
 * Google Sheet "MIY Practice Data" dibuat sendiri dalam Google Drive anda bila
 * app connect kali pertama (atau guna Sheet yang script ni attach, kalau buka
 * dari Extensions > Apps Script). Data dalam tab "records". Jangan ubah nama kolum.
 * Bila update kod ni nanti: Deploy > Manage deployments > Edit > Version: New version.
 */

var SHEET_NAME = 'records';
var HEADERS = ['id', 'type', 'studentId', 'updatedAt', 'seq', 'deleted', 'json'];
var STUDENT_TYPES = { session: true, round: true };

function doGet(e) {
  return respond_(handle_((e && e.parameter) || {}));
}

function doPost(e) {
  var req = {};
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { req = {}; }
  return respond_(handle_(req));
}

function respond_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(req) {
  if (!req.action || req.action === 'ping') return { ok: true, app: 'miy-practice', version: 1 };
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    if (req.action === 'claim') return claim_(req);
    if (req.action === 'sync') return sync_(req);
    return { ok: false, error: 'Unknown action' };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  } finally {
    lock.releaseLock();
  }
}

/** The first coach device to connect sets the coach key. Later devices must use the same key. */
function claim_(req) {
  var props = PropertiesService.getScriptProperties();
  var current = props.getProperty('COACH_KEY');
  if (!req.coachKey || String(req.coachKey).length < 16) return { ok: false, error: 'Coach key too short' };
  if (!current) {
    props.setProperty('COACH_KEY', String(req.coachKey));
    sheet_(); // make the Sheet now so it shows up in Drive straight away
    return { ok: true, claimed: true };
  }
  if (current === String(req.coachKey)) return { ok: true, claimed: false };
  return { ok: false, error: 'This sheet is already connected to another coach key. Use the coach device link from your first phone.' };
}

/** The Sheet this script is attached to, or one it made itself in the owner's Drive. */
function spreadsheet_() {
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (err) { ss = null; }
  if (ss) return ss;
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (err) { /* deleted: make a new one */ }
  }
  ss = SpreadsheetApp.create('MIY Practice Data');
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

function sheet_() {
  var ss = spreadsheet_();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function readAll_(sh) {
  var last = sh.getLastRow();
  if (last < 2) return [];
  var values = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var v = values[i];
    if (!v[0]) continue;
    rows.push({ row: i + 2, id: String(v[0]), type: String(v[1]), studentId: String(v[2]),
      updatedAt: Number(v[3]) || 0, seq: Number(v[4]) || 0, deleted: v[5] === true || v[5] === 'TRUE', json: String(v[6]) });
  }
  return rows;
}

function sync_(req) {
  var props = PropertiesService.getScriptProperties();
  var coachKey = props.getProperty('COACH_KEY');
  var sh = sheet_();
  var rows = readAll_(sh);
  var byId = {};
  rows.forEach(function (r) { byId[r.id] = r; });

  // Who is asking?
  var role = null, studentId = null;
  if (req.coachKey && coachKey && String(req.coachKey) === coachKey) {
    role = 'coach';
  } else if (req.studentId && req.studentKey) {
    var s = byId[String(req.studentId)];
    if (s && s.type === 'student' && !s.deleted) {
      var sj = {};
      try { sj = JSON.parse(s.json); } catch (err) {}
      if (sj.key && sj.key === String(req.studentKey)) { role = 'family'; studentId = s.id; }
    }
  }
  if (!role) return { ok: false, error: 'Not allowed. The link may be old or the student was removed.' };

  var seq = Number(props.getProperty('SEQ') || '0');
  var appends = [];
  var accepted = [];
  (req.push || []).slice(0, 500).forEach(function (rec) {
    if (!rec || !rec.id || !rec.type) return;
    var id = String(rec.id);
    var existing = byId[id];
    if (role === 'family') {
      if (!STUDENT_TYPES[rec.type] || String(rec.studentId) !== studentId) return;
      if (existing && (existing.studentId !== studentId || !STUDENT_TYPES[existing.type])) return;
      if (existing) { // parents can only change what they logged themselves
        var ej = {};
        try { ej = JSON.parse(existing.json); } catch (err) {}
        if (ej.by !== 'family') return;
      }
      rec.by = 'family';
    }
    var updatedAt = Number(rec.updatedAt) || 0;
    if (existing && existing.updatedAt > updatedAt) { accepted.push(id); return; } // server copy is newer
    seq++;
    var line = [id, String(rec.type), String(rec.studentId || ''), updatedAt, seq, rec.deleted === true, JSON.stringify(rec)];
    if (existing) {
      sh.getRange(existing.row, 1, 1, HEADERS.length).setValues([line]);
      existing.updatedAt = updatedAt; existing.seq = seq; existing.deleted = rec.deleted === true; existing.json = line[6];
      existing.type = line[1]; existing.studentId = line[2];
    } else {
      var r = { row: -1, id: id, type: line[1], studentId: line[2], updatedAt: updatedAt, seq: seq, deleted: rec.deleted === true, json: line[6] };
      appends.push(line); byId[id] = r; rows.push(r);
    }
    accepted.push(id);
  });
  if (appends.length) {
    sh.getRange(sh.getLastRow() + 1, 1, appends.length, HEADERS.length).setValues(appends);
  }
  props.setProperty('SEQ', String(seq));

  var since = Number(req.since) || 0;
  var out = [];
  rows.forEach(function (r) {
    if (r.seq <= since) return;
    if (role === 'family') {
      var visible = (r.id === studentId) || (r.studentId === studentId && STUDENT_TYPES[r.type]) || r.type === 'drill';
      if (!visible) return;
    }
    try { out.push(JSON.parse(r.json)); } catch (err) {}
  });
  return { ok: true, role: role, accepted: accepted, records: out, cursor: seq };
}
