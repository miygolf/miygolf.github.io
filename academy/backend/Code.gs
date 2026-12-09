// RIISE Academy - cloud sync backend (Google Apps Script + Google Sheet)
// For an academy with several coaches: the head coach sees everyone, each coach sees only their own students.
// Setup: academy/SETUP.md. Paste ALL of this into a new project at script.google.com,
// Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone,
// then paste the Web app URL (ends with /exec) in the app: Settings > Cloud sync > Connect.
// A Google Sheet "RIISE Academy Data" is made in your Drive for the data (tab "records").
// To update this code later: Deploy > Manage deployments > Edit > Version: New version.
var SHEET_NAME = 'records';
var HEADERS = ['id', 'type', 'studentId', 'coachId', 'updatedAt', 'seq', 'deleted', 'json'];
var SEQ_COL = 6; // column number of "seq"
var STUDENT_TYPES = { session: true, round: true };
var SHARED_TYPES = { drill: true, coach: true, academy: true }; // every coach can read these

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
  if (!req.action || req.action === 'ping') return { ok: true, app: 'miy-academy', version: 1 };
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    if (req.action === 'claim') return claim_(req);
    if (req.action === 'setCoachKey') return setCoachKey_(req);
    if (req.action === 'removeCoach') return removeCoach_(req);
    if (req.action === 'sync') return sync_(req);
    return { ok: false, error: 'Unknown action' };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  } finally {
    lock.releaseLock();
  }
}

function validId_(v) {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(v);
}

function isAdmin_(req) {
  var key = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  return !!(key && req.adminKey && String(req.adminKey) === key);
}

// The first head coach device to connect sets the admin key. Later devices must use the same key.
function claim_(req) {
  var props = PropertiesService.getScriptProperties();
  var current = props.getProperty('ADMIN_KEY');
  if (!req.adminKey || String(req.adminKey).length < 16) return { ok: false, error: 'Head coach key too short' };
  if (!validId_(req.adminId)) return { ok: false, error: 'Missing head coach id' };
  if (!current) {
    props.setProperty('ADMIN_KEY', String(req.adminKey));
    props.setProperty('ADMIN_ID', String(req.adminId));
    sheet_(); // make the Sheet now so it shows up in Drive straight away
    return { ok: true, claimed: true };
  }
  if (current === String(req.adminKey)) return { ok: true, claimed: false };
  return { ok: false, error: 'This academy already has a head coach. Use the head coach link from your first phone.' };
}

// Head coach makes (or replaces) a coach's invite key. A replaced key stops working at once.
function setCoachKey_(req) {
  if (!isAdmin_(req)) return { ok: false, error: 'Only the head coach can do this.' };
  if (!validId_(req.coachId)) return { ok: false, error: 'Missing coach id' };
  if (!req.coachKey || String(req.coachKey).length < 16) return { ok: false, error: 'Coach key too short' };
  PropertiesService.getScriptProperties().setProperty('CK_' + req.coachId, String(req.coachKey));
  return { ok: true };
}

function removeCoach_(req) {
  if (!isAdmin_(req)) return { ok: false, error: 'Only the head coach can do this.' };
  if (!validId_(req.coachId)) return { ok: false, error: 'Missing coach id' };
  PropertiesService.getScriptProperties().deleteProperty('CK_' + req.coachId);
  return { ok: true };
}

// The Sheet this script is attached to, or one it made itself in the owner's Drive.
function spreadsheet_() {
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (err) { ss = null; }
  if (ss) return ss;
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (err) { id = null; } // deleted: make a new one
  }
  ss = SpreadsheetApp.create('RIISE Academy Data');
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
  if (last < 2) return { rows: [], seqCol: [] };
  var values = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  var rows = [], seqCol = [];
  for (var i = 0; i < values.length; i++) {
    var v = values[i];
    seqCol.push([v[SEQ_COL - 1]]);
    if (!v[0]) continue;
    rows.push({ row: i + 2, id: String(v[0]), type: String(v[1]), studentId: String(v[2]), coachId: String(v[3]),
      updatedAt: Number(v[4]) || 0, seq: Number(v[5]) || 0, deleted: v[6] === true || v[6] === 'TRUE', json: String(v[7]) });
  }
  return { rows: rows, seqCol: seqCol };
}

function parse_(json) {
  try { return JSON.parse(json) || {}; } catch (err) { return {}; }
}

function sync_(req) {
  var props = PropertiesService.getScriptProperties();
  var sh = sheet_();
  var data = readAll_(sh);
  var rows = data.rows;
  var byId = {};
  rows.forEach(function (r) { byId[r.id] = r; });

  // Who is asking?
  var role = null, coachId = null, studentId = null;
  if (isAdmin_(req)) {
    role = 'admin'; coachId = props.getProperty('ADMIN_ID');
  } else if (validId_(req.coachId) && req.coachKey) {
    var ck = props.getProperty('CK_' + req.coachId);
    if (ck && ck === String(req.coachKey)) { role = 'coach'; coachId = String(req.coachId); }
    else return { ok: false, removed: true, error: 'This coach link no longer works. Ask your head coach for a new one.' };
  } else if (req.studentId && req.studentKey) {
    var s = byId[String(req.studentId)];
    if (s && s.type === 'student' && !s.deleted) {
      var sj = parse_(s.json);
      if (sj.key && sj.key === String(req.studentKey)) { role = 'family'; studentId = s.id; }
    }
  }
  if (!role) return { ok: false, error: 'Not allowed. The link may be old or the student was removed.' };

  function ownsStudent(sid) {
    var st = byId[String(sid)];
    return !!(st && st.type === 'student' && st.coachId === coachId);
  }

  var seq = Number(props.getProperty('SEQ') || '0');
  var appends = [];
  var accepted = [];
  var restamped = false;
  // Students first, so a coach's new student is known before its sessions.
  var push = (req.push || []).slice(0, 500).sort(function (a, b) {
    return (a && a.type === 'student' ? 0 : 1) - (b && b.type === 'student' ? 0 : 1);
  });
  push.forEach(function (rec) {
    if (!rec || !rec.id || !rec.type) return;
    var id = String(rec.id);
    var existing = byId[id];
    if (existing && existing.type !== String(rec.type)) return;
    if (role === 'family') {
      if (!STUDENT_TYPES[rec.type] || String(rec.studentId) !== studentId) return;
      if (existing && existing.studentId !== studentId) return;
      if (existing && parse_(existing.json).by !== 'family') return; // parents only change what they logged
      rec.by = 'family';
    } else if (role === 'coach') {
      if (rec.type === 'student') {
        if (String(rec.coachId) !== coachId) return;
        if (existing && existing.coachId !== coachId) return;
        rec.studentId = id;
      } else if (STUDENT_TYPES[rec.type]) {
        if (!ownsStudent(rec.studentId)) return;
        if (existing && !ownsStudent(existing.studentId)) return;
      } else {
        return; // drills, coaches and academy details: head coach only
      }
    }
    var updatedAt = Number(rec.updatedAt) || 0;
    if (existing && existing.updatedAt > updatedAt) { accepted.push(id); return; } // server copy is newer
    var recCoach = rec.type === 'student' ? String(rec.coachId || '') : '';
    var moved = existing && rec.type === 'student' && existing.coachId !== recCoach;
    seq++;
    var line = [id, String(rec.type), String(rec.studentId || ''), recCoach, updatedAt, seq, rec.deleted === true, JSON.stringify(rec)];
    if (existing) {
      sh.getRange(existing.row, 1, 1, HEADERS.length).setValues([line]);
      data.seqCol[existing.row - 2] = [seq]; // keep the copy used to rewrite the seq column in step
      existing.updatedAt = updatedAt; existing.seq = seq; existing.deleted = rec.deleted === true; existing.json = line[7];
      existing.studentId = line[2]; existing.coachId = recCoach;
    } else {
      var r = { row: -1, id: id, type: line[1], studentId: line[2], coachId: recCoach, updatedAt: updatedAt, seq: seq, deleted: rec.deleted === true, json: line[7] };
      appends.push(line); byId[id] = r; rows.push(r);
    }
    accepted.push(id);
    if (moved) {
      // A student moved to another coach: send all their history to the new coach on the next sync.
      rows.forEach(function (x) {
        if (x.studentId === id && STUDENT_TYPES[x.type]) {
          seq++; x.seq = seq;
          if (x.row > 0) { data.seqCol[x.row - 2] = [seq]; restamped = true; }
          else appends.forEach(function (a) { if (a[0] === x.id) a[5] = seq; });
        }
      });
    }
  });
  if (restamped) sh.getRange(2, SEQ_COL, data.seqCol.length, 1).setValues(data.seqCol);
  if (appends.length) {
    sh.getRange(sh.getLastRow() + 1, 1, appends.length, HEADERS.length).setValues(appends);
  }
  props.setProperty('SEQ', String(seq));

  var since = Number(req.since) || 0;
  var out = [];
  rows.forEach(function (r) {
    if (r.seq <= since) return;
    if (role === 'family') {
      var visible = (r.id === studentId) || (r.studentId === studentId && STUDENT_TYPES[r.type]) || r.type === 'drill' || r.type === 'academy';
      if (!visible) return;
    } else if (role === 'coach') {
      if (r.type === 'student' && r.coachId !== coachId) {
        out.push({ id: r.id, type: 'student', gone: true, updatedAt: r.updatedAt }); // tell the phone to drop it
        return;
      }
      if (STUDENT_TYPES[r.type] && !ownsStudent(r.studentId)) return;
      if (r.type !== 'student' && !STUDENT_TYPES[r.type] && !SHARED_TYPES[r.type]) return;
    }
    var rec = parse_(r.json);
    if (rec.id) out.push(rec);
  });
  return { ok: true, role: role, coachId: coachId, accepted: accepted, records: out, cursor: seq };
}
