import {
  formatDhakaNow,
  parseRequestBody,
  resolveEnvTelegramConfig,
  sendTelegramMessage,
} from '../_utils';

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
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }
  const cfg = resolveEnvTelegramConfig();
  if (!cfg.enabled) {
    res.status(200).json({ ok: true, skipped: true, reason: 'not_configured' });
    return;
  }

  const body = parseRequestBody(req);
  const formTitle = String(body.formTitle || 'নতুন অর্ডার').trim().slice(0, 120);
  const submissionId = String(body.submissionId || '').trim().slice(0, 80);
  const uidValue = String(body.uidValue || '—').trim().slice(0, 80);
  const displayDateTime = String(body.displayDateTime || formatDhakaNow()).trim().slice(0, 64);
  const fieldLabels = body.fieldLabels && typeof body.fieldLabels === 'object' ? body.fieldLabels : {};
  const fieldsMeta = Array.isArray(body.fields) ? body.fields : [];
  const rawData = body.data && typeof body.data === 'object' ? body.data : {};

  const lines: string[] = [
    '🔔 নতুন অর্ডার / ফর্ম সাবমিশন!',
    `📋 ফর্ম: ${formTitle}`,
  ];
  if (submissionId && submissionId !== uidValue) lines.push(`🆔 অর্ডার ID: ${submissionId}`);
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

  lines.push('────────────────────');
  lines.push('✅ অ্যাডমিন প্যানেলে গিয়ে অর্ডার যাচাই ও কনফার্ম করুন।');

  try {
    await sendTelegramMessage(cfg.botToken, cfg.chatId, lines.join('\n'));
    res.status(200).json({ ok: true, sent: true });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'Telegram অ্যালার্ট পাঠানো যায়নি।' });
  }
}
