declare const process: { env: Record<string, string | undefined> };

const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_\-]{20,100}$/;
const TELEGRAM_CHAT_ID_RE = /^-?\d{4,20}$|^@[A-Za-z0-9_]{5,64}$/;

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

    const DEFAULT_ADMIN_URL = 'https://livedesk-virid.vercel.app/admin24';
    const rawAdminUrl = String(body.adminUrl || process.env.ADMIN_WEB_URL || process.env.APP_URL || '').trim();
    const safeAdminUrl = /^https:\/\/[A-Za-z0-9.\-:\/_?=&%#]+$/.test(rawAdminUrl) || /^http:\/\/localhost(:\d+)?\//.test(rawAdminUrl)
      ? (rawAdminUrl.replace(/\/+$/, '').endsWith('/admin24') ? rawAdminUrl : `${rawAdminUrl.replace(/\/+$/, '')}/admin24`)
      : DEFAULT_ADMIN_URL;

    const msg = [
      '✅ Telegram সংযোগ সফল হয়েছে!',
      `📋 ফর্ম: ${formTitle}`,
      `🕒 সময়: ${formatDhakaNow()}`,
      `🌐 অ্যাডমিন লিংক: ${safeAdminUrl}`,
    ].join('\n');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const upstream = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ chat_id: chatId, text: msg, disable_web_page_preview: true }),
      });
      const data = await upstream.json().catch(() => null);
      if (!upstream.ok || !data?.ok) {
        res.status(502).json({ ok: false, error: data?.description || 'Telegram টেস্ট মেসেজ পাঠানো যায়নি।' });
        return;
      }
      res.status(200).json({ ok: true });
    } finally {
      clearTimeout(timer);
    }
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'Telegram টেস্ট মেসেজ পাঠানো যায়নি।' });
  }
}
