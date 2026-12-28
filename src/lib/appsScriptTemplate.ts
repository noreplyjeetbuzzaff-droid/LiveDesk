export const APPS_SCRIPT_DRIVE_SHEETS_CODE = `// FormFlow — Google Sheets + Google Drive Auto-Sync (Apps Script Web App)
// Setup:
// 1. Open script.google.com bound to your Google Sheet (or paste your SPREADSHEET_ID below)
// 2. Replace Code.gs with this entire script
// 3. Deploy -> Manage deployments -> Edit (pencil) -> Version: New version -> Deploy
//    (Execute as: Me | Who has access: Anyone)
// 4. First time: authorize Google Drive & Sheets permissions when prompted.

const SPREADSHEET_ID = '1JMjS6-lqCVA8lwVuSo0PEebjyXmlYVd2Z6Bh4H8EJeo';
const DRIVE_FOLDER_NAME = 'FormFlow Images';

function getSpreadsheet_() {
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
  } catch (e) {}
  return SpreadsheetApp.openById(SPREADSHEET_ID);
}

function getOrCreateFolder_(folderName) {
  const safeName = String(folderName || DRIVE_FOLDER_NAME).trim().slice(0, 80) || DRIVE_FOLDER_NAME;
  const iter = DriveApp.getFoldersByName(safeName);
  if (iter.hasNext()) return iter.next();
  return DriveApp.createFolder(safeName);
}

function sanitizeTabName_(raw) {
  const name = String(raw || 'Orders')
    .replace(/[\\\\/?*\\[\\]:']/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return name || 'Orders';
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function buildDesiredHeaders_(fields) {
  const base = ['Submission ID', 'UID / Order ID', 'Date & Time', 'Status'];
  const seen = {};
  base.forEach(function (h) { seen[h.toLowerCase()] = true; });
  (fields || []).forEach(function (f) {
    const label = String((f && (f.sheetColumnName || f.label || f.id)) || '').trim();
    if (!label) return;
    let unique = label;
    let i = 2;
    while (seen[unique.toLowerCase()]) {
      unique = label + ' (' + (i++) + ')';
    }
    seen[unique.toLowerCase()] = true;
    base.push(unique);
  });
  return base;
}

function getOrCreateSheet_(ss, title, headers) {
  const safeTitle = sanitizeTabName_(title);
  let sh = ss.getSheetByName(safeTitle);
  if (!sh) {
    sh = ss.insertSheet(safeTitle);
  }
  const lastCol = Math.max(sh.getLastColumn(), 0);
  const existing = lastCol > 0
    ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v || '').trim(); })
    : [];
  const lower = {};
  existing.forEach(function (h) { if (h) lower[h.toLowerCase()] = true; });
  const merged = existing.filter(function (_, idx) { return idx < existing.length; });
  let changed = existing.length === 0;
  (headers || []).forEach(function (h) {
    if (!lower[String(h).toLowerCase()]) {
      merged.push(h);
      lower[String(h).toLowerCase()] = true;
      changed = true;
    }
  });
  if (changed && merged.length > 0) {
    sh.getRange(1, 1, 1, merged.length).setValues([merged]);
    sh.setFrozenRows(1);
  }
  return { sheet: sh, headers: merged, title: safeTitle };
}

function statusLabel_(status) {
  if (status === 'approved') return 'অনুমোদিত';
  if (status === 'rejected') return 'বাতিল';
  return 'অপেক্ষমাণ';
}

function safeCell_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'হ্যাঁ' : 'না';
  if (Array.isArray(val)) return val.map(safeCell_).join(', ');
  if (typeof val === 'object') {
    if (val.driveUrl) return String(val.driveUrl);
    if (val.__kind === 'file') {
      const kb = Math.max(1, Math.round(Number(val.size || 0) / 1024));
      return String(val.name || 'file') + ' (' + kb + ' KB)';
    }
    return JSON.stringify(val).slice(0, 1000);
  }
  const s = String(val).slice(0, 4000);
  if (/^[=+\\-@\\t\\r]/.test(s)) return "'" + s;
  return s;
}

function buildRow_(headers, sub, fields) {
  const data = (sub && sub.data) || {};
  const map = {};
  (fields || []).forEach(function (f) {
    const key = String(f.sheetColumnName || f.label || f.id || '').trim().toLowerCase();
    if (key) map[key] = data[f.id];
    if (f.label) map[String(f.label).trim().toLowerCase()] = data[f.id];
  });
  if (sub && sub.fieldLabels) {
    Object.keys(sub.fieldLabels).forEach(function (fid) {
      const k = String(sub.fieldLabels[fid] || '').trim().toLowerCase();
      if (k && !(k in map)) map[k] = data[fid];
    });
  }
  return headers.map(function (h) {
    const k = String(h || '').trim().toLowerCase();
    if (k === 'submission id') return safeCell_(sub.id || '');
    if (k === 'uid / order id' || k === 'unique id') return safeCell_(sub.uidValue || sub.id || '');
    if (k === 'date & time' || k === 'timestamp') return safeCell_(sub.displayDateTime || new Date().toLocaleString());
    if (k === 'status' || k === 'অবস্থা') return safeCell_(statusLabel_(sub.status || 'pending'));
    if (k in map) return safeCell_(map[k]);
    return '';
  });
}

function uploadBase64Image_(body) {
  let raw = String(body.dataUrl || body.base64 || '');
  let mimeType = String(body.mimeType || body.type || 'image/jpeg');
  if (raw.indexOf('data:') === 0 && raw.indexOf(';base64,') !== -1) {
    const parts = raw.split(';base64,');
    mimeType = parts[0].replace('data:', '') || mimeType;
    raw = parts[1] || '';
  }
  if (!raw) throw new Error('Image data missing');
  const bytes = Utilities.base64Decode(raw);
  const safeName = String(body.fileName || body.name || ('image_' + Date.now() + '.jpg'))
    .replace(/[\\\\/:*?"<>|]/g, '_')
    .slice(0, 120);
  const blob = Utilities.newBlob(bytes, mimeType, safeName);
  const folder = getOrCreateFolder_(body.folderName || DRIVE_FOLDER_NAME);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const fileId = file.getId();
  const url = 'https://drive.google.com/file/d/' + fileId + '/view';
  return {
    ok: true,
    fileId: fileId,
    name: file.getName(),
    url: url,
    viewUrl: url,
    folderName: folder.getName(),
  };
}

function doGet() {
  const ss = getSpreadsheet_();
  return jsonOut_({
    ok: true,
    spreadsheetId: ss.getId(),
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    driveSupported: true,
    sheets: ss.getSheets().map(function (s) { return s.getName(); }),
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = String(body.action || 'ping');

    if (action === 'upload_image') {
      return jsonOut_(uploadBase64Image_(body));
    }

    const ss = getSpreadsheet_();

    if (action === 'ping') {
      return jsonOut_({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        driveSupported: true,
        sheets: ss.getSheets().map(function (s) { return s.getName(); }),
      });
    }

    if (action === 'sync_headers') {
      const desired = buildDesiredHeaders_(body.fields || []);
      const info = getOrCreateSheet_(ss, body.sheetTitle || 'Orders', desired);
      return jsonOut_({
        ok: true,
        sheetTitle: info.title,
        headers: info.headers,
        spreadsheetUrl: ss.getUrl(),
      });
    }

    if (action === 'submit' || action === 'append') {
      const sub = body.submission || {};
      const desired = buildDesiredHeaders_(body.fields || []);
      const info = getOrCreateSheet_(ss, body.sheetTitle || body.formTitle || 'Orders', desired);
      const sh = info.sheet;
      const lastRow = sh.getLastRow();
      const subId = String(sub.id || '').trim();
      const uidVal = String(sub.uidValue || '').trim();

      // Deduplicate only by exact Submission ID (so multiple live chat rows per session are all saved)
      if (!body.skipDedupe && lastRow > 1 && subId) {
        const ids = sh.getRange(2, 1, lastRow - 1, 2).getValues();
        for (let i = 0; i < ids.length; i++) {
          if (String(ids[i][0] || '').trim() === subId) {
            return jsonOut_({
              ok: true,
              skipped: true,
              reason: 'duplicate',
              sheetTitle: info.title,
              headers: info.headers,
            });
          }
          if (!body.allowDuplicateUid && uidVal && String(ids[i][1] || '').trim() === uidVal) {
            return jsonOut_({
              ok: true,
              skipped: true,
              reason: 'duplicate_uid',
              sheetTitle: info.title,
              headers: info.headers,
            });
          }
        }
      }

      const row = buildRow_(info.headers, sub, body.fields || []);
      sh.appendRow(row);
      return jsonOut_({
        ok: true,
        skipped: false,
        sheetTitle: info.title,
        rowNumber: sh.getLastRow(),
        spreadsheetUrl: ss.getUrl(),
        headers: info.headers,
      });
    }

    if (action === 'sync_batch') {
      const subs = Array.isArray(body.submissions) ? body.submissions : [];
      const desired = buildDesiredHeaders_(body.fields || []);
      const info = getOrCreateSheet_(ss, body.sheetTitle || 'Orders', desired);
      const sh = info.sheet;
      const lastRow = sh.getLastRow();
      const existing = {};
      if (lastRow > 1) {
        const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = 0; i < ids.length; i++) {
          const k = String(ids[i][0] || '').trim();
          if (k) existing[k] = i + 2;
        }
      }
      const synced = [];
      let skipped = 0;
      subs.forEach(function (sub) {
        const sid = String(sub.id || '').trim();
        if (!sid) return;
        if (existing[sid]) {
          synced.push({ id: sid, rowNumber: existing[sid], alreadyExists: true });
          skipped++;
          return;
        }
        sh.appendRow(buildRow_(info.headers, sub, body.fields || []));
        const rn = sh.getLastRow();
        existing[sid] = rn;
        synced.push({ id: sid, rowNumber: rn, alreadyExists: false });
      });
      return jsonOut_({
        ok: true,
        sheetTitle: info.title,
        synced: synced,
        skipped: skipped,
        headers: info.headers,
        spreadsheetUrl: ss.getUrl(),
      });
    }

    if (action === 'update_status') {
      const info = getOrCreateSheet_(ss, body.sheetTitle || 'Orders', buildDesiredHeaders_([]));
      const sh = info.sheet;
      const lastRow = sh.getLastRow();
      const targetId = String(body.submissionId || '').trim();
      if (lastRow > 1 && targetId) {
        const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = 0; i < ids.length; i++) {
          if (String(ids[i][0] || '').trim() === targetId) {
            sh.getRange(i + 2, 4).setValue(statusLabel_(body.status || 'pending'));
            return jsonOut_({ ok: true, rowNumber: i + 2 });
          }
        }
      }
      return jsonOut_({ ok: false, error: 'Submission not found' });
    }

    return jsonOut_({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}
`;
