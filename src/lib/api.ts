import type { DynamicForm, GeneratedUidPayload } from '../types/form';
import { getAccessToken } from './firebase';
import { formatDhakaDateTime, validateDynamicField } from './validation';

function getAuthHeaders(): Record<string, string> {
  const token = getAccessToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function tryParseJson(res: Response): Promise<any | null> {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function randomChars(chars: string, length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) out += chars[bytes[i] % chars.length];
  return out;
}

function buildFallbackUid(formatPattern: string, prefix: string, randomLength: number): string {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const yy = yyyy.slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const safePrefix = (prefix || 'ORD').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'ORD';
  const pattern = formatPattern || '{PREFIX}-{YYYY}-{RAND6}';
  let uid = pattern
    .replace(/\{PREFIX\}/gi, safePrefix)
    .replace(/\{YYYY\}/gi, yyyy)
    .replace(/\{YY\}/gi, yy)
    .replace(/\{MM\}/gi, mm)
    .replace(/\{DD\}/gi, dd)
    .replace(/\{RAND(\d+)\}/gi, (_m, n) => randomChars('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', Math.min(Math.max(Number(n) || randomLength, 3), 12)))
    .replace(/\{NUM(\d+)\}/gi, (_m, n) => randomChars('0123456789', Math.min(Math.max(Number(n) || 6, 3), 12)))
    .replace(/\{SEQ(\d+)\}/gi, (_m, n) => randomChars('0123456789', Math.min(Math.max(Number(n) || 4, 3), 12)));
  if (uid === pattern) {
    uid = `${safePrefix}-${yyyy}-${randomChars('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', randomLength)}`;
  }
  return uid.slice(0, 80);
}

async function hashTextSha256(text: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = new TextEncoder().encode(text);
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // ignore fallback
  }
  return `h_${Date.now().toString(36)}_${randomChars('abcdef0123456789', 16)}`;
}

async function buildFallbackValidation(params: {
  formId: string;
  fields: DynamicForm['fields'];
  values: Record<string, any>;
  uidTokens: Record<string, { uid: string; signature: string; issuedAt: number }>;
  idempotencyKey: string;
}) {
  const fieldErrors: Record<string, string> = {};
  const sanitizedData: Record<string, any> = {};
  let uidValue = '';
  let uidSignature = '';
  const dedupeParts: string[] = [params.formId];

  for (const field of params.fields || []) {
    const rawVal = params.values?.[field.id];
    const err = validateDynamicField(field, rawVal ?? '', params.values || {}, params.fields || []);
    if (err) {
      fieldErrors[field.id] = err;
      continue;
    }

    if (field.type === 'password' || field.type === 'confirm_password') {
      sanitizedData[field.id] = typeof rawVal === 'string' ? rawVal.trim() : '';
      continue;
    }

    if (field.type === 'auto_id') {
      const str = typeof rawVal === 'string' ? rawVal.trim() : '';
      const tok = params.uidTokens?.[field.id];
      sanitizedData[field.id] = str;
      if (str && !uidValue) {
        uidValue = str;
        uidSignature = tok?.signature || `local_${str}`;
      }
      if (str) dedupeParts.push(`uid:${str}`);
      continue;
    }

    if (field.type === 'file' || field.type === 'image') {
      if (rawVal && typeof rawVal === 'object' && rawVal.__kind === 'file') {
        sanitizedData[field.id] = {
          __kind: 'file',
          name: String(rawVal.name || '').slice(0, 180),
          size: Number(rawVal.size || 0),
          type: String(rawVal.type || 'application/octet-stream').slice(0, 100),
          ...(rawVal.previewDataUrl ? { previewDataUrl: String(rawVal.previewDataUrl) } : {}),
          ...(rawVal.driveUrl ? { driveUrl: String(rawVal.driveUrl) } : {}),
          ...(rawVal.driveFileId ? { driveFileId: String(rawVal.driveFileId) } : {}),
        };
      } else {
        sanitizedData[field.id] = null;
      }
      continue;
    }

    if (field.type === 'checkbox') {
      sanitizedData[field.id] = Array.isArray(rawVal) ? rawVal : Boolean(rawVal);
      continue;
    }

    const cleanStr = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();
    sanitizedData[field.id] = cleanStr;
    if ((field.type === 'mobile' || field.type === 'email') && cleanStr) {
      dedupeParts.push(`${field.type}:${cleanStr.toLowerCase()}`);
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      sanitizedData: {},
      uidValue: '',
      uidSignature: '',
      dedupeHash: '',
      displayDateTime: '',
      fieldErrors,
      error: 'অনুগ্রহ করে লাল চিহ্নিত ফিল্ডগুলো সঠিকভাবে পূরণ করুন।',
    };
  }

  const dedupeHash = (await hashTextSha256(dedupeParts.join('|'))).slice(0, 64);
  return {
    ok: true,
    sanitizedData,
    uidValue,
    uidSignature,
    dedupeHash,
    displayDateTime: formatDhakaDateTime(new Date()),
  };
}

export async function requestServerUid(params: {
  formId: string;
  fieldId: string;
  formatPattern?: string;
  prefix?: string;
  randomLength?: number;
}): Promise<GeneratedUidPayload> {
  try {
    const res = await fetch('/api/uid/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await tryParseJson(res);
    if (res.ok && data?.uid) {
      return data as GeneratedUidPayload;
    }
  } catch {
    // Fallback below when backend route is unreachable (e.g. static Vercel hosting)
  }

  const uid = buildFallbackUid(
    params.formatPattern || '{PREFIX}-{YYYY}-{RAND6}',
    params.prefix || 'ORD',
    params.randomLength || 6,
  );
  return {
    uid,
    signature: `local_${await hashTextSha256(`${params.formId}:${params.fieldId}:${uid}`)}`.slice(0, 64),
    issuedAt: Date.now(),
    formatUsed: params.formatPattern || '{PREFIX}-{YYYY}-{RAND6}',
  };
}

export async function validateSubmissionOnServer(params: {
  formId: string;
  fields: DynamicForm['fields'];
  values: Record<string, any>;
  uidTokens: Record<string, { uid: string; signature: string; issuedAt: number }>;
  idempotencyKey: string;
  preventDuplicates?: boolean;
}): Promise<{
  ok: boolean;
  sanitizedData: Record<string, any>;
  uidValue: string;
  uidSignature: string;
  dedupeHash: string;
  displayDateTime: string;
  fieldErrors?: Record<string, string>;
  error?: string;
}> {
  try {
    const res = await fetch('/api/submissions/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await tryParseJson(res);
    if (data && typeof data.ok === 'boolean') {
      if (!res.ok) {
        return {
          ok: false,
          sanitizedData: {},
          uidValue: '',
          uidSignature: '',
          dedupeHash: '',
          displayDateTime: '',
          fieldErrors: data?.fieldErrors,
          error: data?.error || 'তথ্য যাচাইকরণে সমস্যা হয়েছে।',
        };
      }
      return data;
    }
  } catch {
    // Fallback below when /api/submissions/validate is unreachable
  }

  return buildFallbackValidation(params);
}

export async function createFormSpreadsheet(params: {
  title: string;
  sheetTitle: string;
  fields: DynamicForm['fields'];
}): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetTitle: string;
  sheetId: number;
  headers: string[];
}> {
  const res = await fetch('/api/sheets/create-spreadsheet', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'নতুন Google Sheet তৈরি করা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function addFormWorksheet(params: {
  spreadsheetId: string;
  sheetTitle: string;
  fields: DynamicForm['fields'];
}): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetTitle: string;
  sheetId: number;
  headers: string[];
}> {
  const res = await fetch('/api/sheets/add-worksheet', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'নতুন Worksheet তৈরি করা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function fetchSpreadsheetMetadata(spreadsheetId: string): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  properties: { title: string };
  sheets: Array<{ properties: { sheetId: number; title: string } }>;
}> {
  const res = await fetch(
    `/api/sheets/metadata?spreadsheetId=${encodeURIComponent(spreadsheetId)}`,
    { headers: getAuthHeaders() },
  );
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'Spreadsheet তথ্য আনা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function syncSheetHeaders(params: {
  spreadsheetId: string;
  sheetTitle: string;
  fields: DynamicForm['fields'];
}): Promise<{ headers: string[]; addedColumns: number }> {
  const res = await fetch('/api/sheets/sync-headers', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'Google Sheets কলাম আপডেট করা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function syncSubmissionsBatchToSheet(params: {
  spreadsheetId: string;
  sheetTitle: string;
  fields: DynamicForm['fields'];
  submissions: Array<{
    id: string;
    uidValue?: string;
    displayDateTime: string;
    status: string;
    data: Record<string, any>;
    fieldLabels?: Record<string, string>;
  }>;
}): Promise<{
  synced: Array<{ id: string; rowNumber: number; alreadyExists: boolean }>;
  appendedCount: number;
  skipped: number;
  headers: string[];
}> {
  const res = await fetch('/api/sheets/sync-batch', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'Google Sheets-এ অর্ডার সিঙ্ক করা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function updateSheetRowStatus(params: {
  spreadsheetId: string;
  sheetTitle: string;
  submissionId: string;
  status: string;
}): Promise<{ ok: boolean; rowNumber: number; statusLabel: string }> {
  const res = await fetch('/api/sheets/update-status', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'Google Sheet-এ স্ট্যাটাস আপডেট করা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

// ------------------------------------------------------------------
// Google Apps Script Web App Integration (No OAuth Popup Required)
// ------------------------------------------------------------------
export const LEGACY_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbw8SvgT7kX4svzIUf1VIjqbpbBV_Mv9oCZ0aD2nSQk4xfFyNxuIurBRzg3JuAymr9a8/exec';
export const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbwUvzELAhIN-jlLrAMHoPqqtf5piFsxIW3dUO3675yj97Aix0nPEOQpPYXd8rFwl6Fw/exec';
export const DEFAULT_SPREADSHEET_ID = '1JMjS6-lqCVA8lwVuSo0PEebjyXmlYVd2Z6Bh4H8EJeo';
export const DEFAULT_SPREADSHEET_URL =
  'https://docs.google.com/spreadsheets/d/1JMjS6-lqCVA8lwVuSo0PEebjyXmlYVd2Z6Bh4H8EJeo/edit';

const APPS_SCRIPT_URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_\-]+\/exec$/;

export function isValidAppsScriptUrl(url: string): boolean {
  return APPS_SCRIPT_URL_RE.test(String(url || '').trim());
}

export function resolveAppsScriptUrl(customUrl?: string): string {
  const cleaned = String(customUrl || '').trim();
  if (!cleaned || cleaned === LEGACY_APPS_SCRIPT_URL) return DEFAULT_APPS_SCRIPT_URL;
  return isValidAppsScriptUrl(cleaned) ? cleaned : DEFAULT_APPS_SCRIPT_URL;
}

function sanitizeAppsScriptValue(val: unknown): unknown {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && !Array.isArray(val)) {
    const obj = val as Record<string, unknown>;
    if (obj.__kind === 'file') {
      if (
        typeof obj.driveUrl === 'string' &&
        /^https:\/\/(drive\.google\.com|lh3\.googleusercontent\.com)\//.test(obj.driveUrl)
      ) {
        return obj.driveUrl;
      }
      const name = String(obj.name || 'file');
      const kb = Math.max(1, Math.round(Number(obj.size || 0) / 1024));
      return `${name} (${kb} KB)`;
    }
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'previewDataUrl') continue;
      clean[k] = sanitizeAppsScriptValue(v);
    }
    return clean;
  }
  if (Array.isArray(val)) {
    return val.map((item) =>
      typeof item === 'object' && item !== null ? sanitizeAppsScriptValue(item) : item,
    );
  }
  return val;
}

function sanitizeAppsScriptPayload(payload: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { ...payload };
  if (out.submission && typeof out.submission === 'object') {
    out.submission = {
      ...out.submission,
      ...(out.submission.data && typeof out.submission.data === 'object'
        ? { data: sanitizeAppsScriptValue(out.submission.data) }
        : {}),
    };
  }
  if (Array.isArray(out.submissions)) {
    out.submissions = out.submissions.map((sub: any) =>
      sub && typeof sub === 'object'
        ? {
            ...sub,
            ...(sub.data && typeof sub.data === 'object'
              ? { data: sanitizeAppsScriptValue(sub.data) }
              : {}),
          }
        : sub,
    );
  }
  return out;
}

export async function callAppsScript(
  payload: Record<string, any>,
  customUrl?: string,
): Promise<any> {
  const targetUrl = resolveAppsScriptUrl(customUrl);
  if (!isValidAppsScriptUrl(targetUrl)) {
    throw new Error('অবৈধ Google Apps Script URL।');
  }

  const cleanPayload = sanitizeAppsScriptPayload(payload);
  const bodyJson = JSON.stringify({ url: targetUrl, payload: cleanPayload });
  const canKeepAlive = bodyJson.length < 60_000;

  // Try server proxy first (cleanest in full-stack runtime, bypasses browser CORS issues)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const proxyRes = await fetch('/api/apps-script/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(canKeepAlive ? { keepalive: true } : {}),
        body: bodyJson,
      });
      if (proxyRes.status !== 404 && proxyRes.status !== 405) {
        const data = await proxyRes.json().catch(() => null);
        if (proxyRes.ok && data && data.ok !== false) {
          return data;
        }
        if (proxyRes.status >= 400 && proxyRes.status < 500 && proxyRes.status !== 429 && data?.error) {
          throw new Error(data.error);
        }
        if (attempt === 0 && proxyRes.status >= 500) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
        if (data?.error) {
          throw new Error(data.error);
        }
      }
      break;
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (err && msg && !msg.toLowerCase().includes('fetch') && !msg.toLowerCase().includes('network') && !msg.toLowerCase().includes('abort')) {
        throw err;
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
    }
  }

  // Direct fallback for static hosting (e.g. Vercel without Express backend).
  // Uses text/plain so browsers skip CORS OPTIONS preflight against Apps Script.
  const directBody = JSON.stringify(cleanPayload);
  const directRes = await fetch(targetUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    ...(directBody.length < 60_000 ? { keepalive: true } : {}),
    body: directBody,
  });
  const text = await directRes.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Apps Script থেকে সঠিক উত্তর পাওয়া যায়নি।');
  }
  if (!parsed || parsed.ok === false) {
    throw new Error(parsed?.error || 'Google Apps Script অপারেশন ব্যর্থ হয়েছে।');
  }
  return parsed;
}

export async function uploadImageToGoogleDrive(params: {
  dataUrl: string;
  fileName: string;
  mimeType?: string;
  folderName?: string;
  appsScriptUrl?: string;
}): Promise<{ ok: boolean; url?: string; fileId?: string; needsScriptUpdate?: boolean; error?: string }> {
  const targetUrl = resolveAppsScriptUrl(params.appsScriptUrl);
  try {
    const res = await fetch('/api/drive/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: targetUrl,
        dataUrl: params.dataUrl,
        fileName: params.fileName,
        mimeType: params.mimeType || 'image/jpeg',
        folderName: params.folderName || 'FormFlow Images',
      }),
    });
    if (res.status !== 404 && res.status !== 405) {
      const data = await tryParseJson(res);
      if (res.ok && data?.ok && data?.url) {
        return { ok: true, url: String(data.url), fileId: String(data.fileId || '') };
      }
      if (data) {
        return {
          ok: false,
          needsScriptUpdate: Boolean(data?.needsScriptUpdate || res.status === 501),
          error: data?.error || 'Google Drive-এ ছবি আপলোড করা যায়নি।',
        };
      }
    }
  } catch {
    // Fall through to direct Apps Script upload (works on static Vercel hosting)
  }

  try {
    const directData = await callAppsScript(
      {
        action: 'upload_image',
        dataUrl: params.dataUrl,
        fileName: params.fileName,
        mimeType: params.mimeType || 'image/jpeg',
        folderName: params.folderName || 'FormFlow Images',
      },
      targetUrl,
    );
    if (directData?.ok && directData?.url) {
      return { ok: true, url: String(directData.url), fileId: String(directData.fileId || '') };
    }
    return {
      ok: false,
      needsScriptUpdate: String(directData?.error || '').toLowerCase().includes('unknown action'),
      error: directData?.error || 'Google Drive-এ ছবি আপলোড করা যায়নি।',
    };
  } catch (err: any) {
    return {
      ok: false,
      needsScriptUpdate: String(err?.message || '').toLowerCase().includes('unknown action'),
      error: err?.message || 'Google Drive সংযোগ ব্যর্থ হয়েছে।',
    };
  }
}

// ------------------------------------------------------------------
// Telegram Bot Per-Form Notification Helpers
// ------------------------------------------------------------------
export const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_\-]{20,100}$/;
export const TELEGRAM_CHAT_ID_RE = /^-?\d{4,20}$|^@[A-Za-z0-9_]{5,64}$/;

export async function saveTelegramConfigToServer(params: {
  formId: string;
  enabled: boolean;
  botToken: string;
  chatId: string;
}): Promise<boolean> {
  try {
    const res = await fetch('/api/telegram/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (res.status === 404 || res.status === 405) {
      // Static Vercel deployment: Firestore already saved the admin secret safely
      return true;
    }
    const data = await tryParseJson(res);
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}

export async function syncTelegramConfigsBulkToServer(
  configs: Array<{
    formId: string;
    enabled: boolean;
    botToken: string;
    chatId: string;
  }>,
): Promise<number> {
  if (configs.length === 0) return 0;
  try {
    const res = await fetch('/api/telegram/config-bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ configs }),
    });
    const data = await tryParseJson(res);
    return res.ok && data?.ok ? Number(data.synced || 0) : 0;
  } catch {
    return 0;
  }
}

export async function checkTelegramServerStatus(
  formId: string,
): Promise<{ configured: boolean; enabled: boolean }> {
  try {
    const res = await fetch(`/api/telegram/status?formId=${encodeURIComponent(formId)}`);
    const data = await tryParseJson(res);
    if (res.ok && data?.ok) {
      return { configured: Boolean(data.configured), enabled: Boolean(data.enabled) };
    }
  } catch {
    // ignore status check error
  }
  return { configured: false, enabled: false };
}

export async function testTelegramNotification(params: {
  botToken: string;
  chatId: string;
  formTitle: string;
}): Promise<{ ok: boolean; error?: string }> {
  const token = params.botToken.trim();
  const chatId = params.chatId.trim();
  if (!TELEGRAM_TOKEN_RE.test(token)) {
    return { ok: false, error: 'সঠিক Telegram Bot Token লিখুন।' };
  }
  if (!TELEGRAM_CHAT_ID_RE.test(chatId)) {
    return { ok: false, error: 'সঠিক Telegram Chat ID লিখুন।' };
  }
  const adminUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin.replace(/\/+$/, '')}/admin24`
      : 'https://livedesk-virid.vercel.app/admin24';
  try {
    const res = await fetch('/api/telegram/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botToken: token, chatId, formTitle: params.formTitle, adminUrl }),
    });
    const data = await tryParseJson(res);
    if (data && typeof data.ok === 'boolean') {
      return data.ok ? { ok: true } : { ok: false, error: data.error || 'টেস্ট মেসেজ পাঠানো যায়নি।' };
    }
  } catch {
    // Fallback below for static deployments without Express backend
  }

  try {
    const directRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: `✅ Telegram সংযোগ সফল হয়েছে!\n📋 ফর্ম: ${params.formTitle}\n🕒 সময়: ${formatDhakaDateTime(new Date())}\n🌐 অ্যাডমিন লিংক: ${adminUrl}`,
        disable_web_page_preview: true,
      }),
    });
    const directData = await directRes.json().catch(() => null);
    if (directRes.ok && directData?.ok) return { ok: true };
    return { ok: false, error: directData?.description || 'Telegram টেস্ট মেসেজ পাঠানো যায়নি।' };
  } catch {
    return { ok: false, error: 'Telegram সার্ভারে সংযোগ করা যায়নি।' };
  }
}

export async function triggerTelegramOrderAlert(params: {
  formId: string;
  formTitle: string;
  submissionId?: string;
  uidValue: string;
  displayDateTime: string;
  data: Record<string, any>;
  fieldLabels: Record<string, string>;
  fields: Array<{ id: string; label?: string; type?: string }>;
}): Promise<{ ok: boolean; sent?: boolean; skipped?: boolean }> {
  const adminUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin.replace(/\/+$/, '')}/admin24`
      : 'https://livedesk-virid.vercel.app/admin24';
  try {
    const res = await fetch('/api/telegram/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ ...params, adminUrl }),
    });
    const data = await tryParseJson(res);
    if (res.ok && data) {
      return { ok: Boolean(data.ok), sent: Boolean(data.sent), skipped: Boolean(data.skipped) };
    }
    return { ok: false };
  } catch {
    // Non-blocking so form submission always completes smoothly
    return { ok: false };
  }
}

export async function checkLiveChatTelegramStatus(): Promise<{
  configured: boolean;
  source: 'env' | 'saved' | 'none';
  syncedFormsCount?: number;
}> {
  try {
    const res = await fetch('/api/livechat/telegram/status');
    const data = await tryParseJson(res);
    if (res.ok && data?.ok) {
      return {
        configured: Boolean(data.configured),
        source: data.source === 'env' || data.source === 'saved' ? data.source : 'none',
        syncedFormsCount: Number(data.syncedFormsCount || 0),
      };
    }
  } catch {
    // ignore
  }
  return { configured: false, source: 'none', syncedFormsCount: 0 };
}

export async function triggerLiveChatTelegramAlert(params: {
  sessionId: string;
  visitorName: string;
  visitorContact?: string;
  topic?: string;
  text: string;
  messageType?: string;
  isNewChat?: boolean;
}): Promise<{ ok: boolean; sent?: boolean; skipped?: boolean }> {
  const adminUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin.replace(/\/+$/, '')}/admin24`
      : 'https://livedesk-virid.vercel.app/admin24';
  try {
    const res = await fetch('/api/livechat/telegram/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ ...params, adminUrl }),
    });
    const data = await tryParseJson(res);
    if (res.ok && data) {
      return { ok: Boolean(data.ok), sent: Boolean(data.sent), skipped: Boolean(data.skipped) };
    }
    return { ok: false };
  } catch {
    // Non-blocking so visitor chat always sends smoothly
    return { ok: false };
  }
}

export async function syncLiveChatSheetConfigToServer(params: {
  enabled: boolean;
  sheetTitle: string;
  appsScriptUrl?: string;
}): Promise<boolean> {
  try {
    const res = await fetch('/api/livechat/sheets/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await tryParseJson(res);
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}

const LIVE_CHAT_USERS_TAB_FIELDS = [
  { id: 'session_id', label: 'Session ID' },
  { id: 'visitor_name', label: 'কাস্টমারের নাম' },
  { id: 'contact', label: 'যোগাযোগ / আইডি / ফোন' },
  { id: 'topic', label: 'বিষয় (Topic)' },
  { id: 'first_message', label: 'প্রথম বার্তা' },
  { id: 'form_title', label: 'ফর্ম / উৎস' },
];

const LIVE_CHAT_SMS_TAB_FIELDS = [
  { id: 'session_id', label: 'Session ID' },
  { id: 'sender', label: 'প্রেরক (Sender)' },
  { id: 'sender_name', label: 'নাম (Name)' },
  { id: 'contact', label: 'যোগাযোগ / আইডি' },
  { id: 'topic', label: 'বিষয় (Topic)' },
  { id: 'message_type', label: 'ধরন (Type)' },
  { id: 'message', label: 'বার্তা (SMS)' },
  { id: 'form_title', label: 'ফর্ম / উৎস' },
];

function sanitizeSheetCellLocal(raw: string): string {
  const s = String(raw || '').trim();
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export async function logLiveChatSmsToSheet(params: {
  sessionId: string;
  sender: 'visitor' | 'agent' | 'system';
  senderName: string;
  visitorContact?: string;
  topic?: string;
  messageType?: string;
  isNewChat?: boolean;
  text: string;
  driveUrl?: string;
  formTitle?: string;
  sheetSyncEnabled?: boolean;
  sheetTitle?: string;
  appsScriptUrl?: string;
}): Promise<{ ok: boolean; logged?: boolean; skipped?: boolean; userListed?: boolean }> {
  if (params.sheetSyncEnabled === false) {
    return { ok: true, skipped: true };
  }
  try {
    const res = await fetch('/api/livechat/sheets/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(params),
    });
    if (res.status !== 404 && res.status !== 405) {
      const data = await tryParseJson(res);
      if (res.ok && data) {
        return {
          ok: Boolean(data.ok),
          logged: Boolean(data.logged),
          skipped: Boolean(data.skipped),
          userListed: Boolean(data.userListed),
        };
      }
      if (data?.ok === false) {
        return { ok: false };
      }
    }
  } catch {
    // Fall through to direct Apps Script logging (e.g. static Vercel hosting)
  }

  try {
    const targetUrl = resolveAppsScriptUrl(params.appsScriptUrl);
    const sheetTitle = String(params.sheetTitle || 'Live Chat SMS').trim() || 'Live Chat SMS';
    const senderLabel =
      params.sender === 'agent'
        ? 'এজেন্ট (Admin)'
        : params.sender === 'system'
        ? 'সিস্টেম / অটো ফর্ম'
        : 'কাস্টমার';
    const safeDriveUrl =
      params.driveUrl && /^https:\/\/(drive\.google\.com|lh3\.googleusercontent\.com)\//.test(params.driveUrl)
        ? params.driveUrl
        : '';
    const messageText = safeDriveUrl
      ? `${String(params.text || 'স্ক্রিনশট পাঠানো হয়েছে').trim()}\n${safeDriveUrl}`.slice(0, 1800)
      : String(params.text || '').trim().slice(0, 1800);
    const displayDateTime = formatDhakaDateTime(new Date());
    const isNewChat = Boolean(params.isNewChat) || params.messageType === 'new_chat';

    let userListed = false;
    if (isNewChat) {
      const userLabels: Record<string, string> = {};
      for (const f of LIVE_CHAT_USERS_TAB_FIELDS) userLabels[f.id] = f.label;
      try {
        const usrRes = await callAppsScript(
          {
            action: 'submit',
            allowDuplicateUid: false,
            sheetTitle: 'Live Chat Users',
            formTitle: 'Live Chat Users',
            fields: LIVE_CHAT_USERS_TAB_FIELDS,
            submission: {
              id: `usr_${params.sessionId}`,
              uidValue: params.sessionId,
              displayDateTime,
              status: 'pending',
              data: {
                session_id: sanitizeSheetCellLocal(params.sessionId.slice(0, 64)),
                visitor_name: sanitizeSheetCellLocal(String(params.senderName || 'কাস্টমার').slice(0, 100)),
                contact: sanitizeSheetCellLocal(String(params.visitorContact || '').slice(0, 120)),
                topic: sanitizeSheetCellLocal(String(params.topic || 'সাধারণ সাপোর্ট').slice(0, 120)),
                first_message: sanitizeSheetCellLocal(messageText.slice(0, 1000) || 'নতুন চ্যাট শুরু হয়েছে'),
                form_title: sanitizeSheetCellLocal(String(params.formTitle || 'লাইভ চ্যাট').slice(0, 140)),
              },
              fieldLabels: userLabels,
            },
          },
          targetUrl,
        );
        userListed = Boolean(usrRes?.ok && !usrRes?.skipped);
      } catch {
        // continue logging SMS row even if user list tab hits transient lock
      }
    }

    const smsLabels: Record<string, string> = {};
    for (const f of LIVE_CHAT_SMS_TAB_FIELDS) smsLabels[f.id] = f.label;
    const rowId = `lc_${Date.now().toString(36)}_${randomChars('abcdefghijklmnopqrstuvwxyz0123456789', 6)}`;
    const smsRes = await callAppsScript(
      {
        action: 'submit',
        allowDuplicateUid: true,
        sheetTitle,
        formTitle: sheetTitle,
        fields: LIVE_CHAT_SMS_TAB_FIELDS,
        submission: {
          id: rowId,
          uidValue: rowId,
          displayDateTime,
          status: params.sender === 'agent' ? 'approved' : 'pending',
          data: {
            session_id: sanitizeSheetCellLocal(params.sessionId.slice(0, 64)),
            sender: sanitizeSheetCellLocal(senderLabel),
            sender_name: sanitizeSheetCellLocal(String(params.senderName || 'কাস্টমার').slice(0, 100)),
            contact: sanitizeSheetCellLocal(String(params.visitorContact || '').slice(0, 120)),
            topic: sanitizeSheetCellLocal(String(params.topic || 'সাধারণ সাপোর্ট').slice(0, 120)),
            message_type: sanitizeSheetCellLocal(String(params.messageType || 'text').slice(0, 32)),
            message: sanitizeSheetCellLocal(
              messageText || (params.messageType === 'image' ? 'স্ক্রিনশট পাঠানো হয়েছে' : ''),
            ),
            form_title: sanitizeSheetCellLocal(String(params.formTitle || 'লাইভ চ্যাট').slice(0, 140)),
          },
          fieldLabels: smsLabels,
        },
      },
      targetUrl,
    );
    return {
      ok: Boolean(smsRes?.ok),
      logged: Boolean(smsRes?.ok && !smsRes?.skipped),
      skipped: Boolean(smsRes?.skipped),
      userListed,
    };
  } catch {
    return { ok: false };
  }
}

export async function testLiveChatSheetConnection(params: {
  sheetTitle: string;
  appsScriptUrl?: string;
}): Promise<{ ok: boolean; error?: string; sheetTitle?: string }> {
  try {
    const res = await fetch('/api/livechat/sheets/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (res.status !== 404 && res.status !== 405) {
      const data = await tryParseJson(res);
      if (data && typeof data.ok === 'boolean') {
        if (res.ok && data.ok) {
          return { ok: true, sheetTitle: data.sheetTitle };
        }
        return { ok: false, error: data?.error || 'Google Sheet টেস্ট সারি পাঠানো যায়নি।' };
      }
    }
  } catch {
    // Fall through to direct Apps Script test (e.g. static Vercel hosting)
  }

  try {
    const targetUrl = resolveAppsScriptUrl(params.appsScriptUrl);
    const sheetTitle = String(params.sheetTitle || 'Live Chat SMS').trim() || 'Live Chat SMS';
    const smsLabels: Record<string, string> = {};
    for (const f of LIVE_CHAT_SMS_TAB_FIELDS) smsLabels[f.id] = f.label;
    const rowId = `lctest_${Date.now().toString(36)}`;
    const directRes = await callAppsScript(
      {
        action: 'submit',
        allowDuplicateUid: true,
        sheetTitle,
        formTitle: sheetTitle,
        fields: LIVE_CHAT_SMS_TAB_FIELDS,
        submission: {
          id: rowId,
          uidValue: rowId,
          displayDateTime: formatDhakaDateTime(new Date()),
          status: 'approved',
          data: {
            session_id: 'TEST_SESSION',
            sender: 'সিস্টেম টেস্ট',
            sender_name: 'Admin Test',
            contact: '—',
            topic: 'Google Sheet সংযোগ যাচাই',
            message_type: 'text',
            message: 'লাইভ চ্যাট SMS Google Sheet সংযোগ সফল হয়েছে!',
            form_title: 'Live Chat Test',
          },
          fieldLabels: smsLabels,
        },
      },
      targetUrl,
    );
    if (directRes?.ok) {
      return { ok: true, sheetTitle };
    }
    return { ok: false, error: directRes?.error || 'Google Sheet টেস্ট সারি পাঠানো যায়নি।' };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'সার্ভারে সংযোগ করা যায়নি।' };
  }
}

export interface PendingTelegramFormCommand {
  commandId: string;
  sessionId: string;
  visitorName?: string;
  formSlug: string;
  formTitle: string;
  prompt: string;
}

export async function syncTelegramPublicFormsToServer(
  forms: Array<{ slug: string; title: string }>,
): Promise<number> {
  try {
    const res = await fetch('/api/livechat/telegram/sync-forms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forms }),
    });
    const data = await tryParseJson(res);
    return res.ok && data?.ok ? Number(data.count || 0) : 0;
  } catch {
    return 0;
  }
}

export async function pollTelegramFormCommandsForSession(
  sessionId: string,
): Promise<PendingTelegramFormCommand[]> {
  if (!sessionId) return [];
  try {
    const res = await fetch(
      `/api/livechat/telegram/pending?sessionId=${encodeURIComponent(sessionId)}`,
    );
    const data = await tryParseJson(res);
    if (res.ok && data?.ok && Array.isArray(data.commands)) {
      return data.commands as PendingTelegramFormCommand[];
    }
  } catch {
    // ignore transient poll errors
  }
  return [];
}

export async function pollTelegramFormCommandsForAdmin(): Promise<PendingTelegramFormCommand[]> {
  try {
    const res = await fetch('/api/livechat/telegram/pending-admin', {
      headers: { 'X-Requested-With': 'formflow-admin' },
    });
    const data = await tryParseJson(res);
    if (res.ok && data?.ok && Array.isArray(data.commands)) {
      return data.commands as PendingTelegramFormCommand[];
    }
  } catch {
    // ignore transient poll errors
  }
  return [];
}

export async function ackTelegramFormCommand(
  commandId: string,
  sessionId: string,
): Promise<boolean> {
  try {
    const res = await fetch('/api/livechat/telegram/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commandId, sessionId }),
    });
    const data = await tryParseJson(res);
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}



