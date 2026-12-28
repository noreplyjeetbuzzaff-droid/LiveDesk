declare const process: { env: Record<string, string | undefined> };

const LEGACY_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbw8SvgT7kX4svzIUf1VIjqbpbBV_Mv9oCZ0aD2nSQk4xfFyNxuIurBRzg3JuAymr9a8/exec';
const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbwUvzELAhIN-jlLrAMHoPqqtf5piFsxIW3dUO3675yj97Aix0nPEOQpPYXd8rFwl6Fw/exec';
const APPS_SCRIPT_URL_RE =
  /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_\-]{20,200}\/exec$/;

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
    const scriptUrl = resolveAppsScriptUrl(body.appsScriptUrl);
    const sheetTitle = sanitizeSheetTitle(String(body.sheetTitle || 'Live Chat SMS'));
    const fieldLabels: Record<string, string> = {};
    for (const f of LIVE_CHAT_SMS_FIELDS) fieldLabels[f.id] = f.label;
    const rowId = `lctest_${Date.now().toString(36)}`;

    const result = await postToAppsScript(scriptUrl, {
      action: 'submit',
      allowDuplicateUid: true,
      sheetTitle,
      formTitle: sheetTitle,
      fields: LIVE_CHAT_SMS_FIELDS,
      submission: {
        id: rowId,
        uidValue: rowId,
        displayDateTime: formatDhakaNow(),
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
        fieldLabels,
      },
    });
    if (!result.ok || result.parsed?.ok === false) {
      res.status(502).json({
        ok: false,
        error: result.parsed?.error || 'টেস্ট সারি পাঠানো যায়নি।',
      });
      return;
    }
    res.status(200).json({ ok: true, sheetTitle });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'টেস্ট সারি পাঠানো যায়নি।' });
  }
}
