import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const SPREADSHEET_ID_RE = /^[a-zA-Z0-9_\-]{10,128}$/;
const SAFE_TOKEN_RE = /^[a-zA-Z0-9_\-]{1,128}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BD_MOBILE_RE = /^(\+?88)?01[3-9]\d{8}$/;

// Ephemeral fallback avoids hardcoded secrets while remaining stable for process lifetime
const UID_SIGNING_SECRET =
  process.env.UID_SIGNING_SECRET && process.env.UID_SIGNING_SECRET.length >= 16
    ? process.env.UID_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex');

// In-memory collision & replay protection sets (bounded LRU-style pruning)
const issuedUids = new Set<string>();
const usedUids = new Set<string>();
const usedIdempotencyKeys = new Set<string>();
let globalSeq = Math.floor(Date.now() / 1000) % 90000 + 1000;

function trackBounded(set: Set<string>, value: string, maxSize = 50000): void {
  if (set.size >= maxSize) {
    const first = set.values().next().value;
    if (first !== undefined) set.delete(first);
  }
  set.add(value);
}

function signUid(formId: string, fieldId: string, uid: string, issuedAt: number): string {
  const payload = `${formId}|${fieldId}|${uid}|${issuedAt}`;
  return crypto.createHmac('sha256', UID_SIGNING_SECRET).update(payload).digest('hex');
}

function verifyUidSignature(
  formId: string,
  fieldId: string,
  uid: string,
  issuedAt: number,
  signature: string,
): boolean {
  if (!uid || !signature || typeof issuedAt !== 'number') return false;
  const expected = signUid(formId, fieldId, uid, issuedAt);
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(signature, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function randomAlphaNum(len: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function randomDigits(len: number): string {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += String(bytes[i] % 10);
  }
  return out;
}

function buildUidFromFormat(
  formatPattern: string,
  prefix: string,
  randomLength: number,
): string {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const yy = yyyy.slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const seq = ++globalSeq;
  const safePrefix = (prefix || 'UID').replace(/[^A-Za-z0-9\-]/g, '').toUpperCase().slice(0, 16) || 'UID';
  const safeLen = Math.min(Math.max(Number(randomLength) || 6, 3), 12);

  let pattern = (formatPattern || '{PREFIX}-{YYYY}-{RAND6}').trim().slice(0, 64);
  if (!pattern) pattern = '{PREFIX}-{YYYY}-{RAND6}';

  let value = pattern
    .replace(/\{PREFIX\}/gi, safePrefix)
    .replace(/\{YYYY\}/gi, yyyy)
    .replace(/\{YY\}/gi, yy)
    .replace(/\{MM\}/gi, mm)
    .replace(/\{DD\}/gi, dd)
    .replace(/\{RAND(\d{1,2})\}/gi, (_, n) => randomAlphaNum(Math.min(Math.max(Number(n), 3), 12)))
    .replace(/\{RAND\}/gi, () => randomAlphaNum(safeLen))
    .replace(/\{NUM(\d{1,2})\}/gi, (_, n) => randomDigits(Math.min(Math.max(Number(n), 3), 12)))
    .replace(/\{SEQ(\d{1,2})\}/gi, (_, n) => String(seq).padStart(Math.min(Math.max(Number(n), 3), 10), '0'))
    .replace(/\{SEQ\}/gi, String(seq).padStart(5, '0'));

  // Guarantee uniqueness even if admin wrote a static pattern
  if (value === safePrefix || !/[A-Z0-9]{3,}/.test(value.replace(safePrefix, ''))) {
    value = `${safePrefix}-${yyyy}-${randomAlphaNum(safeLen)}`;
  }

  return value.replace(/[^A-Za-z0-9_\-]/g, '-').slice(0, 72);
}

function sanitizeSheetTitle(raw: string): string {
  const cleaned = String(raw || 'Orders')
    .replace(/[\\/?*\[\]:']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'Orders';
}

function quoteSheetName(title: string): string {
  const escaped = title.replace(/'/g, "''");
  return `'${escaped}'`;
}

function sanitizeCellValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'হ্যাঁ' : 'না';
  if (Array.isArray(val)) return sanitizeCellValue(val.join(', '));
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (obj.__kind === 'file' && typeof obj.name === 'string') {
      const kb = Math.max(1, Math.round(Number(obj.size || 0) / 1024));
      return sanitizeCellValue(`${obj.name} (${kb} KB)`);
    }
    return '';
  }
  const s = String(val).slice(0, 4000);
  // Protect Google Sheets against formula injection
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 10 ? token : null;
}

function formatDhakaNow(): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date());
  } catch {
    return new Date().toISOString();
  }
}

function getStatusLabelBn(status: string): string {
  switch (status) {
    case 'approved':
      return 'অনুমোদিত';
    case 'rejected':
      return 'বাতিল';
    default:
      return 'অপেক্ষমাণ';
  }
}

function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

async function googleSheetsFetch(
  url: string,
  accessToken: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

function buildBaseHeaders(fields: Array<{ id: string; label: string; sheetColumnName?: string }>): string[] {
  const base = ['Submission ID', 'UID / Order ID', 'Date & Time', 'Status'];
  const seen = new Set(base.map((h) => h.toLowerCase()));
  for (const field of fields || []) {
    const label = String(field.sheetColumnName || field.label || field.id).trim();
    if (!label) continue;
    let uniqueLabel = label;
    let counter = 2;
    while (seen.has(uniqueLabel.toLowerCase())) {
      uniqueLabel = `${label} (${counter++})`;
    }
    seen.add(uniqueLabel.toLowerCase());
    base.push(uniqueLabel);
  }
  return base;
}

function buildRowFromHeaders(
  headers: string[],
  submission: {
    id: string;
    uidValue?: string;
    displayDateTime?: string;
    status?: string;
    data?: Record<string, unknown>;
    fieldLabels?: Record<string, string>;
  },
  fields: Array<{ id: string; label: string; sheetColumnName?: string }>,
): string[] {
  const dataMap = submission.data || {};
  // Build reverse lookup: header -> fieldId
  const labelToValue = new Map<string, unknown>();
  for (const f of fields || []) {
    const preferred = String(f.sheetColumnName || f.label || f.id).trim().toLowerCase();
    labelToValue.set(preferred, dataMap[f.id]);
    if (f.label) {
      labelToValue.set(String(f.label).trim().toLowerCase(), dataMap[f.id]);
    }
  }
  if (submission.fieldLabels) {
    for (const [fid, flabel] of Object.entries(submission.fieldLabels)) {
      const k = String(flabel).trim().toLowerCase();
      if (!labelToValue.has(k)) {
        labelToValue.set(k, dataMap[fid]);
      }
    }
  }

  return headers.map((header) => {
    const key = header.trim().toLowerCase();
    if (key === 'submission id') return sanitizeCellValue(submission.id);
    if (key === 'uid / order id' || key === 'unique id') return sanitizeCellValue(submission.uidValue || '');
    if (key === 'date & time' || key === 'timestamp') return sanitizeCellValue(submission.displayDateTime || formatDhakaNow());
    if (key === 'status' || key === 'অবস্থা') return sanitizeCellValue(getStatusLabelBn(submission.status || 'pending'));
    if (labelToValue.has(key)) return sanitizeCellValue(labelToValue.get(key));
    return '';
  });
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // ------------------------------------------------------------------
  // 1. Server-Side Unique ID Generation & Verification
  // ------------------------------------------------------------------
  app.post('/api/uid/generate', (req: Request, res: Response) => {
    try {
      const { formId, fieldId, formatPattern, prefix, randomLength } = req.body || {};
      const safeFormId = typeof formId === 'string' && SAFE_TOKEN_RE.test(formId) ? formId : 'global';
      const safeFieldId = typeof fieldId === 'string' && SAFE_TOKEN_RE.test(fieldId) ? fieldId : 'auto_id';
      const safeFormat = typeof formatPattern === 'string' ? formatPattern.slice(0, 64) : '{PREFIX}-{YYYY}-{RAND6}';
      const safePrefix = typeof prefix === 'string' ? prefix.slice(0, 20) : 'UID';
      const safeLen = Math.min(Math.max(Number(randomLength) || 6, 3), 12);

      let candidate = '';
      for (let attempt = 0; attempt < 25; attempt++) {
        candidate = buildUidFromFormat(safeFormat, safePrefix, safeLen);
        if (!issuedUids.has(candidate) && !usedUids.has(candidate)) {
          break;
        }
      }
      // Ultra-rare fallback appends high-entropy suffix
      if (issuedUids.has(candidate) || usedUids.has(candidate)) {
        candidate = `${safePrefix}-${randomAlphaNum(8)}-${Date.now().toString(36).toUpperCase()}`;
      }

      const issuedAt = Date.now();
      const signature = signUid(safeFormId, safeFieldId, candidate, issuedAt);
      trackBounded(issuedUids, candidate);

      res.json({
        uid: candidate,
        signature,
        issuedAt,
        formatUsed: safeFormat,
      });
    } catch (err: any) {
      res.status(500).json({ error: 'ইউনিক আইডি তৈরি করতে সমস্যা হয়েছে।' });
    }
  });

  app.post('/api/uid/verify', (req: Request, res: Response) => {
    const { formId, fieldId, uid, confirmUid, issuedAt, signature } = req.body || {};
    if (typeof uid !== 'string' || !uid.trim()) {
      res.status(400).json({ valid: false, error: 'UID পাওয়া যায়নি।' });
      return;
    }
    if (typeof confirmUid === 'string' && confirmUid.trim() !== uid.trim()) {
      res.status(400).json({ valid: false, error: 'Confirm UID এবং New UID মিলেনি।' });
      return;
    }
    if (usedUids.has(uid.trim())) {
      res.status(409).json({ valid: false, error: 'এই UID ইতিমধ্যে ব্যবহৃত হয়েছে (Duplicate)।' });
      return;
    }
    const sigOk = verifyUidSignature(
      String(formId || 'global'),
      String(fieldId || 'auto_id'),
      uid.trim(),
      Number(issuedAt),
      String(signature || ''),
    );
    if (!sigOk) {
      res.status(403).json({ valid: false, error: 'UID সার্ভার থেকে যাচাইকৃত নয়।' });
      return;
    }
    res.json({ valid: true });
  });

  // ------------------------------------------------------------------
  // 2. Server-Side Submission Validation, Deduplication & Password Hashing
  // ------------------------------------------------------------------
  app.post('/api/submissions/validate', (req: Request, res: Response) => {
    try {
      const { formId, fields, values, uidTokens, idempotencyKey, preventDuplicates } = req.body || {};
      if (typeof formId !== 'string' || !SAFE_TOKEN_RE.test(formId)) {
        res.status(400).json({ ok: false, error: 'অবৈধ ফর্ম আইডি।' });
        return;
      }
      if (!Array.isArray(fields) || fields.length > 50) {
        res.status(400).json({ ok: false, error: 'অবৈধ ফর্ম ফিল্ড স্কিমা।' });
        return;
      }
      if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
        res.status(400).json({ ok: false, error: 'অবৈধ সাবমিশন রিকোয়েস্ট কী।' });
        return;
      }
      if (usedIdempotencyKeys.has(idempotencyKey)) {
        res.status(409).json({ ok: false, error: 'এই ফর্মটি ইতিমধ্যে জমা দেওয়া হয়েছে (Duplicate Submission)।' });
        return;
      }

      const rawValues: Record<string, any> = values && typeof values === 'object' ? values : {};
      const tokensMap: Record<string, { uid: string; signature: string; issuedAt: number }> =
        uidTokens && typeof uidTokens === 'object' ? uidTokens : {};

      const fieldErrors: Record<string, string> = {};
      const sanitizedData: Record<string, any> = {};
      let primaryUidValue = '';
      let primaryUidSignature = '';
      const dedupeParts: string[] = [formId];

      for (const field of fields) {
        const fid = String(field.id || '');
        const label = String(field.label || fid);
        const type = String(field.type || 'text');
        const required = Boolean(field.required);
        const val = rawValues[fid];

        if (type === 'auto_id') {
          const strVal = typeof val === 'string' ? val.trim() : '';
          const tok = tokensMap[fid];
          if (!strVal) {
            if (required) fieldErrors[fid] = `${label} স্বয়ংক্রিয়ভাবে তৈরি হয়নি।`;
            continue;
          }
          if (usedUids.has(strVal)) {
            fieldErrors[fid] = `${label} (${strVal}) ইতিমধ্যে ব্যবহৃত হয়েছে। নতুন আইডি তৈরি করুন।`;
            continue;
          }
          if (!tok || tok.uid !== strVal || !verifyUidSignature(formId, fid, tok.uid, tok.issuedAt, tok.signature)) {
            fieldErrors[fid] = `${label} সার্ভার যাচাইকরণে ব্যর্থ হয়েছে। পেজ রিলোড করে আবার চেষ্টা করুন।`;
            continue;
          }
          sanitizedData[fid] = strVal;
          if (!primaryUidValue) {
            primaryUidValue = strVal;
            primaryUidSignature = tok.signature;
          }
          dedupeParts.push(`uid:${strVal}`);
          continue;
        }

        if (type === 'confirm_id') {
          const strVal = typeof val === 'string' ? val.trim() : '';
          if (required && !strVal) {
            fieldErrors[fid] = `${label} পূরণ করা আবশ্যক।`;
            continue;
          }
          const target = field.matchFieldId
            ? fields.find((f: any) => f.id === field.matchFieldId)
            : fields.find((f: any) => f.type === 'auto_id');
          const expected = target && typeof rawValues[target.id] === 'string'
            ? rawValues[target.id].trim()
            : '';
          if (strVal && expected && strVal !== expected) {
            fieldErrors[fid] = `${label} অবশ্যই ${target?.label || 'New UID'}-এর সাথে মিলতে হবে।`;
            continue;
          }
          sanitizedData[fid] = strVal;
          continue;
        }

        if (type === 'password') {
          const strVal = typeof val === 'string' ? val.trim() : '';
          if (required && !strVal) {
            fieldErrors[fid] = `${label} পূরণ করা আবশ্যক।`;
            continue;
          }
          const minLen = Number(field.validation?.minLength || 0);
          if (strVal && minLen > 0 && strVal.length < minLen) {
            fieldErrors[fid] = `${label} কমপক্ষে ${minLen} অক্ষরের হতে হবে।`;
            continue;
          }
          // Stored inside admin-only Firestore submissions collection so admin can view & verify before confirming order
          sanitizedData[fid] = strVal;
          continue;
        }

        if (type === 'confirm_password') {
          const strVal = typeof val === 'string' ? val.trim() : '';
          if (required && !strVal) {
            fieldErrors[fid] = `${label} পূরণ করা আবশ্যক।`;
            continue;
          }
          const target = field.matchFieldId
            ? fields.find((f: any) => f.id === field.matchFieldId)
            : fields.filter((f: any) => f.type === 'password').slice(-1)[0];
          const expected = target && typeof rawValues[target.id] === 'string'
            ? rawValues[target.id].trim()
            : '';
          if (strVal && expected && strVal !== expected) {
            fieldErrors[fid] = `${label} অবশ্যই ${target?.label || 'নতুন পাসওয়ার্ড'}-এর সাথে হুবহু মিলতে হবে।`;
            continue;
          }
          sanitizedData[fid] = strVal;
          continue;
        }

        if (type === 'checkbox') {
          if (Array.isArray(field.options) && field.options.length > 0) {
            const arr = Array.isArray(val) ? val.map((x) => String(x).slice(0, 200)).slice(0, 30) : [];
            if (required && arr.length === 0) {
              fieldErrors[fid] = `${label} থেকে অন্তত একটি অপশন নির্বাচন করুন।`;
            }
            sanitizedData[fid] = arr;
          } else {
            const boolVal = Boolean(val);
            if (required && !boolVal) {
              fieldErrors[fid] = `${label} অনুমোদন করা আবশ্যক।`;
            }
            sanitizedData[fid] = boolVal;
          }
          continue;
        }

        if (type === 'file' || type === 'image') {
          if (val && typeof val === 'object' && val.__kind === 'file') {
            const fileName = String(val.name || '').slice(0, 180);
            const fileSize = Number(val.size || 0);
            const fileType = String(val.type || 'application/octet-stream').slice(0, 100);
            // Keep previewDataUrl compact so Firestore doc stays well below 1MB
            let previewDataUrl: string | undefined;
            if (
              typeof val.previewDataUrl === 'string' &&
              val.previewDataUrl.startsWith('data:image/') &&
              val.previewDataUrl.length <= 160000
            ) {
              previewDataUrl = val.previewDataUrl;
            }
            sanitizedData[fid] = previewDataUrl
              ? { __kind: 'file', name: fileName, size: fileSize, type: fileType, previewDataUrl }
              : { __kind: 'file', name: fileName, size: fileSize, type: fileType };
          } else {
            if (required) fieldErrors[fid] = `${label} আপলোড করা আবশ্যক।`;
            sanitizedData[fid] = null;
          }
          continue;
        }

        const strVal =
          typeof val === 'string'
            ? val.trim().slice(0, 3000)
            : typeof val === 'number'
            ? String(val)
            : '';

        if (required && !strVal) {
          fieldErrors[fid] = `${label} পূরণ করা আবশ্যক।`;
          continue;
        }
        if (strVal) {
          if (type === 'email' && !EMAIL_RE.test(strVal)) {
            fieldErrors[fid] = 'সঠিক ইমেইল ঠিকানা লিখুন।';
          } else if (type === 'mobile' && !BD_MOBILE_RE.test(strVal.replace(/[\s\-]/g, ''))) {
            fieldErrors[fid] = 'সঠিক মোবাইল নম্বর লিখুন (যেমন: 017XXXXXXXX)।';
          } else if (type === 'number') {
            const num = Number(strVal);
            if (Number.isNaN(num)) {
              fieldErrors[fid] = `${label}-এ সঠিক সংখ্যা লিখুন।`;
            } else {
              if (field.validation?.min !== undefined && num < Number(field.validation.min)) {
                fieldErrors[fid] = `${label} কমপক্ষে ${field.validation.min} হতে হবে।`;
              }
              if (field.validation?.max !== undefined && num > Number(field.validation.max)) {
                fieldErrors[fid] = `${label} সর্বোচ্চ ${field.validation.max} হতে পারবে।`;
              }
            }
          }
          if (field.validation?.minLength && strVal.length < Number(field.validation.minLength)) {
            fieldErrors[fid] = `${label} কমপক্ষে ${field.validation.minLength} অক্ষরের হতে হবে।`;
          }
          if (field.validation?.maxLength && strVal.length > Number(field.validation.maxLength)) {
            fieldErrors[fid] = `${label} সর্বোচ্চ ${field.validation.maxLength} অক্ষরের হতে পারবে।`;
          }
          if (type === 'email' || type === 'mobile') {
            dedupeParts.push(`${type}:${strVal.toLowerCase().replace(/[\s\-]/g, '')}`);
          }
        }
        sanitizedData[fid] = strVal;
      }

      if (Object.keys(fieldErrors).length > 0) {
        res.status(400).json({ ok: false, error: 'ফর্মের তথ্য যাচাই করুন।', fieldErrors });
        return;
      }

      // Compute deterministic duplicate hash
      const dedupeHash = crypto
        .createHash('sha256')
        .update(dedupeParts.join('|'))
        .digest('hex');

      // Mark server replay protection
      trackBounded(usedIdempotencyKeys, idempotencyKey);
      if (primaryUidValue) {
        trackBounded(usedUids, primaryUidValue);
      }

      res.json({
        ok: true,
        sanitizedData,
        uidValue: primaryUidValue,
        uidSignature: primaryUidSignature,
        dedupeHash,
        displayDateTime: formatDhakaNow(),
        preventDuplicates: Boolean(preventDuplicates),
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: 'সার্ভার যাচাইকরণে সমস্যা হয়েছে।' });
    }
  });

  // ------------------------------------------------------------------
  // 3. Google Sheets Secure Proxy Routes (Bearer token from client)
  // ------------------------------------------------------------------
  app.get('/api/sheets/metadata', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google অ্যাকাউন্টে লগইন প্রয়োজন।' });
      return;
    }
    const spreadsheetId = String(req.query.spreadsheetId || '').trim();
    if (!SPREADSHEET_ID_RE.test(spreadsheetId)) {
      res.status(400).json({ error: 'সঠিক Google Spreadsheet ID দিন।' });
      return;
    }
    const result = await googleSheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title,gridProperties)`,
      token,
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.data?.error?.message || 'Spreadsheet তথ্য আনা যায়নি।' });
      return;
    }
    res.json(result.data);
  });

  app.post('/api/sheets/create-spreadsheet', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Sheets ব্যবহারের জন্য লগইন প্রয়োজন।' });
      return;
    }
    const { title, sheetTitle, fields } = req.body || {};
    const safeSpreadsheetTitle = String(title || 'FormFlow Orders').trim().slice(0, 120) || 'FormFlow Orders';
    const safeSheetTitle = sanitizeSheetTitle(sheetTitle || 'Orders');
    const headers = buildBaseHeaders(Array.isArray(fields) ? fields : []);

    const createRes = await googleSheetsFetch(SHEETS_API_BASE, token, {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: safeSpreadsheetTitle, locale: 'en_US', timeZone: 'Asia/Dhaka' },
        sheets: [
          {
            properties: {
              title: safeSheetTitle,
              gridProperties: { frozenRowCount: 1, columnCount: Math.max(headers.length + 4, 16) },
            },
          },
        ],
      }),
    });
    if (!createRes.ok) {
      res.status(createRes.status).json({
        error: createRes.data?.error?.message || 'নতুন Google Sheet তৈরি করা যায়নি।',
      });
      return;
    }

    const spreadsheetId: string = createRes.data.spreadsheetId;
    const spreadsheetUrl: string = createRes.data.spreadsheetUrl;
    const sheetId: number = createRes.data.sheets?.[0]?.properties?.sheetId ?? 0;

    // Write header row
    await googleSheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodeURIComponent(quoteSheetName(safeSheetTitle) + '!A1')}?valueInputOption=RAW`,
      token,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [headers] }),
      },
    );

    // Style header row cleanly (deep teal background, crisp white bold text)
    await googleSheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, token, {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            repeatCell: {
              range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: headers.length },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.059, green: 0.463, blue: 0.431 },
                  textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          },
        ],
      }),
    });

    res.json({
      spreadsheetId,
      spreadsheetUrl,
      sheetTitle: safeSheetTitle,
      sheetId,
      headers,
    });
  });

  app.post('/api/sheets/add-worksheet', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Sheets ব্যবহারের জন্য লগইন প্রয়োজন।' });
      return;
    }
    const { spreadsheetId, sheetTitle, fields } = req.body || {};
    if (!SPREADSHEET_ID_RE.test(String(spreadsheetId || ''))) {
      res.status(400).json({ error: 'সঠিক Spreadsheet ID দিন।' });
      return;
    }
    const safeTitle = sanitizeSheetTitle(sheetTitle || 'Form Tab');
    const headers = buildBaseHeaders(Array.isArray(fields) ? fields : []);

    // Fetch existing sheet titles to avoid collision
    const metaRes = await googleSheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}?fields=spreadsheetUrl,sheets.properties(sheetId,title)`,
      token,
    );
    if (!metaRes.ok) {
      res.status(metaRes.status).json({ error: metaRes.data?.error?.message || 'Spreadsheet অ্যাক্সেস করা যায়নি।' });
      return;
    }

    const existingSheets: Array<{ properties: { sheetId: number; title: string } }> = metaRes.data?.sheets || [];
    const existingMatch = existingSheets.find((s) => s.properties.title.toLowerCase() === safeTitle.toLowerCase());
    let finalTitle = safeTitle;
    let finalSheetId = existingMatch?.properties.sheetId;

    if (!existingMatch) {
      const addRes = await googleSheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, token, {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: finalTitle,
                  gridProperties: { frozenRowCount: 1, columnCount: Math.max(headers.length + 4, 16) },
                },
              },
            },
          ],
        }),
      });
      if (!addRes.ok) {
        res.status(addRes.status).json({ error: addRes.data?.error?.message || 'নতুন Worksheet তৈরি করা যায়নি।' });
        return;
      }
      finalSheetId = addRes.data?.replies?.[0]?.addSheet?.properties?.sheetId ?? 0;
    }

    await googleSheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodeURIComponent(quoteSheetName(finalTitle) + '!A1')}?valueInputOption=RAW`,
      token,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [headers] }),
      },
    );

    if (finalSheetId !== undefined) {
      await googleSheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, token, {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              repeatCell: {
                range: { sheetId: finalSheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: headers.length },
                cell: {
                  userEnteredFormat: {
                    backgroundColor: { red: 0.059, green: 0.463, blue: 0.431 },
                    textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
                  },
                },
                fields: 'userEnteredFormat(backgroundColor,textFormat)',
              },
            },
          ],
        }),
      });
    }

    res.json({
      spreadsheetId,
      spreadsheetUrl: metaRes.data?.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
      sheetTitle: finalTitle,
      sheetId: finalSheetId ?? 0,
      headers,
    });
  });

  app.post('/api/sheets/sync-headers', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Sheets ব্যবহারের জন্য লগইন প্রয়োজন।' });
      return;
    }
    const { spreadsheetId, sheetTitle, fields } = req.body || {};
    if (!SPREADSHEET_ID_RE.test(String(spreadsheetId || ''))) {
      res.status(400).json({ error: 'সঠিক Spreadsheet ID দিন।' });
      return;
    }
    const safeTitle = sanitizeSheetTitle(sheetTitle || 'Orders');
    const desiredHeaders = buildBaseHeaders(Array.isArray(fields) ? fields : []);

    // Read existing Row 1 headers first so we never destroy existing column positions
    const getRes = await googleSheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodeURIComponent(quoteSheetName(safeTitle) + '!1:1')}`,
      token,
    );
    if (!getRes.ok) {
      res.status(getRes.status).json({ error: getRes.data?.error?.message || 'কলাম হেডার পড়া যায়নি।' });
      return;
    }

    const existingRow: string[] = Array.isArray(getRes.data?.values?.[0])
      ? getRes.data.values[0].map((v: unknown) => String(v).trim())
      : [];
    const existingLower = new Set(existingRow.map((h) => h.toLowerCase()));
    const mergedHeaders = [...existingRow];
    let addedCount = 0;

    for (const h of desiredHeaders) {
      if (!existingLower.has(h.toLowerCase())) {
        mergedHeaders.push(h);
        existingLower.add(h.toLowerCase());
        addedCount++;
      }
    }

    if (mergedHeaders.length === 0) {
      mergedHeaders.push(...desiredHeaders);
      addedCount = desiredHeaders.length;
    }

    if (addedCount > 0 || existingRow.length === 0) {
      const putRes = await googleSheetsFetch(
        `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodeURIComponent(quoteSheetName(safeTitle) + '!A1')}?valueInputOption=RAW`,
        token,
        {
          method: 'PUT',
          body: JSON.stringify({ values: [mergedHeaders] }),
        },
      );
      if (!putRes.ok) {
        res.status(putRes.status).json({ error: putRes.data?.error?.message || 'কলাম হেডার আপডেট করা যায়নি।' });
        return;
      }
    }

    res.json({ headers: mergedHeaders, addedColumns: addedCount });
  });

  app.post('/api/sheets/sync-batch', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Sheets ব্যবহারের জন্য লগইন প্রয়োজন।' });
      return;
    }
    const { spreadsheetId, sheetTitle, fields, submissions } = req.body || {};
    if (!SPREADSHEET_ID_RE.test(String(spreadsheetId || ''))) {
      res.status(400).json({ error: 'সঠিক Spreadsheet ID দিন।' });
      return;
    }
    if (!Array.isArray(submissions) || submissions.length === 0) {
      res.json({ synced: [], skipped: 0, headers: [] });
      return;
    }

    const safeTitle = sanitizeSheetTitle(sheetTitle || 'Orders');
    const desiredHeaders = buildBaseHeaders(Array.isArray(fields) ? fields : []);

    // Read headers & existing IDs (Columns A and B) to prevent duplicate rows
    const headerRes = await googleSheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodeURIComponent(quoteSheetName(safeTitle) + '!1:1')}`,
      token,
    );
    if (!headerRes.ok) {
      res.status(headerRes.status).json({ error: headerRes.data?.error?.message || 'Sheet পড়া যায়নি।' });
      return;
    }

    const existingHeaders: string[] = Array.isArray(headerRes.data?.values?.[0])
      ? headerRes.data.values[0].map((v: unknown) => String(v).trim())
      : [];
    const headerLower = new Set(existingHeaders.map((h) => h.toLowerCase()));
    const headers = [...existingHeaders];
    let headersChanged = false;

    for (const h of desiredHeaders) {
      if (!headerLower.has(h.toLowerCase())) {
        headers.push(h);
        headerLower.add(h.toLowerCase());
        headersChanged = true;
      }
    }

    if (headersChanged || existingHeaders.length === 0) {
      await googleSheetsFetch(
        `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodeURIComponent(quoteSheetName(safeTitle) + '!A1')}?valueInputOption=RAW`,
        token,
        {
          method: 'PUT',
          body: JSON.stringify({ values: [headers] }),
        },
      );
    }

    // Fetch columns A:B to detect already-synced Submission IDs & UIDs
    const idsRes = await googleSheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodeURIComponent(quoteSheetName(safeTitle) + '!A:B')}`,
      token,
    );
    const existingRows: string[][] = Array.isArray(idsRes.data?.values) ? idsRes.data.values : [];
    const existingSubIds = new Set<string>();
    const existingUidsInSheet = new Set<string>();
    const idToRowNumber = new Map<string, number>();

    existingRows.forEach((row, idx) => {
      if (idx === 0) return;
      const subId = String(row[0] || '').trim();
      const uidVal = String(row[1] || '').trim();
      if (subId) {
        existingSubIds.add(subId);
        idToRowNumber.set(subId, idx + 1);
      }
      if (uidVal) existingUidsInSheet.add(uidVal);
    });

    const rowsToAppend: string[][] = [];
    const synced: Array<{ id: string; rowNumber: number; alreadyExists: boolean }> = [];
    let skipped = 0;

    for (const sub of submissions) {
      const sid = String(sub.id || '').trim();
      const uidVal = String(sub.uidValue || '').trim();
      if (!sid) continue;
      if (existingSubIds.has(sid)) {
        synced.push({ id: sid, rowNumber: idToRowNumber.get(sid) || 2, alreadyExists: true });
        skipped++;
        continue;
      }
      if (uidVal && existingUidsInSheet.has(uidVal)) {
        skipped++;
        continue;
      }
      const rowValues = buildRowFromHeaders(headers, sub, Array.isArray(fields) ? fields : []);
      rowsToAppend.push(rowValues);
      existingSubIds.add(sid);
      if (uidVal) existingUidsInSheet.add(uidVal);
      synced.push({ id: sid, rowNumber: existingRows.length + rowsToAppend.length, alreadyExists: false });
    }

    if (rowsToAppend.length > 0) {
      const appendRes = await googleSheetsFetch(
        `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodeURIComponent(quoteSheetName(safeTitle) + '!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ values: rowsToAppend }),
        },
      );
      if (!appendRes.ok) {
        res.status(appendRes.status).json({ error: appendRes.data?.error?.message || 'Google Sheets-এ ডাটা যোগ করা যায়নি।' });
        return;
      }
    }

    res.json({
      synced,
      appendedCount: rowsToAppend.length,
      skipped,
      headers,
    });
  });

  app.post('/api/sheets/update-status', async (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Google Sheets ব্যবহারের জন্য লগইন প্রয়োজন।' });
      return;
    }
    const { spreadsheetId, sheetTitle, submissionId, status } = req.body || {};
    if (!SPREADSHEET_ID_RE.test(String(spreadsheetId || ''))) {
      res.status(400).json({ error: 'সঠিক Spreadsheet ID দিন।' });
      return;
    }
    const safeTitle = sanitizeSheetTitle(sheetTitle || 'Orders');
    const colARes = await googleSheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodeURIComponent(quoteSheetName(safeTitle) + '!A:D')}`,
      token,
    );
    if (!colARes.ok) {
      res.status(colARes.status).json({ error: colARes.data?.error?.message || 'Sheet পড়া যায়নি।' });
      return;
    }
    const rows: string[][] = Array.isArray(colARes.data?.values) ? colARes.data.values : [];
    const targetIdx = rows.findIndex((r, i) => i > 0 && String(r[0] || '').trim() === String(submissionId || '').trim());
    if (targetIdx === -1) {
      res.status(404).json({ error: 'এই অর্ডারটি Google Sheet-এ এখনো পাওয়া যায়নি।' });
      return;
    }
    const rowNumber = targetIdx + 1;
    const label = getStatusLabelBn(String(status || 'pending'));
    const putRes = await googleSheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodeURIComponent(quoteSheetName(safeTitle) + `!D${rowNumber}`)}?valueInputOption=RAW`,
      token,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [[label]] }),
      },
    );
    if (!putRes.ok) {
      res.status(putRes.status).json({ error: putRes.data?.error?.message || 'স্ট্যাটাস আপডেট করা যায়নি।' });
      return;
    }
    res.json({ ok: true, rowNumber, statusLabel: label });
  });

  // ------------------------------------------------------------------
  // Google Apps Script Web App Proxy (SSRF-safe allowlist)
  // ------------------------------------------------------------------
  const APPS_SCRIPT_URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_\-]+\/exec$/;
  const DEFAULT_APPS_SCRIPT_URL =
    process.env.APPS_SCRIPT_URL ||
    'https://script.google.com/macros/s/AKfycbw8SvgT7kX4svzIUf1VIjqbpbBV_Mv9oCZ0aD2nSQk4xfFyNxuIurBRzg3JuAymr9a8/exec';

  app.post('/api/apps-script/proxy', async (req: Request, res: Response) => {
    const rawUrl = String(req.body?.url || DEFAULT_APPS_SCRIPT_URL).trim();
    if (!APPS_SCRIPT_URL_RE.test(rawUrl)) {
      res.status(400).json({ ok: false, error: 'অবৈধ Google Apps Script URL।' });
      return;
    }
    const payload = req.body?.payload && typeof req.body.payload === 'object'
      ? req.body.payload
      : { action: 'ping' };

    try {
      const upstream = await fetch(rawUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      const text = await upstream.text();
      try {
        const parsed = JSON.parse(text);
        res.status(upstream.ok ? 200 : upstream.status).json(parsed);
      } catch {
        res.status(502).json({
          ok: false,
          error: 'Apps Script থেকে সঠিক JSON উত্তর পাওয়া যায়নি। ডিপ্লয়মেন্টে "Who has access: Anyone" সেট করা আছে কি না যাচাই করুন।',
        });
      }
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        error: err?.message || 'Apps Script সার্ভারে সংযোগ করা যায়নি।',
      });
    }
  });

  // ------------------------------------------------------------------
  // Telegram Bot Per-Form Notification Routes (credentials stay server-side)
  // ------------------------------------------------------------------
  const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_\-]{20,100}$/;
  const TELEGRAM_CHAT_ID_RE = /^-?\d{4,20}$|^@[A-Za-z0-9_]{5,64}$/;
  const TELEGRAM_STORE_PATH = path.join(__dirname, '.telegram-secrets.json');

  interface StoredTelegramConfig {
    enabled: boolean;
    botToken: string;
    chatId: string;
    updatedAt: string;
  }

  const readTelegramStore = (): Record<string, StoredTelegramConfig> => {
    try {
      if (!fs.existsSync(TELEGRAM_STORE_PATH)) return {};
      const parsed = JSON.parse(fs.readFileSync(TELEGRAM_STORE_PATH, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  };

  const writeTelegramStore = (store: Record<string, StoredTelegramConfig>) => {
    try {
      fs.writeFileSync(TELEGRAM_STORE_PATH, JSON.stringify(store, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch (err) {
      console.warn('Could not persist telegram config:', err);
    }
  };

  const formatTelegramValue = (val: unknown): string => {
    if (val === null || val === undefined) return '';
    if (typeof val === 'boolean') return val ? 'হ্যাঁ' : 'না';
    if (Array.isArray(val)) {
      return val.map((item) => formatTelegramValue(item)).filter(Boolean).join(', ');
    }
    if (typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      if (obj.__kind === 'file' && typeof obj.name === 'string') {
        const kb = Math.max(1, Math.round(Number(obj.size || 0) / 1024));
        return `${obj.name} (${kb} KB)`;
      }
      return '';
    }
    return String(val).trim().slice(0, 600);
  };

  const sendTelegramText = async (botToken: string, chatId: string, text: string) => {
    const apiUrl = `https://api.telegram.org/bot${botToken}/sendMessage`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const upstream = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          chat_id: chatId,
          text: text.slice(0, 3900),
          disable_web_page_preview: true,
        }),
      });
      const data = await upstream.json().catch(() => null);
      if (!upstream.ok || !data?.ok) {
        throw new Error(data?.description || 'Telegram API বার্তা পাঠাতে পারেনি।');
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  };

  app.get('/api/telegram/status', (req: Request, res: Response) => {
    const formId = String(req.query?.formId || '').trim();
    if (!SAFE_TOKEN_RE.test(formId)) {
      res.status(400).json({ ok: false, configured: false, enabled: false });
      return;
    }
    const store = readTelegramStore();
    const cfg = store[formId];
    const configured = Boolean(
      cfg && TELEGRAM_TOKEN_RE.test(cfg.botToken) && TELEGRAM_CHAT_ID_RE.test(cfg.chatId),
    );
    res.json({ ok: true, configured, enabled: Boolean(configured && cfg?.enabled) });
  });

  app.post('/api/telegram/config', (req: Request, res: Response) => {
    const formId = String(req.body?.formId || '').trim();
    const enabled = Boolean(req.body?.enabled);
    const botToken = String(req.body?.botToken || '').trim();
    const chatId = String(req.body?.chatId || '').trim();

    if (!SAFE_TOKEN_RE.test(formId)) {
      res.status(400).json({ ok: false, error: 'অবৈধ ফর্ম আইডি।' });
      return;
    }
    if (enabled || botToken) {
      if (!TELEGRAM_TOKEN_RE.test(botToken)) {
        res.status(400).json({ ok: false, error: 'সঠিক Telegram Bot Token দিন।' });
        return;
      }
    }
    if (enabled || chatId) {
      if (!TELEGRAM_CHAT_ID_RE.test(chatId)) {
        res.status(400).json({ ok: false, error: 'সঠিক Telegram Chat ID দিন।' });
        return;
      }
    }

    const store = readTelegramStore();
    if (!enabled && !botToken && !chatId) {
      delete store[formId];
    } else {
      store[formId] = {
        enabled,
        botToken,
        chatId,
        updatedAt: new Date().toISOString(),
      };
    }
    writeTelegramStore(store);
    res.json({ ok: true, enabled, configured: Boolean(store[formId]) });
  });

  app.post('/api/telegram/config-bulk', (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.configs) ? req.body.configs.slice(0, 100) : [];
    const store = readTelegramStore();
    let synced = 0;

    for (const item of items) {
      const formId = String(item?.formId || '').trim();
      const enabled = Boolean(item?.enabled);
      const botToken = String(item?.botToken || '').trim();
      const chatId = String(item?.chatId || '').trim();
      if (!SAFE_TOKEN_RE.test(formId)) continue;
      if (!enabled && !botToken && !chatId) {
        delete store[formId];
        continue;
      }
      if (!TELEGRAM_TOKEN_RE.test(botToken) || !TELEGRAM_CHAT_ID_RE.test(chatId)) continue;
      store[formId] = {
        enabled,
        botToken,
        chatId,
        updatedAt: new Date().toISOString(),
      };
      synced++;
    }

    writeTelegramStore(store);
    res.json({ ok: true, synced });
  });

  app.post('/api/telegram/test', async (req: Request, res: Response) => {
    const botToken = String(req.body?.botToken || '').trim();
    const chatId = String(req.body?.chatId || '').trim();
    const formTitle = String(req.body?.formTitle || 'অনলাইন ফর্ম').trim().slice(0, 120);

    if (!TELEGRAM_TOKEN_RE.test(botToken)) {
      res.status(400).json({ ok: false, error: 'সঠিক Telegram Bot Token দিন।' });
      return;
    }
    if (!TELEGRAM_CHAT_ID_RE.test(chatId)) {
      res.status(400).json({ ok: false, error: 'সঠিক Telegram Chat ID দিন।' });
      return;
    }

    try {
      const msg = [
        '✅ Telegram সংযোগ সফল হয়েছে!',
        `📋 ফর্ম: ${formTitle}`,
        `🕒 সময়: ${formatDhakaNow()}`,
      ].join('\n');
      await sendTelegramText(botToken, chatId, msg);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(502).json({ ok: false, error: err?.message || 'Telegram টেস্ট মেসেজ পাঠানো যায়নি।' });
    }
  });

  app.post('/api/telegram/notify', async (req: Request, res: Response) => {
    const formId = String(req.body?.formId || '').trim();
    if (!SAFE_TOKEN_RE.test(formId)) {
      res.json({ ok: true, skipped: true, reason: 'invalid_form_id' });
      return;
    }
    const store = readTelegramStore();
    const cfg = store[formId];
    if (!cfg || !cfg.enabled || !TELEGRAM_TOKEN_RE.test(cfg.botToken) || !TELEGRAM_CHAT_ID_RE.test(cfg.chatId)) {
      res.json({ ok: true, skipped: true, reason: 'not_configured' });
      return;
    }

    const formTitle = String(req.body?.formTitle || 'নতুন অর্ডার').trim().slice(0, 120);
    const submissionId = String(req.body?.submissionId || '').trim().slice(0, 80);
    const uidValue = String(req.body?.uidValue || '—').trim().slice(0, 80);
    const displayDateTime = String(req.body?.displayDateTime || formatDhakaNow()).trim().slice(0, 64);
    const fieldLabels = req.body?.fieldLabels && typeof req.body.fieldLabels === 'object' ? req.body.fieldLabels : {};
    const fieldsMeta = Array.isArray(req.body?.fields) ? req.body.fields : [];
    const rawData = req.body?.data && typeof req.body.data === 'object' ? req.body.data : {};

    const lines: string[] = [
      '🔔 নতুন অর্ডার / ফর্ম সাবমিশন!',
      `📋 ফর্ম: ${formTitle}`,
    ];
    if (submissionId && submissionId !== uidValue) {
      lines.push(`🆔 অর্ডার ID: ${submissionId}`);
    }
    lines.push(`🔖 UID: ${uidValue}`);
    lines.push(`🕒 সময়: ${displayDateTime}`);
    lines.push('────────────────────');

    const seenIds = new Set<string>();
    const appendFieldLine = (fid: string, val: unknown, meta?: { id?: string; label?: string; type?: string }) => {
      if (seenIds.has(fid)) return;
      seenIds.add(fid);
      const label = String(fieldLabels[fid] || meta?.label || fid).trim().slice(0, 80);
      const lowerLabel = label.toLowerCase();
      const isPassword =
        meta?.type === 'password' ||
        meta?.type === 'confirm_password' ||
        lowerLabel.includes('পাসওয়ার্ড') ||
        lowerLabel.includes('পাসওয়ার্ড') ||
        lowerLabel.includes('password');

      if (isPassword) {
        const hasVal = typeof val === 'string' && val.trim().length > 0;
        if (hasVal) {
          lines.push(`• ${label}: •••••••• (অ্যাডমিন প্যানেলে দেখুন)`);
        }
        return;
      }

      const formatted = formatTelegramValue(val);
      if (!formatted) return;
      if (meta?.type === 'auto_id' && formatted === uidValue) return;
      lines.push(`• ${label}: ${formatted}`);
    };

    for (const meta of fieldsMeta) {
      const fid = String(meta?.id || '').trim();
      if (!fid || !(fid in rawData)) continue;
      appendFieldLine(fid, rawData[fid], meta);
    }
    for (const [fid, val] of Object.entries(rawData)) {
      appendFieldLine(fid, val);
    }

    lines.push('────────────────────');
    lines.push('✅ অ্যাডমিন প্যানেলে গিয়ে অর্ডার যাচাই ও কনফার্ম করুন।');

    try {
      await sendTelegramText(cfg.botToken, cfg.chatId, lines.join('\n'));
      console.log(`Telegram notification sent for form=${formId} uid=${uidValue}`);
      res.json({ ok: true, sent: true });
    } catch (err: any) {
      console.warn(`Telegram notification failed for form=${formId}:`, err?.message || 'unknown');
      res.status(502).json({ ok: false, error: err?.message || 'Telegram অ্যালার্ট পাঠানো যায়নি।' });
    }
  });

  // Live Chat Telegram Alerts (reads env vars first, falls back to runtime admin config)
  const liveChatAlertBuckets = new Map<string, { count: number; resetAt: number }>();
  const resolveLiveChatTelegramConfig = () => {
    const envToken = String(process.env.LIVECHAT_TELEGRAM_BOT_TOKEN || '').trim();
    const envChatId = String(process.env.LIVECHAT_TELEGRAM_CHAT_ID || '').trim();
    if (TELEGRAM_TOKEN_RE.test(envToken) && TELEGRAM_CHAT_ID_RE.test(envChatId)) {
      return { enabled: true, botToken: envToken, chatId: envChatId, source: 'env' as const };
    }
    const stored = readTelegramStore().livechat_alerts;
    if (
      stored &&
      stored.enabled &&
      TELEGRAM_TOKEN_RE.test(stored.botToken) &&
      TELEGRAM_CHAT_ID_RE.test(stored.chatId)
    ) {
      return { enabled: true, botToken: stored.botToken, chatId: stored.chatId, source: 'saved' as const };
    }
    return { enabled: false, botToken: '', chatId: '', source: 'none' as const };
  };

  app.get('/api/livechat/telegram/status', (_req: Request, res: Response) => {
    const resolved = resolveLiveChatTelegramConfig();
    res.json({ ok: true, configured: resolved.enabled, source: resolved.source });
  });

  app.post('/api/livechat/telegram/notify', async (req: Request, res: Response) => {
    const resolved = resolveLiveChatTelegramConfig();
    if (!resolved.enabled) {
      res.json({ ok: true, skipped: true, reason: 'not_configured' });
      return;
    }

    const sessionId = String(req.body?.sessionId || '').trim().slice(0, 128);
    if (!sessionId || !SAFE_TOKEN_RE.test(sessionId)) {
      res.json({ ok: true, skipped: true, reason: 'invalid_session' });
      return;
    }

    // Simple per-session rate limit (max 15 alerts per minute)
    const now = Date.now();
    if (liveChatAlertBuckets.size > 5000) {
      liveChatAlertBuckets.clear();
    }
    const bucket = liveChatAlertBuckets.get(sessionId);
    if (bucket && bucket.resetAt > now) {
      if (bucket.count >= 15) {
        res.status(429).json({ ok: false, error: 'Too many alerts' });
        return;
      }
      bucket.count += 1;
    } else {
      liveChatAlertBuckets.set(sessionId, { count: 1, resetAt: now + 60_000 });
    }

    const visitorName = String(req.body?.visitorName || 'কাস্টমার').trim().slice(0, 100);
    const visitorContact = String(req.body?.visitorContact || '').trim().slice(0, 120);
    const topic = String(req.body?.topic || '').trim().slice(0, 120);
    const messageType = String(req.body?.messageType || 'text').trim().slice(0, 24);
    const isNewChat = Boolean(req.body?.isNewChat);
    const text = String(req.body?.text || '').trim().slice(0, 1500);

    const lines: string[] = [
      isNewChat ? '💬 নতুন লাইভ চ্যাট শুরু হয়েছে!' : '📩 লাইভ চ্যাটে নতুন মেসেজ!',
      `👤 নাম: ${visitorName}`,
    ];
    if (visitorContact) lines.push(`📞 যোগাযোগ/আইডি: ${visitorContact}`);
    if (topic) lines.push(`🏷️ বিষয়: ${topic}`);
    lines.push(`🕒 সময়: ${formatDhakaNow()}`);
    lines.push('────────────────────');
    if (messageType === 'image') {
      lines.push(`🖼️ স্ক্রিনশট/ছবি: ${text || 'একটি ছবি পাঠানো হয়েছে'}`);
    } else if (messageType === 'btn') {
      lines.push(`🔘 বাটন নির্বাচন: ${text}`);
    } else {
      lines.push(text || 'নতুন মেসেজ');
    }
    lines.push('────────────────────');
    lines.push(`🆔 সেশন: ${sessionId.slice(0, 24)}`);
    lines.push('✅ অ্যাডমিন প্যানেলের লাইভ চ্যাট থেকে উত্তর দিন।');

    try {
      await sendTelegramText(resolved.botToken, resolved.chatId, lines.join('\n'));
      res.json({ ok: true, sent: true });
    } catch (err: any) {
      console.warn(`Live chat Telegram alert failed for session=${sessionId.slice(0, 16)}:`, err?.message || 'unknown');
      res.status(502).json({ ok: false, error: err?.message || 'Telegram অ্যালার্ট পাঠানো যায়নি।' });
    }
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production' || !fs.existsSync(path.join(__dirname, 'src'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FormFlow server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
