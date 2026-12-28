declare const process: { env: Record<string, string | undefined> };

const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_\-]{20,100}$/;
const TELEGRAM_CHAT_ID_RE = /^-?\d{4,20}$|^@[A-Za-z0-9_]{5,64}$/;

export default async function handler(req: any, res: any) {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'Method Not Allowed' });
      return;
    }
    let body: any = req?.body || {};
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const configs = Array.isArray(body?.configs) ? body.configs : [];
    const envTok = String(process.env.LIVECHAT_TELEGRAM_BOT_TOKEN || '').trim();
    const envCid = String(process.env.LIVECHAT_TELEGRAM_CHAT_ID || '').trim();
    const envConfigured = TELEGRAM_TOKEN_RE.test(envTok) && TELEGRAM_CHAT_ID_RE.test(envCid);
    res.status(200).json({ ok: true, synced: configs.length, serverless: true, envConfigured });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: String(err?.message || 'Internal error') });
  }
}
