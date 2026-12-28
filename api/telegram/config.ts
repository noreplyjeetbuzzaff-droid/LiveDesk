declare const process: { env: Record<string, string | undefined> };

const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_\-]{20,100}$/;
const TELEGRAM_CHAT_ID_RE = /^-?\d{4,20}$|^@[A-Za-z0-9_]{5,64}$/;
const SAFE_TOKEN_RE = /^[a-zA-Z0-9_\-]{2,128}$/;

function parseBody(req: any): Record<string, any> {
  if (!req?.body) return {};
  if (typeof req.body === 'string') {
    try {
      const p = JSON.parse(req.body);
      return p && typeof p === 'object' ? p : {};
    } catch {
      return {};
    }
  }
  return typeof req.body === 'object' ? req.body : {};
}

export default async function handler(req: any, res: any) {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'Method Not Allowed' });
      return;
    }
    const body = parseBody(req);
    const formId = String(body.formId || '').trim();
    const enabled = Boolean(body.enabled);
    const botToken = String(body.botToken || '').trim();
    const chatId = String(body.chatId || '').trim();

    if (!SAFE_TOKEN_RE.test(formId)) {
      res.status(400).json({ ok: false, error: 'অবৈধ ফর্ম আইডি।' });
      return;
    }
    if ((enabled || botToken) && !TELEGRAM_TOKEN_RE.test(botToken)) {
      res.status(400).json({ ok: false, error: 'সঠিক Telegram Bot Token দিন।' });
      return;
    }
    if ((enabled || chatId) && !TELEGRAM_CHAT_ID_RE.test(chatId)) {
      res.status(400).json({ ok: false, error: 'সঠিক Telegram Chat ID দিন।' });
      return;
    }

    const envTok = String(process.env.LIVECHAT_TELEGRAM_BOT_TOKEN || '').trim();
    const envCid = String(process.env.LIVECHAT_TELEGRAM_CHAT_ID || '').trim();
    const envConfigured = TELEGRAM_TOKEN_RE.test(envTok) && TELEGRAM_CHAT_ID_RE.test(envCid);

    res.status(200).json({
      ok: true,
      enabled,
      configured: true,
      serverless: true,
      envConfigured,
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: String(err?.message || 'Internal error') });
  }
}
