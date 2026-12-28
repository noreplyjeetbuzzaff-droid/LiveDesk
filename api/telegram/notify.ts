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

function formatVal(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'হ্যাঁ' : 'না';
  if (Array.isArray(val)) return val.map(formatVal).filter(Boolean).join(', ');
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (obj.__kind === 'file' && typeof obj.name === 'string') {
      const kb = Math.max(1, Math.round(Number(obj.size || 0) / 1024));
      if (typeof obj.driveUrl === 'string' && obj.driveUrl.startsWith('https://')) {
        return `${obj.name} (${kb} KB)\n   🔗 ${obj.driveUrl}`;
      }
      return `${obj.name} (${kb} KB)`;
    }
    return '';
  }
  return String(val).trim().slice(0, 600);
}

export default async function handler(req: any, res: any) {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'Method Not Allowed' });
      return;
    }
    const botToken = String(process.env.LIVECHAT_TELEGRAM_BOT_TOKEN || '').trim();
    const chatId = String(process.env.LIVECHAT_TELEGRAM_CHAT_ID || '').trim();
    if (!TELEGRAM_TOKEN_RE.test(botToken) || !TELEGRAM_CHAT_ID_RE.test(chatId)) {
      res.status(200).json({ ok: true, skipped: true, reason: 'not_configured' });
      return;
    }
    let body: any = req?.body || {};
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const formTitle = String(body.formTitle || 'নতুন ফর্ম').trim().slice(0, 120);
    const submissionId = String(body.submissionId || '').trim().slice(0, 80);
    const uidValue = String(body.uidValue || '—').trim().slice(0, 80);
    const displayDateTime = String(body.displayDateTime || formatDhakaNow()).trim().slice(0, 64);
    const fieldLabels = body.fieldLabels && typeof body.fieldLabels === 'object' ? body.fieldLabels : {};
    const fieldsMeta = Array.isArray(body.fields) ? body.fields : [];
    const rawData = body.data && typeof body.data === 'object' ? body.data : {};

    const lines: string[] = [
      '🔔 নতুন ফর্ম সাবমিশন!',
      `📋 ফর্ম: ${formTitle}`,
    ];
    if (submissionId && submissionId !== uidValue) lines.push(`🆔 ID: ${submissionId}`);
    lines.push(`🔖 UID: ${uidValue}`);
    lines.push(`🕒 সময়: ${displayDateTime}`);
    lines.push('────────────────────');

    const seen = new Set<string>();
    const appendLine = (fid: string, val: unknown, meta?: { label?: string; type?: string }) => {
      if (seen.has(fid)) return;
      seen.add(fid);
      const label = String(fieldLabels[fid] || meta?.label || fid).trim().slice(0, 80);
      const lower = label.toLowerCase();
      const isPassword =
        meta?.type === 'password' ||
        meta?.type === 'confirm_password' ||
        lower.includes('পাসওয়ার্ড') ||
        lower.includes('পাসওয়ার্ড') ||
        lower.includes('password');
      if (isPassword) {
        if (typeof val === 'string' && val.trim().length > 0) {
          lines.push(`• ${label}: •••••••• (অ্যাডমিন প্যানেলে দেখুন)`);
        }
        return;
      }
      const formatted = formatVal(val);
      if (!formatted) return;
      if (meta?.type === 'auto_id' && formatted === uidValue) return;
      lines.push(`• ${label}: ${formatted}`);
    };

    for (const meta of fieldsMeta) {
      const fid = String(meta?.id || '').trim();
      if (!fid || !(fid in rawData)) continue;
      appendLine(fid, rawData[fid], meta);
    }
    for (const [fid, val] of Object.entries(rawData)) {
      appendLine(fid, val);
    }

    const DEFAULT_ADMIN_URL = 'https://livedesk-virid.vercel.app/admin24';
    const rawAdminUrl = String(body.adminUrl || process.env.ADMIN_WEB_URL || process.env.APP_URL || '').trim();
    const safeAdminUrl = /^https:\/\/[A-Za-z0-9.\-:\/_?=&%#]+$/.test(rawAdminUrl) || /^http:\/\/localhost(:\d+)?\//.test(rawAdminUrl)
      ? (rawAdminUrl.replace(/\/+$/, '').endsWith('/admin24') ? rawAdminUrl : `${rawAdminUrl.replace(/\/+$/, '')}/admin24`)
      : DEFAULT_ADMIN_URL;

    lines.push('────────────────────');
    lines.push(`🌐 অ্যাডমিন লিংক: ${safeAdminUrl}`);
    lines.push('✅ অ্যাডমিন প্যানেলে গিয়ে তথ্য যাচাই করুন।');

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
