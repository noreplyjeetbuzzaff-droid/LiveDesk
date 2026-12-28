import {
  formatDhakaNow,
  parseRequestBody,
  sendTelegramMessage,
  TELEGRAM_CHAT_ID_RE,
  TELEGRAM_TOKEN_RE,
} from '../_utils';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }
  const body = parseRequestBody(req);
  const botToken = String(body.botToken || '').trim();
  const chatId = String(body.chatId || '').trim();
  const formTitle = String(body.formTitle || 'অনলাইন ফর্ম').trim().slice(0, 120);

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
    await sendTelegramMessage(botToken, chatId, msg);
    res.status(200).json({ ok: true });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'Telegram টেস্ট মেসেজ পাঠানো যায়নি।' });
  }
}
