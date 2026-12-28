// Shared zero-dependency helpers for Vercel Serverless Functions under /api/*
// Files prefixed with "_" are ignored as routes by Vercel.

declare const process: { env: Record<string, string | undefined> };

export const LEGACY_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbw8SvgT7kX4svzIUf1VIjqbpbBV_Mv9oCZ0aD2nSQk4xfFyNxuIurBRzg3JuAymr9a8/exec';
export const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbwUvzELAhIN-jlLrAMHoPqqtf5piFsxIW3dUO3675yj97Aix0nPEOQpPYXd8rFwl6Fw/exec';

export const APPS_SCRIPT_URL_RE =
  /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_\-]{20,200}\/exec$/;
export const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_\-]{20,100}$/;
export const TELEGRAM_CHAT_ID_RE = /^-?\d{4,20}$|^@[A-Za-z0-9_]{5,64}$/;
export const SAFE_TOKEN_RE = /^[a-zA-Z0-9_\-]{2,128}$/;

export function resolveAppsScriptUrlServer(raw?: unknown): string {
  const cleaned = String(raw || '').trim();
  const envUrl = String(process.env.APPS_SCRIPT_URL || '').trim();
  if (!cleaned || cleaned === LEGACY_APPS_SCRIPT_URL) {
    if (APPS_SCRIPT_URL_RE.test(envUrl)) return envUrl;
    return DEFAULT_APPS_SCRIPT_URL;
  }
  return APPS_SCRIPT_URL_RE.test(cleaned) ? cleaned : DEFAULT_APPS_SCRIPT_URL;
}

export function resolveEnvTelegramConfig(): {
  enabled: boolean;
  botToken: string;
  chatId: string;
} {
  const botToken = String(process.env.LIVECHAT_TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(process.env.LIVECHAT_TELEGRAM_CHAT_ID || '').trim();
  if (TELEGRAM_TOKEN_RE.test(botToken) && TELEGRAM_CHAT_ID_RE.test(chatId)) {
    return { enabled: true, botToken, chatId };
  }
  return { enabled: false, botToken: '', chatId: '' };
}

export function sanitizeSheetTitle(raw: string): string {
  const cleaned = String(raw || 'Live Chat SMS')
    .replace(/[\\/?*\[\]:']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'Live Chat SMS';
}

export function sanitizeCellValue(val: unknown): string {
  const s = String(val ?? '').trim();
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function formatDhakaNow(): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
  } catch {
    return new Date().toISOString();
  }
}

export function parseRequestBody(req: any): Record<string, any> {
  if (!req?.body) return {};
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof req.body === 'object' ? req.body : {};
}

export function randomRowSuffix(len = 6): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export async function postToAppsScript(
  url: string,
  payload: Record<string, any>,
): Promise<{ ok: boolean; status: number; parsed: any }> {
  if (!APPS_SCRIPT_URL_RE.test(url)) {
    throw new Error('অবৈধ Google Apps Script URL।');
  }
  const body = JSON.stringify(payload);
  let lastStatus = 502;
  let lastParsed: any = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const upstream = await fetch(url, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        signal: controller.signal,
        body,
      });
      lastStatus = upstream.status;
      const text = await upstream.text();
      try {
        lastParsed = JSON.parse(text);
      } catch {
        lastParsed = { ok: false, error: 'Apps Script থেকে সঠিক JSON উত্তর আসেনি।' };
      }
      if (upstream.ok && lastParsed?.ok !== false) {
        return { ok: true, status: upstream.status, parsed: lastParsed };
      }
      if (attempt === 0 && upstream.status >= 500) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      return { ok: false, status: upstream.status, parsed: lastParsed };
    } catch (err: any) {
      lastParsed = { ok: false, error: err?.message || 'Google Apps Script সংযোগ ব্যর্থ হয়েছে।' };
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, status: lastStatus, parsed: lastParsed };
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const upstream = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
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
  } finally {
    clearTimeout(timer);
  }
}

export const LIVE_CHAT_USERS_FIELDS = [
  { id: 'session_id', label: 'Session ID' },
  { id: 'visitor_name', label: 'কাস্টমারের নাম' },
  { id: 'contact', label: 'যোগাযোগ / আইডি / ফোন' },
  { id: 'topic', label: 'বিষয় (Topic)' },
  { id: 'first_message', label: 'প্রথম বার্তা' },
  { id: 'form_title', label: 'ফর্ম / উৎস' },
];

export const LIVE_CHAT_SMS_FIELDS = [
  { id: 'session_id', label: 'Session ID' },
  { id: 'sender', label: 'প্রেরক (Sender)' },
  { id: 'sender_name', label: 'নাম (Name)' },
  { id: 'contact', label: 'যোগাযোগ / আইডি' },
  { id: 'topic', label: 'বিষয় (Topic)' },
  { id: 'message_type', label: 'ধরন (Type)' },
  { id: 'message', label: 'বার্তা (SMS)' },
  { id: 'form_title', label: 'ফর্ম / উৎস' },
];
