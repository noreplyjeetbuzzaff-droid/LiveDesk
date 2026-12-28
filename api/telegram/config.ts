import {
  parseRequestBody,
  resolveEnvTelegramConfig,
  SAFE_TOKEN_RE,
  TELEGRAM_CHAT_ID_RE,
  TELEGRAM_TOKEN_RE,
} from '../_utils';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }
  const body = parseRequestBody(req);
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

  const envCfg = resolveEnvTelegramConfig();
  // Vercel serverless functions are stateless; credentials are persisted in Firestore admin-only /formSecrets/{formId}
  // and live delivery reads Vercel Environment Variables (LIVECHAT_TELEGRAM_BOT_TOKEN & LIVECHAT_TELEGRAM_CHAT_ID).
  res.status(200).json({
    ok: true,
    enabled,
    configured: true,
    serverless: true,
    envConfigured: envCfg.enabled,
  });
}
