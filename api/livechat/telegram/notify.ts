import {
  formatDhakaNow,
  parseRequestBody,
  resolveEnvTelegramConfig,
  SAFE_TOKEN_RE,
  sendTelegramMessage,
} from '../../_utils';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }
  const body = parseRequestBody(req);
  const sessionId = String(body.sessionId || '').trim().slice(0, 128);
  if (!sessionId || !SAFE_TOKEN_RE.test(sessionId)) {
    res.status(200).json({ ok: true, skipped: true, reason: 'invalid_session' });
    return;
  }

  const cfg = resolveEnvTelegramConfig();
  if (!cfg.enabled) {
    res.status(200).json({ ok: true, skipped: true, reason: 'not_configured' });
    return;
  }

  const visitorName = String(body.visitorName || 'কাস্টমার').trim().slice(0, 100);
  const visitorContact = String(body.visitorContact || '').trim().slice(0, 120);
  const topic = String(body.topic || '').trim().slice(0, 120);
  const messageType = String(body.messageType || 'text').trim().slice(0, 24);
  const isNewChat = Boolean(body.isNewChat) || messageType === 'new_chat';
  const text = String(body.text || '').trim().slice(0, 1500);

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
  lines.push('────────────────────');
  lines.push(`🆔 সেশন: ${sessionId.slice(0, 24)}`);
  lines.push('✅ অ্যাডমিন প্যানেলের লাইভ চ্যাট থেকে উত্তর দিন।');

  try {
    await sendTelegramMessage(cfg.botToken, cfg.chatId, lines.join('\n'));
    res.status(200).json({ ok: true, sent: true });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'Telegram অ্যালার্ট পাঠানো যায়নি।' });
  }
}
