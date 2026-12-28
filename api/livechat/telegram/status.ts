declare const process: { env: Record<string, string | undefined> };

const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_\-]{20,100}$/;
const TELEGRAM_CHAT_ID_RE = /^-?\d{4,20}$|^@[A-Za-z0-9_]{5,64}$/;

export default async function handler(_req: any, res: any) {
  try {
    const botToken = String(process.env.LIVECHAT_TELEGRAM_BOT_TOKEN || '').trim();
    const chatId = String(process.env.LIVECHAT_TELEGRAM_CHAT_ID || '').trim();
    const enabled = TELEGRAM_TOKEN_RE.test(botToken) && TELEGRAM_CHAT_ID_RE.test(chatId);
    res.status(200).json({
      ok: true,
      configured: enabled,
      source: enabled ? 'env' : 'none',
      syncedFormsCount: 0,
    });
  } catch (err: any) {
    res.status(200).json({ ok: true, configured: false, source: 'none', syncedFormsCount: 0, note: String(err?.message || '') });
  }
}
