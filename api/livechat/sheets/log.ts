declare const process: { env: Record<string, string | undefined> };

const LEGACY_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbw8SvgT7kX4svzIUf1VIjqbpbBV_Mv9oCZ0aD2nSQk4xfFyNxuIurBRzg3JuAymr9a8/exec';
const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbwUvzELAhIN-jlLrAMHoPqqtf5piFsxIW3dUO3675yj97Aix0nPEOQpPYXd8rFwl6Fw/exec';
const APPS_SCRIPT_URL_RE =
  /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_\-]{20,200}\/exec$/;
const SAFE_TOKEN_RE = /^[a-zA-Z0-9_\-]{2,128}$/;

const LIVE_CHAT_USERS_FIELDS = [
  { id: 'session_id', label: 'Session ID' },
  { id: 'visitor_name', label: 'কাস্টমারের নাম' },
  { id: 'contact', label: 'যোগাযোগ / আইডি / ফোন' },
  { id: 'topic', label: 'বিষয় (Topic)' },
  { id: 'first_message', label: 'প্রথম বার্তা' },
  { id: 'form_title', label: 'ফর্ম / উৎস' },
];

const LIVE_CHAT_SMS_FIELDS = [
  { id: 'session_id', label: 'Session ID' },
  { id: 'sender', label: 'প্রেরক (Sender)' },
  { id: 'sender_name', label: 'নাম (Name)' },
  { id: 'contact', label: 'যোগাযোগ / আইডি' },
  { id: 'topic', label: 'বিষয় (Topic)' },
  { id: 'message_type', label: 'ধরন (Type)' },
  { id: 'message', label: 'বার্তা (SMS)' },
  { id: 'form_title', label: 'ফর্ম / উৎস' },
];

function parseRequestBody(req: any): Record<string, any> {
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

function resolveAppsScriptUrl(raw?: unknown): string {
  const cleaned = String(raw || '').trim();
  const envUrl = String(process.env.APPS_SCRIPT_URL || '').trim();
  if (!cleaned || cleaned === LEGACY_APPS_SCRIPT_URL) {
    if (APPS_SCRIPT_URL_RE.test(envUrl)) return envUrl;
    return DEFAULT_APPS_SCRIPT_URL;
  }
  return APPS_SCRIPT_URL_RE.test(cleaned) ? cleaned : DEFAULT_APPS_SCRIPT_URL;
}

function sanitizeSheetTitle(raw: string): string {
  const cleaned = String(raw || 'Live Chat SMS')
    .replace(/[\\/?*\[\]:']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'Live Chat SMS';
}

function sanitizeCellValue(val: unknown): string {
  const s = String(val ?? '').trim();
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function formatDhakaNow(): string {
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

function randomRowSuffix(len = 6): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

async function postToAppsScript(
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

export default async function handler(req: any, res: any) {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'Method Not Allowed' });
      return;
    }
    const body = parseRequestBody(req);
    if (body.sheetSyncEnabled === false) {
      res.status(200).json({ ok: true, skipped: true, reason: 'disabled' });
      return;
    }

    const sessionId = String(body.sessionId || '').trim().slice(0, 128);
    if (!sessionId || !SAFE_TOKEN_RE.test(sessionId)) {
      res.status(200).json({ ok: true, skipped: true, reason: 'invalid_session' });
      return;
    }

    const senderRaw = String(body.sender || 'visitor').trim().toLowerCase();
    const senderLabel =
      senderRaw === 'agent'
        ? 'এজেন্ট (Admin)'
        : senderRaw === 'system'
        ? 'সিস্টেম / অটো ফর্ম'
        : 'কাস্টমার';
    const senderName = String(body.senderName || 'কাস্টমার').trim().slice(0, 100);
    const contact = String(body.visitorContact || '').trim().slice(0, 120);
    const topic = String(body.topic || 'সাধারণ সাপোর্ট').trim().slice(0, 120);
    const messageType = String(body.messageType || 'text').trim().slice(0, 32);
    const rawText = String(body.text || '').trim().slice(0, 1800);
    const driveUrl = String(body.driveUrl || '').trim();
    const safeDriveUrl = /^https:\/\/(drive\.google\.com|lh3\.googleusercontent\.com)\//.test(driveUrl)
      ? driveUrl
      : '';
    const text = safeDriveUrl
      ? `${rawText || 'স্ক্রিনশট পাঠানো হয়েছে'}\n${safeDriveUrl}`.slice(0, 1800)
      : rawText;
    const formTitle = String(body.formTitle || 'লাইভ চ্যাট').trim().slice(0, 140);
    const scriptUrl = resolveAppsScriptUrl(body.appsScriptUrl);
    const sheetTitle = sanitizeSheetTitle(String(body.sheetTitle || 'Live Chat SMS'));
    const displayDateTime = formatDhakaNow();
    const isNewChat = Boolean(body.isNewChat) || messageType === 'new_chat';

    let userListed = false;
    if (isNewChat) {
      const userLabels: Record<string, string> = {};
      for (const f of LIVE_CHAT_USERS_FIELDS) userLabels[f.id] = f.label;
      try {
        const usrRes = await postToAppsScript(scriptUrl, {
          action: 'submit',
          allowDuplicateUid: false,
          sheetTitle: 'Live Chat Users',
          formTitle: 'Live Chat Users',
          fields: LIVE_CHAT_USERS_FIELDS,
          submission: {
            id: sanitizeCellValue(`usr_${sessionId}`),
            uidValue: sanitizeCellValue(sessionId),
            displayDateTime,
            status: 'pending',
            data: {
              session_id: sanitizeCellValue(sessionId.slice(0, 64)),
              visitor_name: sanitizeCellValue(senderName),
              contact: sanitizeCellValue(contact),
              topic: sanitizeCellValue(topic),
              first_message: sanitizeCellValue(text.slice(0, 1000) || 'নতুন চ্যাট শুরু হয়েছে'),
              form_title: sanitizeCellValue(formTitle),
            },
            fieldLabels: userLabels,
          },
        });
        userListed = Boolean(usrRes.ok && !usrRes.parsed?.skipped);
      } catch {
        // continue to SMS log
      }
    }

    const smsLabels: Record<string, string> = {};
    for (const f of LIVE_CHAT_SMS_FIELDS) smsLabels[f.id] = f.label;
    const rowId = `lc_${Date.now().toString(36)}_${randomRowSuffix(6)}`;
    const smsRes = await postToAppsScript(scriptUrl, {
      action: 'submit',
      allowDuplicateUid: true,
      sheetTitle,
      formTitle: sheetTitle,
      fields: LIVE_CHAT_SMS_FIELDS,
      submission: {
        id: rowId,
        uidValue: rowId,
        displayDateTime,
        status: senderRaw === 'agent' ? 'approved' : 'pending',
        data: {
          session_id: sanitizeCellValue(sessionId.slice(0, 64)),
          sender: sanitizeCellValue(senderLabel),
          sender_name: sanitizeCellValue(senderName),
          contact: sanitizeCellValue(contact),
          topic: sanitizeCellValue(topic),
          message_type: sanitizeCellValue(messageType),
          message: sanitizeCellValue(
            text || (messageType === 'image' ? 'স্ক্রিনশট পাঠানো হয়েছে' : ''),
          ),
          form_title: sanitizeCellValue(formTitle),
        },
        fieldLabels: smsLabels,
      },
    });

    if (!smsRes.ok || smsRes.parsed?.ok === false) {
      res.status(502).json({
        ok: false,
        error: smsRes.parsed?.error || 'Google Sheet-এ SMS সেভ করা যায়নি।',
      });
      return;
    }

    res.status(200).json({
      ok: true,
      logged: !smsRes.parsed?.skipped,
      skipped: Boolean(smsRes.parsed?.skipped),
      userListed,
      sheetTitle,
      usersSheetTitle: 'Live Chat Users',
    });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'Google Sheet সংযোগ ব্যর্থ হয়েছে।' });
  }
}
