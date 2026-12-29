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
  app.use(express.json({ limit: '6mb' }));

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
            const safeDriveUrl =
              typeof val.driveUrl === 'string' &&
              /^https:\/\/(drive\.google\.com|lh3\.googleusercontent\.com)\//.test(val.driveUrl)
                ? val.driveUrl.slice(0, 500)
                : undefined;
            const safeDriveFileId =
              typeof val.driveFileId === 'string' && /^[a-zA-Z0-9_\-]{10,128}$/.test(val.driveFileId)
                ? val.driveFileId
                : undefined;
            sanitizedData[fid] = {
              __kind: 'file',
              name: fileName,
              size: fileSize,
              type: fileType,
              ...(previewDataUrl ? { previewDataUrl } : {}),
              ...(safeDriveUrl ? { driveUrl: safeDriveUrl } : {}),
              ...(safeDriveFileId ? { driveFileId: safeDriveFileId } : {}),
            };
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
  const LEGACY_APPS_SCRIPT_URL =
    'https://script.google.com/macros/s/AKfycbw8SvgT7kX4svzIUf1VIjqbpbBV_Mv9oCZ0aD2nSQk4xfFyNxuIurBRzg3JuAymr9a8/exec';
  const DEFAULT_APPS_SCRIPT_URL =
    process.env.APPS_SCRIPT_URL ||
    'https://script.google.com/macros/s/AKfycbwUvzELAhIN-jlLrAMHoPqqtf5piFsxIW3dUO3675yj97Aix0nPEOQpPYXd8rFwl6Fw/exec';
  const resolveServerAppsScriptUrl = (raw?: string): string => {
    const cleaned = String(raw || '').trim();
    if (!cleaned || cleaned === LEGACY_APPS_SCRIPT_URL) return DEFAULT_APPS_SCRIPT_URL;
    return APPS_SCRIPT_URL_RE.test(cleaned) ? cleaned : DEFAULT_APPS_SCRIPT_URL;
  };

  const sanitizeAppsScriptData = (val: unknown): unknown => {
    if (val === null || val === undefined) return '';
    if (typeof val === 'object' && !Array.isArray(val)) {
      const obj = val as Record<string, unknown>;
      if (obj.__kind === 'file') {
        if (
          typeof obj.driveUrl === 'string' &&
          /^https:\/\/(drive\.google\.com|lh3\.googleusercontent\.com)\//.test(obj.driveUrl)
        ) {
          return sanitizeCellValue(obj.driveUrl);
        }
        const name = String(obj.name || 'file');
        const kb = Math.max(1, Math.round(Number(obj.size || 0) / 1024));
        return sanitizeCellValue(`${name} (${kb} KB)`);
      }
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (k === 'previewDataUrl') continue;
        out[k] = sanitizeAppsScriptData(v);
      }
      return out;
    }
    if (Array.isArray(val)) return val.map(sanitizeAppsScriptData);
    return val;
  };

  const sanitizeAppsScriptPayload = (raw: Record<string, any>): Record<string, any> => {
    const out: Record<string, any> = { ...raw };
    if (out.submission && typeof out.submission === 'object' && out.submission.data) {
      out.submission = {
        ...out.submission,
        data: sanitizeAppsScriptData(out.submission.data),
      };
    }
    if (Array.isArray(out.submissions)) {
      out.submissions = out.submissions.map((sub: any) =>
        sub && typeof sub === 'object' && sub.data
          ? { ...sub, data: sanitizeAppsScriptData(sub.data) }
          : sub,
      );
    }
    return out;
  };

  const postToAppsScriptWithRetry = async (targetUrl: string, payload: Record<string, any>) => {
    let lastErr: Error | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const upstream = await fetch(targetUrl, {
          method: 'POST',
          redirect: 'follow',
          signal: controller.signal,
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        const text = await upstream.text();
        let parsed: any = null;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new Error(
            'Apps Script থেকে সঠিক JSON উত্তর পাওয়া যায়নি। ডিপ্লয়মেন্টে "Who has access: Anyone" সেট করা আছে কি না যাচাই করুন।',
          );
        }
        if (!upstream.ok && upstream.status >= 500 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
        return { ok: upstream.ok, status: upstream.status, parsed };
      } catch (err: any) {
        lastErr = err instanceof Error ? err : new Error(String(err || 'Apps Script error'));
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr || new Error('Apps Script সার্ভারে সংযোগ করা যায়নি।');
  };

  app.post('/api/apps-script/proxy', async (req: Request, res: Response) => {
    const rawUrl = resolveServerAppsScriptUrl(req.body?.url);
    if (!APPS_SCRIPT_URL_RE.test(rawUrl)) {
      res.status(400).json({ ok: false, error: 'অবৈধ Google Apps Script URL।' });
      return;
    }
    const rawPayload = req.body?.payload && typeof req.body.payload === 'object'
      ? req.body.payload
      : { action: 'ping' };
    const cleanPayload = sanitizeAppsScriptPayload(rawPayload);

    try {
      const result = await postToAppsScriptWithRetry(rawUrl, cleanPayload);
      res.status(result.ok ? 200 : result.status).json(result.parsed);
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        error: err?.message || 'Apps Script সার্ভারে সংযোগ করা যায়নি।',
      });
    }
  });

  // Upload image to owner's Google Drive via Apps Script DriveApp Web App
  app.post('/api/drive/upload', async (req: Request, res: Response) => {
    const targetUrl = resolveServerAppsScriptUrl(req.body?.url || liveChatSheetConfig?.appsScriptUrl);
    const dataUrl = String(req.body?.dataUrl || '').trim();
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      res.status(400).json({ ok: false, error: 'সঠিক ছবির ডেটা পাওয়া যায়নি।' });
      return;
    }
    if (dataUrl.length > 5_000_000) {
      res.status(413).json({ ok: false, error: 'ছবির আকার অনেক বড়। ছোট ছবি দিন।' });
      return;
    }
    const fileName = String(req.body?.fileName || `image_${Date.now()}.jpg`)
      .replace(/[\\/:*?"<>|]/g, '_')
      .slice(0, 120);
    const mimeType = String(req.body?.mimeType || 'image/jpeg').slice(0, 80);
    const folderName = String(req.body?.folderName || 'FormFlow Images').trim().slice(0, 80) || 'FormFlow Images';

    try {
      const result = await postToAppsScriptWithRetry(targetUrl, {
        action: 'upload_image',
        fileName,
        mimeType,
        folderName,
        dataUrl,
      });
      if (!result.ok || result.parsed?.ok === false) {
        const msg = String(result.parsed?.error || '');
        const needsScriptUpdate = msg.toLowerCase().includes('unknown action');
        res.status(needsScriptUpdate ? 501 : 502).json({
          ok: false,
          needsScriptUpdate,
          error: needsScriptUpdate
            ? 'Google Drive আপলোড চালু করতে Apps Script কোডটি আপডেট করে নতুন ভার্সন ডিপ্লয় করুন।'
            : msg || 'Google Drive-এ ছবি আপলোড করা যায়নি।',
        });
        return;
      }
      res.json({
        ok: true,
        fileId: result.parsed?.fileId || '',
        url: result.parsed?.url || result.parsed?.viewUrl || '',
        name: result.parsed?.name || fileName,
        folderName: result.parsed?.folderName || folderName,
      });
    } catch (err: any) {
      res.status(502).json({
        ok: false,
        error: err?.message || 'Google Drive সার্ভারে সংযোগ করা যায়নি।',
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
        if (typeof obj.driveUrl === 'string' && obj.driveUrl.startsWith('https://')) {
          return `${obj.name} (${kb} KB)\n   🔗 ${obj.driveUrl}`;
        }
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
    // Use per-form config if present; otherwise fall back to Admin Settings / env Telegram Bot
    const perForm = store[formId];
    const cfg = perForm ?? (store.livechat_alerts || (() => {
      const envTok = String(process.env.LIVECHAT_TELEGRAM_BOT_TOKEN || '').trim();
      const envCid = String(process.env.LIVECHAT_TELEGRAM_CHAT_ID || '').trim();
      if (TELEGRAM_TOKEN_RE.test(envTok) && TELEGRAM_CHAT_ID_RE.test(envCid)) {
        return { enabled: true, botToken: envTok, chatId: envCid, updatedAt: '' };
      }
      return undefined;
    })());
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

    const defaultAdminUrl = 'https://livedesk-virid.vercel.app/admin24';
    const rawAdminUrl = String(req.body?.adminUrl || process.env.ADMIN_WEB_URL || process.env.APP_URL || '').trim();
    const safeAdminUrl =
      /^https:\/\/[A-Za-z0-9.\-:\/_?=&%#]+$/.test(rawAdminUrl) || /^http:\/\/localhost(:\d+)?\//.test(rawAdminUrl)
        ? (rawAdminUrl.replace(/\/+$/, '').endsWith('/admin24') ? rawAdminUrl : `${rawAdminUrl.replace(/\/+$/, '')}/admin24`)
        : defaultAdminUrl;

    lines.push('────────────────────');
    lines.push(`🌐 অ্যাডমিন লিংক: ${safeAdminUrl}`);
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

  // ------------------------------------------------------------------
  // Live Chat Google Sheets Auto-Save (Apps Script relay, SSRF-safe)
  // ------------------------------------------------------------------
  const liveChatSheetBuckets = new Map<string, { count: number; resetAt: number }>();
  let liveChatSheetConfig: {
    enabled: boolean;
    sheetTitle: string;
    appsScriptUrl: string;
  } = {
    enabled: true,
    sheetTitle: 'Live Chat SMS',
    appsScriptUrl: DEFAULT_APPS_SCRIPT_URL,
  };

  const LIVE_CHAT_SHEET_FIELDS = [
    { id: 'session_id', label: 'Session ID' },
    { id: 'sender', label: 'প্রেরক (Sender)' },
    { id: 'sender_name', label: 'নাম (Name)' },
    { id: 'contact', label: 'যোগাযোগ / আইডি' },
    { id: 'topic', label: 'বিষয় (Topic)' },
    { id: 'message_type', label: 'ধরন (Type)' },
    { id: 'message', label: 'বার্তা (SMS)' },
    { id: 'form_title', label: 'ফর্ম / উৎস' },
  ];

  const LIVE_CHAT_USERS_SHEET_TITLE = 'Live Chat Users';
  const LIVE_CHAT_USERS_SHEET_FIELDS = [
    { id: 'session_id', label: 'Session ID' },
    { id: 'visitor_name', label: 'কাস্টমারের নাম' },
    { id: 'contact', label: 'যোগাযোগ / আইডি / ফোন' },
    { id: 'topic', label: 'বিষয় (Topic)' },
    { id: 'first_message', label: 'প্রথম বার্তা' },
    { id: 'form_title', label: 'ফর্ম / উৎস' },
  ];
  const loggedChatUserSessions = new Set<string>();

  const sendLiveChatUserRowToAppsScript = async (opts: {
    scriptUrl: string;
    sessionId: string;
    visitorName: string;
    contact: string;
    topic: string;
    firstMessage: string;
    formTitle: string;
  }) => {
    if (!APPS_SCRIPT_URL_RE.test(opts.scriptUrl)) {
      throw new Error('অবৈধ Google Apps Script URL।');
    }
    const data: Record<string, string> = {
      session_id: sanitizeCellValue(opts.sessionId.slice(0, 64)),
      visitor_name: sanitizeCellValue(opts.visitorName.slice(0, 100)),
      contact: sanitizeCellValue(opts.contact.slice(0, 120)),
      topic: sanitizeCellValue(opts.topic.slice(0, 120)),
      first_message: sanitizeCellValue(opts.firstMessage.slice(0, 1000)),
      form_title: sanitizeCellValue(opts.formTitle.slice(0, 140)),
    };
    const fieldLabels: Record<string, string> = {};
    for (const f of LIVE_CHAT_USERS_SHEET_FIELDS) fieldLabels[f.id] = f.label;

    const payload = {
      action: 'submit',
      allowDuplicateUid: false,
      sheetTitle: LIVE_CHAT_USERS_SHEET_TITLE,
      formTitle: LIVE_CHAT_USERS_SHEET_TITLE,
      fields: LIVE_CHAT_USERS_SHEET_FIELDS,
      submission: {
        id: sanitizeCellValue(`usr_${opts.sessionId}`),
        uidValue: sanitizeCellValue(opts.sessionId),
        displayDateTime: formatDhakaNow(),
        status: 'pending',
        data,
        fieldLabels,
      },
    };

    const result = await postToAppsScriptWithRetry(opts.scriptUrl, payload);
    if (!result.ok || result.parsed?.ok === false) {
      throw new Error(result.parsed?.error || 'Google Sheet-এ চ্যাট ইউজার লিস্ট জমা হয়নি।');
    }
    return result.parsed;
  };

  const sendLiveChatRowToAppsScript = async (opts: {
    scriptUrl: string;
    sheetTitle: string;
    rowId: string;
    sessionId: string;
    senderLabel: string;
    senderName: string;
    contact: string;
    topic: string;
    messageType: string;
    text: string;
    formTitle: string;
    status?: string;
  }) => {
    if (!APPS_SCRIPT_URL_RE.test(opts.scriptUrl)) {
      throw new Error('অবৈধ Google Apps Script URL।');
    }
    const safeTitle = sanitizeSheetTitle(opts.sheetTitle || 'Live Chat SMS');
    const data: Record<string, string> = {
      session_id: sanitizeCellValue(opts.sessionId.slice(0, 64)),
      sender: sanitizeCellValue(opts.senderLabel.slice(0, 40)),
      sender_name: sanitizeCellValue(opts.senderName.slice(0, 100)),
      contact: sanitizeCellValue(opts.contact.slice(0, 120)),
      topic: sanitizeCellValue(opts.topic.slice(0, 120)),
      message_type: sanitizeCellValue(opts.messageType.slice(0, 32)),
      message: sanitizeCellValue(opts.text.slice(0, 1800)),
      form_title: sanitizeCellValue(opts.formTitle.slice(0, 140)),
    };
    const fieldLabels: Record<string, string> = {};
    for (const f of LIVE_CHAT_SHEET_FIELDS) fieldLabels[f.id] = f.label;

    const payload = {
      action: 'submit',
      allowDuplicateUid: true,
      sheetTitle: safeTitle,
      formTitle: safeTitle,
      fields: LIVE_CHAT_SHEET_FIELDS,
      submission: {
        // Use unique rowId for uidValue so Apps Script never skips later messages in the same chat session as duplicates
        id: sanitizeCellValue(opts.rowId),
        uidValue: sanitizeCellValue(opts.rowId),
        displayDateTime: formatDhakaNow(),
        status: opts.status || 'pending',
        data,
        fieldLabels,
      },
    };

    const result = await postToAppsScriptWithRetry(opts.scriptUrl, payload);
    if (!result.ok || result.parsed?.ok === false) {
      throw new Error(result.parsed?.error || 'Google Sheet-এ লাইভ চ্যাট SMS জমা হয়নি।');
    }
    return result.parsed;
  };

  app.post('/api/livechat/sheets/config', (req: Request, res: Response) => {
    const enabled = req.body?.enabled !== false;
    const sheetTitle = sanitizeSheetTitle(String(req.body?.sheetTitle || 'Live Chat SMS'));
    const rawUrl = String(req.body?.appsScriptUrl || '').trim();
    const finalUrl = resolveServerAppsScriptUrl(rawUrl);
    liveChatSheetConfig = { enabled, sheetTitle, appsScriptUrl: finalUrl };
    res.json({ ok: true, enabled, sheetTitle });
  });

  app.post('/api/livechat/sheets/log', async (req: Request, res: Response) => {
    const overrideEnabled = req.body?.sheetSyncEnabled;
    if (overrideEnabled === false || (overrideEnabled === undefined && !liveChatSheetConfig.enabled)) {
      res.json({ ok: true, skipped: true, reason: 'disabled' });
      return;
    }

    const sessionId = String(req.body?.sessionId || '').trim().slice(0, 128);
    if (!sessionId || !SAFE_TOKEN_RE.test(sessionId)) {
      res.json({ ok: true, skipped: true, reason: 'invalid_session' });
      return;
    }

    // Per-session rate limit (max 30 SMS logs/min)
    const now = Date.now();
    if (liveChatSheetBuckets.size > 5000) liveChatSheetBuckets.clear();
    const bucket = liveChatSheetBuckets.get(sessionId);
    if (bucket && bucket.resetAt > now) {
      if (bucket.count >= 30) {
        res.status(429).json({ ok: false, error: 'Too many sheet log requests' });
        return;
      }
      bucket.count += 1;
    } else {
      liveChatSheetBuckets.set(sessionId, { count: 1, resetAt: now + 60_000 });
    }

    const senderRaw = String(req.body?.sender || 'visitor').trim().toLowerCase();
    const senderLabel =
      senderRaw === 'agent'
        ? 'এজেন্ট (Admin)'
        : senderRaw === 'system'
        ? 'সিস্টেম / অটো ফর্ম'
        : 'কাস্টমার';
    const senderName = String(req.body?.senderName || 'কাস্টমার').trim().slice(0, 100);
    const contact = String(req.body?.visitorContact || '').trim().slice(0, 120);
    const topic = String(req.body?.topic || 'সাধারণ সাপোর্ট').trim().slice(0, 120);
    const messageType = String(req.body?.messageType || 'text').trim().slice(0, 32);
    const rawText = String(req.body?.text || '').trim().slice(0, 1800);
    const driveUrl = String(req.body?.driveUrl || '').trim();
    const safeDriveUrl = /^https:\/\/(drive\.google\.com|lh3\.googleusercontent\.com)\//.test(driveUrl)
      ? driveUrl
      : '';
    const text = safeDriveUrl
      ? `${rawText || 'স্ক্রিনশট পাঠানো হয়েছে'}\n${safeDriveUrl}`.slice(0, 1800)
      : rawText;
    const formTitle = String(req.body?.formTitle || 'লাইভ চ্যাট').trim().slice(0, 140);
    const rawScriptUrl = String(req.body?.appsScriptUrl || '').trim();
    const scriptUrl = rawScriptUrl
      ? resolveServerAppsScriptUrl(rawScriptUrl)
      : resolveServerAppsScriptUrl(liveChatSheetConfig.appsScriptUrl);
    const sheetTitle = sanitizeSheetTitle(
      String(req.body?.sheetTitle || liveChatSheetConfig.sheetTitle || 'Live Chat SMS'),
    );
    const rowId = `lc_${Date.now().toString(36)}_${randomAlphaNum(6).toLowerCase()}`;

    const isNewChat =
      Boolean(req.body?.isNewChat) ||
      messageType === 'new_chat' ||
      (senderRaw === 'visitor' && !loggedChatUserSessions.has(sessionId));

    try {
      let userListed = false;
      if (isNewChat && !loggedChatUserSessions.has(sessionId)) {
        if (loggedChatUserSessions.size > 5000) loggedChatUserSessions.clear();
        loggedChatUserSessions.add(sessionId);
        try {
          const usrRes = await sendLiveChatUserRowToAppsScript({
            scriptUrl,
            sessionId,
            visitorName: senderName,
            contact,
            topic,
            firstMessage: text || (messageType === 'image' ? 'স্ক্রিনশট পাঠানো হয়েছে' : 'নতুন চ্যাট শুরু হয়েছে'),
            formTitle,
          });
          userListed = !usrRes?.skipped;
        } catch (usrErr: any) {
          loggedChatUserSessions.delete(sessionId);
          console.warn('Live chat user list sheet log failed:', usrErr?.message || 'unknown');
        }
      }

      const parsed = await sendLiveChatRowToAppsScript({
        scriptUrl,
        sheetTitle,
        rowId,
        sessionId,
        senderLabel,
        senderName,
        contact,
        topic,
        messageType,
        text: text || (messageType === 'image' ? 'স্ক্রিনশট পাঠানো হয়েছে' : ''),
        formTitle,
        status: senderRaw === 'agent' ? 'approved' : 'pending',
      });
      res.json({
        ok: true,
        logged: !parsed?.skipped,
        skipped: Boolean(parsed?.skipped),
        userListed,
        sheetTitle,
        usersSheetTitle: LIVE_CHAT_USERS_SHEET_TITLE,
      });
    } catch (err: any) {
      console.warn('Live chat sheet log failed:', err?.message || 'unknown');
      res.status(502).json({ ok: false, error: err?.message || 'Google Sheet-এ SMS সেভ করা যায়নি।' });
    }
  });

  app.post('/api/livechat/sheets/test', async (req: Request, res: Response) => {
    const rawScriptUrl = String(req.body?.appsScriptUrl || '').trim();
    const scriptUrl = rawScriptUrl
      ? resolveServerAppsScriptUrl(rawScriptUrl)
      : resolveServerAppsScriptUrl(liveChatSheetConfig.appsScriptUrl);
    const sheetTitle = sanitizeSheetTitle(
      String(req.body?.sheetTitle || liveChatSheetConfig.sheetTitle || 'Live Chat SMS'),
    );
    try {
      await sendLiveChatRowToAppsScript({
        scriptUrl,
        sheetTitle,
        rowId: `lctest_${Date.now().toString(36)}`,
        sessionId: 'TEST_SESSION',
        senderLabel: 'সিস্টেম টেস্ট',
        senderName: 'Admin Test',
        contact: '—',
        topic: 'Google Sheet সংযোগ যাচাই',
        messageType: 'text',
        text: 'লাইভ চ্যাট SMS Google Sheet সংযোগ সফল হয়েছে!',
        formTitle: 'Live Chat Test',
        status: 'approved',
      });
      res.json({ ok: true, sheetTitle });
    } catch (err: any) {
      res.status(502).json({ ok: false, error: err?.message || 'টেস্ট সারি পাঠানো যায়নি।' });
    }
  });

  // ------------------------------------------------------------------
  // Live Chat Telegram Alerts + Interactive Form Sending from Telegram
  // ------------------------------------------------------------------
  const FORM_SLUG_RE = /^[a-zA-Z0-9_\-]{2,64}$/;
  const liveChatAlertBuckets = new Map<string, { count: number; resetAt: number }>();

  interface SyncedPublicForm {
    slug: string;
    title: string;
  }
  interface CallbackTarget {
    sessionId: string;
    visitorName: string;
    formSlug: string;
    formTitle: string;
    createdAt: number;
  }
  interface PendingTelegramFormCommand {
    commandId: string;
    sessionId: string;
    visitorName: string;
    formSlug: string;
    formTitle: string;
    prompt: string;
    createdAt: number;
  }

  let telegramPublicForms: SyncedPublicForm[] = [];
  const recentLiveChatSessions = new Map<
    string,
    { sessionId: string; visitorName: string; visitorContact: string; topic: string; lastAt: number }
  >();
  const tgCallbackMap = new Map<string, CallbackTarget>();
  const tgMessageToSession = new Map<number, { sessionId: string; visitorName: string }>();
  const pendingTelegramFormCommands = new Map<string, PendingTelegramFormCommand>();

  const pruneTelegramMaps = () => {
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const [k, v] of pendingTelegramFormCommands) {
      if (v.createdAt < cutoff) pendingTelegramFormCommands.delete(k);
    }
    if (tgCallbackMap.size > 2000) {
      const oldest = Array.from(tgCallbackMap.keys()).slice(0, 500);
      for (const k of oldest) tgCallbackMap.delete(k);
    }
    if (tgMessageToSession.size > 1000) {
      const oldest = Array.from(tgMessageToSession.keys()).slice(0, 250);
      for (const k of oldest) tgMessageToSession.delete(k);
    }
    if (recentLiveChatSessions.size > 500) {
      const oldest = Array.from(recentLiveChatSessions.keys()).slice(0, 150);
      for (const k of oldest) recentLiveChatSessions.delete(k);
    }
  };

  const resolveLiveChatTelegramConfig = () => {
    const stored = readTelegramStore().livechat_alerts;
    if (stored) {
      if (
        stored.enabled &&
        TELEGRAM_TOKEN_RE.test(stored.botToken) &&
        TELEGRAM_CHAT_ID_RE.test(stored.chatId)
      ) {
        return { enabled: true, botToken: stored.botToken, chatId: stored.chatId, source: 'saved' as const };
      }
      if (!stored.enabled) {
        return { enabled: false, botToken: '', chatId: '', source: 'saved' as const };
      }
    }
    const envToken = String(process.env.LIVECHAT_TELEGRAM_BOT_TOKEN || '').trim();
    const envChatId = String(process.env.LIVECHAT_TELEGRAM_CHAT_ID || '').trim();
    if (TELEGRAM_TOKEN_RE.test(envToken) && TELEGRAM_CHAT_ID_RE.test(envChatId)) {
      return { enabled: true, botToken: envToken, chatId: envChatId, source: 'env' as const };
    }
    return { enabled: false, botToken: '', chatId: '', source: 'none' as const };
  };

  const sendTelegramRichMessage = async (
    botToken: string,
    chatId: string,
    text: string,
    extra?: { reply_markup?: unknown; reply_to_message_id?: number },
  ): Promise<number | null> => {
    const apiUrl = `https://api.telegram.org/bot${botToken}/sendMessage`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const body: Record<string, unknown> = {
        chat_id: chatId,
        text: text.slice(0, 3900),
        disable_web_page_preview: true,
        ...(extra?.reply_markup ? { reply_markup: extra.reply_markup } : {}),
        ...(extra?.reply_to_message_id ? { reply_to_message_id: extra.reply_to_message_id } : {}),
      };
      const upstream = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(body),
      });
      const data = await upstream.json().catch(() => null);
      if (!upstream.ok || !data?.ok) {
        throw new Error(data?.description || 'Telegram API বার্তা পাঠাতে পারেনি।');
      }
      return typeof data?.result?.message_id === 'number' ? data.result.message_id : null;
    } finally {
      clearTimeout(timer);
    }
  };

  const answerTelegramCallback = async (botToken: string, callbackQueryId: string, text: string) => {
    const apiUrl = `https://api.telegram.org/bot${botToken}/answerCallbackQuery`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          callback_query_id: callbackQueryId,
          text: text.slice(0, 180),
          show_alert: false,
        }),
      });
    } catch {
      // ignore non-fatal callback answer error
    } finally {
      clearTimeout(timer);
    }
  };

  const enqueueTelegramFormCommand = (opts: {
    sessionId: string;
    visitorName: string;
    formSlug: string;
    formTitle: string;
    prompt?: string;
  }): PendingTelegramFormCommand => {
    pruneTelegramMaps();
    const commandId = `tgf_${Date.now().toString(36)}_${randomAlphaNum(6).toLowerCase()}`;
    const cmd: PendingTelegramFormCommand = {
      commandId,
      sessionId: opts.sessionId,
      visitorName: opts.visitorName || 'কাস্টমার',
      formSlug: opts.formSlug,
      formTitle: opts.formTitle || 'অনলাইন ফর্ম',
      prompt:
        (opts.prompt || '').trim() ||
        `সাপোর্ট টিম আপনার জন্য "${opts.formTitle || 'অনলাইন ফর্ম'}" ফর্মটি পাঠিয়েছে। অনুগ্রহ করে পূরণ করে সাবমিট করুন।`,
      createdAt: Date.now(),
    };
    pendingTelegramFormCommands.set(commandId, cmd);
    return cmd;
  };

  const buildInlineFormKeyboard = (sessionId: string, visitorName: string) => {
    if (telegramPublicForms.length === 0) return undefined;
    const rows: Array<Array<{ text: string; callback_data: string }>> = [];
    const maxButtons = Math.min(telegramPublicForms.length, 6);
    for (let i = 0; i < maxButtons; i++) {
      const f = telegramPublicForms[i];
      const shortCode = crypto.randomBytes(4).toString('hex');
      tgCallbackMap.set(shortCode, {
        sessionId,
        visitorName,
        formSlug: f.slug,
        formTitle: f.title,
        createdAt: Date.now(),
      });
      rows.push([
        {
          text: `📋 ফর্ম পাঠান: ${f.title.slice(0, 28)}`,
          callback_data: `sf:${shortCode}`,
        },
      ]);
    }
    return { inline_keyboard: rows };
  };

  // Telegram Bot getUpdates Poller (receives button taps & /send commands securely)
  let tgUpdateOffset = 0;
  let isPollingTelegram = false;
  let tgPollPausedUntil = 0;

  const isAuthorizedTelegramChat = (resolvedChatId: string, candidateId: string): boolean => {
    if (!candidateId) return false;
    return String(candidateId).trim() === String(resolvedChatId).trim();
  };

  const pollTelegramUpdatesOnce = async () => {
    if (isPollingTelegram || Date.now() < tgPollPausedUntil) return;
    const resolved = resolveLiveChatTelegramConfig();
    if (!resolved.enabled) return;

    isPollingTelegram = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const url = `https://api.telegram.org/bot${resolved.botToken}/getUpdates?offset=${tgUpdateOffset}&timeout=0&limit=20&allowed_updates=${encodeURIComponent(
        JSON.stringify(['message', 'callback_query']),
      )}`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.status === 409) {
        // Webhook or another poller active — pause quietly for 30s
        tgPollPausedUntil = Date.now() + 30_000;
        return;
      }
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (!data?.ok || !Array.isArray(data.result)) return;

      for (const upd of data.result) {
        if (typeof upd?.update_id === 'number' && upd.update_id >= tgUpdateOffset) {
          tgUpdateOffset = upd.update_id + 1;
        }

        // 1) Inline button tap: "sf:<shortCode>"
        if (upd?.callback_query) {
          const cb = upd.callback_query;
          const cbId = String(cb.id || '');
          const cbChatId = String(cb.message?.chat?.id ?? '');
          const cbFromId = String(cb.from?.id ?? '');
          if (
            !isAuthorizedTelegramChat(resolved.chatId, cbChatId) &&
            !isAuthorizedTelegramChat(resolved.chatId, cbFromId)
          ) {
            await answerTelegramCallback(resolved.botToken, cbId, 'অননুমোদিত অ্যাক্সেস।');
            continue;
          }
          const cbData = String(cb.data || '');
          if (cbData.startsWith('sf:')) {
            const code = cbData.slice(3);
            const target = tgCallbackMap.get(code);
            if (!target) {
              await answerTelegramCallback(
                resolved.botToken,
                cbId,
                'বাটনের মেয়াদ শেষ হয়েছে। /forms লিখে নতুন করে পাঠান।',
              );
              continue;
            }
            enqueueTelegramFormCommand({
              sessionId: target.sessionId,
              visitorName: target.visitorName,
              formSlug: target.formSlug,
              formTitle: target.formTitle,
            });
            await answerTelegramCallback(
              resolved.botToken,
              cbId,
              `✅ "${target.formTitle}" ফর্মটি লাইভ চ্যাটে পাঠানো হচ্ছে...`,
            );
            await sendTelegramRichMessage(
              resolved.botToken,
              resolved.chatId,
              `📤 "${target.formTitle}" ফর্মটি ${target.visitorName}-এর লাইভ চ্যাটে পাঠানো হচ্ছে...`,
              typeof cb.message?.message_id === 'number'
                ? { reply_to_message_id: cb.message.message_id }
                : undefined,
            ).catch(() => {});
          }
          continue;
        }

        // 2) Text command from authorized chat: /forms, /chats, /send, /help
        const msg = upd?.message;
        if (msg && typeof msg.text === 'string') {
          const msgChatId = String(msg.chat?.id ?? '');
          const msgFromId = String(msg.from?.id ?? '');
          if (
            !isAuthorizedTelegramChat(resolved.chatId, msgChatId) &&
            !isAuthorizedTelegramChat(resolved.chatId, msgFromId)
          ) {
            continue;
          }
          const rawText = msg.text.trim();
          const replyMsgId =
            typeof msg.reply_to_message?.message_id === 'number'
              ? msg.reply_to_message.message_id
              : undefined;

          if (rawText === '/start' || rawText === '/help') {
            const helpMsg = [
              '🤖 লাইভ চ্যাট ফর্ম কমান্ড তালিকা:',
              '• /forms — সব সক্রিয় পাবলিক ফর্ম দেখুন',
              '• /send 1 — সর্বশেষ চ্যাটে ১ নং ফর্ম পাঠান',
              '• /send <slug> — নির্দিষ্ট ফর্ম পাঠান',
              '• /chats — সাম্প্রতিক লাইভ চ্যাট দেখুন',
              '',
              '💡 যেকোনো কাস্টমার নোটিফিকেশনে Reply করে /send 1 লিখলে সেই কাস্টমারের চ্যাটেই ফর্ম যাবে!',
            ].join('\n');
            await sendTelegramRichMessage(resolved.botToken, resolved.chatId, helpMsg, {
              reply_to_message_id: msg.message_id,
            }).catch(() => {});
          } else if (rawText === '/forms') {
            if (telegramPublicForms.length === 0) {
              await sendTelegramRichMessage(
                resolved.botToken,
                resolved.chatId,
                '⚠️ এখনো কোনো সক্রিয় পাবলিক ফর্ম সিঙ্ক হয়নি। অ্যাডমিন প্যানেলটি একবার ওপেন করুন।',
                { reply_to_message_id: msg.message_id },
              ).catch(() => {});
            } else {
              const list = telegramPublicForms
                .map((f, i) => `${i + 1}. ${f.title}\n   কমান্ড: /send ${i + 1}`)
                .join('\n');
              await sendTelegramRichMessage(
                resolved.botToken,
                resolved.chatId,
                `📋 সক্রিয় পাবলিক ফর্ম সমূহ:\n\n${list}`,
                { reply_to_message_id: msg.message_id },
              ).catch(() => {});
            }
          } else if (rawText === '/chats') {
            const recent = Array.from(recentLiveChatSessions.values())
              .sort((a, b) => b.lastAt - a.lastAt)
              .slice(0, 5);
            if (recent.length === 0) {
              await sendTelegramRichMessage(
                resolved.botToken,
                resolved.chatId,
                'এখনো কোনো সাম্প্রতিক লাইভ চ্যাট পাওয়া যায়নি।',
                { reply_to_message_id: msg.message_id },
              ).catch(() => {});
            } else {
              const list = recent
                .map(
                  (s, i) =>
                    `${i + 1}. ${s.visitorName}${s.visitorContact ? ` (${s.visitorContact})` : ''}\n   বিষয়: ${s.topic || 'সাধারণ'}`,
                )
                .join('\n');
              await sendTelegramRichMessage(
                resolved.botToken,
                resolved.chatId,
                `💬 সাম্প্রতিক চ্যাটসমূহ:\n\n${list}`,
                { reply_to_message_id: msg.message_id },
              ).catch(() => {});
            }
          } else if (rawText.startsWith('/send ')) {
            const arg = rawText.slice(6).trim();
            const numIdx = /^\d+$/.test(arg) ? Number(arg) - 1 : -1;
            const form =
              numIdx >= 0 && numIdx < telegramPublicForms.length
                ? telegramPublicForms[numIdx]
                : telegramPublicForms.find((f) => f.slug.toLowerCase() === arg.toLowerCase());

            if (!form) {
              await sendTelegramRichMessage(
                resolved.botToken,
                resolved.chatId,
                '⚠️ ফর্মটি পাওয়া যায়নি। সঠিক তালিকা দেখতে /forms লিখুন।',
                { reply_to_message_id: msg.message_id },
              ).catch(() => {});
              continue;
            }

            let targetSession: { sessionId: string; visitorName: string } | undefined;
            if (replyMsgId && tgMessageToSession.has(replyMsgId)) {
              targetSession = tgMessageToSession.get(replyMsgId);
            } else {
              const latest = Array.from(recentLiveChatSessions.values()).sort(
                (a, b) => b.lastAt - a.lastAt,
              )[0];
              if (latest) {
                targetSession = { sessionId: latest.sessionId, visitorName: latest.visitorName };
              }
            }

            if (!targetSession) {
              await sendTelegramRichMessage(
                resolved.botToken,
                resolved.chatId,
                '⚠️ কোনো সক্রিয় লাইভ চ্যাট সেশন পাওয়া যায়নি।',
                { reply_to_message_id: msg.message_id },
              ).catch(() => {});
              continue;
            }

            enqueueTelegramFormCommand({
              sessionId: targetSession.sessionId,
              visitorName: targetSession.visitorName,
              formSlug: form.slug,
              formTitle: form.title,
            });
            await sendTelegramRichMessage(
              resolved.botToken,
              resolved.chatId,
              `📤 "${form.title}" ফর্মটি ${targetSession.visitorName}-এর লাইভ চ্যাটে পাঠানো হচ্ছে...`,
              { reply_to_message_id: msg.message_id },
            ).catch(() => {});
          }
        }
      }
    } catch {
      // ignore transient network timeout
    } finally {
      clearTimeout(timer);
      isPollingTelegram = false;
    }
  };

  const tgPollInterval = setInterval(() => {
    void pollTelegramUpdatesOnce();
  }, 3000);
  if (typeof tgPollInterval.unref === 'function') tgPollInterval.unref();

  app.get('/api/livechat/telegram/status', (_req: Request, res: Response) => {
    const resolved = resolveLiveChatTelegramConfig();
    res.json({
      ok: true,
      configured: resolved.enabled,
      source: resolved.source,
      syncedFormsCount: telegramPublicForms.length,
    });
  });

  app.post('/api/livechat/telegram/sync-forms', (req: Request, res: Response) => {
    const rawList = Array.isArray(req.body?.forms) ? req.body.forms : [];
    const cleaned: SyncedPublicForm[] = [];
    const seen = new Set<string>();
    for (const item of rawList) {
      if (cleaned.length >= 20) break;
      const slug = String(item?.slug || '').trim();
      const title = String(item?.title || slug).trim().slice(0, 80);
      if (!FORM_SLUG_RE.test(slug) || seen.has(slug)) continue;
      seen.add(slug);
      cleaned.push({ slug, title });
    }
    telegramPublicForms = cleaned;
    res.json({ ok: true, count: telegramPublicForms.length });
  });

  app.get('/api/livechat/telegram/pending', (req: Request, res: Response) => {
    pruneTelegramMaps();
    const sessionId = String(req.query?.sessionId || '').trim();
    if (!sessionId || !SAFE_TOKEN_RE.test(sessionId)) {
      res.json({ ok: true, commands: [] });
      return;
    }
    const matched = Array.from(pendingTelegramFormCommands.values())
      .filter((c) => c.sessionId === sessionId)
      .map((c) => ({
        commandId: c.commandId,
        sessionId: c.sessionId,
        formSlug: c.formSlug,
        formTitle: c.formTitle,
        prompt: c.prompt,
      }));
    res.json({ ok: true, commands: matched });
  });

  app.get('/api/livechat/telegram/pending-admin', (req: Request, res: Response) => {
    if (String(req.headers['x-requested-with'] || '') !== 'formflow-admin') {
      res.status(403).json({ ok: false, commands: [] });
      return;
    }
    pruneTelegramMaps();
    const items = Array.from(pendingTelegramFormCommands.values()).map((c) => ({
      commandId: c.commandId,
      sessionId: c.sessionId,
      visitorName: c.visitorName,
      formSlug: c.formSlug,
      formTitle: c.formTitle,
      prompt: c.prompt,
      createdAt: c.createdAt,
    }));
    res.json({ ok: true, commands: items });
  });

  app.post('/api/livechat/telegram/ack', async (req: Request, res: Response) => {
    const commandId = String(req.body?.commandId || '').trim();
    const sessionId = String(req.body?.sessionId || '').trim();
    const cmd = pendingTelegramFormCommands.get(commandId);
    if (!cmd || cmd.sessionId !== sessionId) {
      res.json({ ok: true, alreadyAcked: true });
      return;
    }
    pendingTelegramFormCommands.delete(commandId);

    const resolved = resolveLiveChatTelegramConfig();
    if (resolved.enabled) {
      sendTelegramRichMessage(
        resolved.botToken,
        resolved.chatId,
        `✅ "${cmd.formTitle}" ফর্মটি ${cmd.visitorName}-এর লাইভ চ্যাটে সফলভাবে পৌঁছেছে!`,
      ).catch(() => {});
    }
    res.json({ ok: true, acked: true });
  });

  app.post('/api/livechat/telegram/notify', async (req: Request, res: Response) => {
    const resolved = resolveLiveChatTelegramConfig();
    const sessionId = String(req.body?.sessionId || '').trim().slice(0, 128);
    if (!sessionId || !SAFE_TOKEN_RE.test(sessionId)) {
      res.json({ ok: true, skipped: true, reason: 'invalid_session' });
      return;
    }

    const visitorName = String(req.body?.visitorName || 'কাস্টমার').trim().slice(0, 100);
    const visitorContact = String(req.body?.visitorContact || '').trim().slice(0, 120);
    const topic = String(req.body?.topic || '').trim().slice(0, 120);
    const messageType = String(req.body?.messageType || 'text').trim().slice(0, 24);
    const isNewChat = Boolean(req.body?.isNewChat) || messageType === 'new_chat';
    const text = String(req.body?.text || '').trim().slice(0, 1500);

    // Track session so /send <n> works even if admin replies later
    recentLiveChatSessions.set(sessionId, {
      sessionId,
      visitorName,
      visitorContact,
      topic,
      lastAt: Date.now(),
    });

    if (!isNewChat) {
      res.json({ ok: true, skipped: true, reason: 'new_chat_only' });
      return;
    }

    if (!resolved.enabled) {
      console.warn('Live chat Telegram alert skipped: Telegram Bot Token / Chat ID not configured in Admin Settings.');
      res.json({ ok: true, skipped: true, reason: 'not_configured' });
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
    const defaultAdminUrl = 'https://livedesk-virid.vercel.app/admin24';
    const rawAdminUrl = String(req.body?.adminUrl || process.env.ADMIN_WEB_URL || process.env.APP_URL || '').trim();
    const safeAdminUrl =
      /^https:\/\/[A-Za-z0-9.\-:\/_?=&%#]+$/.test(rawAdminUrl) || /^http:\/\/localhost(:\d+)?\//.test(rawAdminUrl)
        ? (rawAdminUrl.replace(/\/+$/, '').endsWith('/admin24') ? rawAdminUrl : `${rawAdminUrl.replace(/\/+$/, '')}/admin24`)
        : defaultAdminUrl;

    lines.push('────────────────────');
    lines.push(`🆔 সেশন: ${sessionId.slice(0, 24)}`);
    lines.push(`🌐 অ্যাডমিন লিংক: ${safeAdminUrl}`);
    if (telegramPublicForms.length > 0) {
      lines.push('📌 নিচের বাটনে ট্যাপ করে সরাসরি লাইভ চ্যাটে ফর্ম পাঠান।');
    } else {
      lines.push('✅ অ্যাডমিন প্যানেলের লাইভ চ্যাট থেকে উত্তর দিন।');
    }

    const replyMarkup = buildInlineFormKeyboard(sessionId, visitorName);

    try {
      const tgMessageId = await sendTelegramRichMessage(
        resolved.botToken,
        resolved.chatId,
        lines.join('\n'),
        replyMarkup ? { reply_markup: replyMarkup } : undefined,
      );
      if (tgMessageId !== null) {
        tgMessageToSession.set(tgMessageId, { sessionId, visitorName });
      }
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
