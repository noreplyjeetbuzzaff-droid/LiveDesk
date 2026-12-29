declare const process: { env: Record<string, string | undefined> };

const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_\-]{20,100}$/;
const TELEGRAM_CHAT_ID_RE = /^-?\d{4,20}$|^@[A-Za-z0-9_]{5,64}$/;
const SAFE_TOKEN_RE = /^[a-zA-Z0-9_\-]{2,128}$/;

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
    const sessionId = String(body.sessionId || '').trim().slice(0, 128);
    if (!sessionId || !SAFE_TOKEN_RE.test(sessionId)) {
      res.status(200).json({ ok: true, skipped: true, reason: 'invalid_session' });
      return;
    }

    const botToken = String(process.env.LIVECHAT_TELEGRAM_BOT_TOKEN || '').trim();
    const chatId = String(process.env.LIVECHAT_TELEGRAM_CHAT_ID || '').trim();
    if (!TELEGRAM_TOKEN_RE.test(botToken) || !TELEGRAM_CHAT_ID_RE.test(chatId)) {
      res.status(200).json({ ok: true, skipped: true, reason: 'not_configured' });
      return;
    }

    const visitorName = String(body.visitorName || 'কাস্টমার').trim().slice(0, 100);
    const visitorContact = String(body.visitorContact || '').trim().slice(0, 120);
    const topic = String(body.topic || '').trim().slice(0, 120);
    const messageType = String(body.messageType || 'text').trim().slice(0, 24);
    const isNewChat = Boolean(body.isNewChat) || messageType === 'new_chat';
    if (!isNewChat) {
      res.status(200).json({ ok: true, skipped: true, reason: 'new_chat_only' });
      return;
    }
    const text = String(body.text || '').trim().slice(0, 1500);

    const DEFAULT_ADMIN_URL = 'https://livedesk-virid.vercel.app/admin24';
    const rawAdminUrl = String(body.adminUrl || process.env.ADMIN_WEB_URL || process.env.APP_URL || '').trim();
    const safeAdminUrl = /^https:\/\/[A-Za-z0-9.\-:\/_?=&%#]+$/.test(rawAdminUrl) || /^http:\/\/localhost(:\d+)?\//.test(rawAdminUrl)
      ? (rawAdminUrl.replace(/\/+$/, '').endsWith('/admin24') ? rawAdminUrl : `${rawAdminUrl.replace(/\/+$/, '')}/admin24`)
      : DEFAULT_ADMIN_URL;

    const lines: string[] = [
      isNewChat ? '💬 নতুন লাইভ চ্যাট শুরু হয়েছে!' : '📩 লাইভ চ্যাটে নতুন মেসেজ!',
      `👤 নাম: ${visitorName}`,
    ];
    if (visitorContact) lines.push(`📞 যোগাযোগ/আইডি: ${visitorContact}`);
    if (topic) lines.push(`🏷️ বিষয়: ${topic}`);
    lines.push(`🕒 সময়: ${formatDhakaNow()}`);
    lines.push('────────────────────');
    if (messageType === 'image') lines.push(`🖼️ স্ক্রিনশট/ছবি: ${text || 'একটি ছবি পাঠানো হয়েছে'}`);
    else if (messageType === 'btn') lines.push(`🔘 বাটন নির্বাচন: ${text}`);
    else lines.push(text || 'নতুন মেসেজ');
    lines.push('────────────────────');
    lines.push(`🆔 সেশন: ${sessionId.slice(0, 24)}`);
    lines.push(`🌐 অ্যাডমিন লিংক: ${safeAdminUrl}`);
    lines.push('✅ অ্যাডমিন প্যানেলের লাইভ চ্যাট থেকে উত্তর দিন।');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const upstream = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          chat_id: chatId,
          text: lines.join('\n').slice(0, 3900),
          disable_web_page_preview: true,
        }),
      });
      const data = await upstream.json().catch(() => null);
      if (!upstream.ok || !data?.ok) {
        res.status(502).json({ ok: false, error: data?.description || 'Telegram অ্যালার্ট পাঠানো যায়নি।' });
        return;
      }
      res.status(200).json({ ok: true, sent: true });
    } finally {
      clearTimeout(timer);
    }
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'Telegram অ্যালার্ট পাঠানো যায়নি।' });
  }
}
