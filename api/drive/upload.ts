declare const process: { env: Record<string, string | undefined> };

const LEGACY_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbw8SvgT7kX4svzIUf1VIjqbpbBV_Mv9oCZ0aD2nSQk4xfFyNxuIurBRzg3JuAymr9a8/exec';
const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbwUvzELAhIN-jlLrAMHoPqqtf5piFsxIW3dUO3675yj97Aix0nPEOQpPYXd8rFwl6Fw/exec';
const APPS_SCRIPT_URL_RE =
  /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_\-]{20,200}\/exec$/;

function parseRequestBody(req: any): Record<string, any> {
  if (!req?.body) return {};
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof req.body === 'object' ? req.body : {};
}

function resolveAppsScriptUrl(raw?: unknown): string {
  const cleaned = String(raw || '').trim();
  const envUrl = String(process.env.APPS_SCRIPT_URL || '').trim();
  if (!cleaned || cleaned === LEGACY_APPS_SCRIPT_URL) {
    if (APPS_SCRIPT_URL_RE.test(envUrl)) return envUrl;
    return DEFAULT_APPS_SCRIPT_URL;
  }
  return APPS_SCRIPT_URL_RE.test(cleaned) ? cleaned : DEFAULT_APPS_SCRIPT_URL;
}

async function postToAppsScript(
  url: string,
  payload: Record<string, any>,
): Promise<{ ok: boolean; status: number; parsed: any }> {
  if (!APPS_SCRIPT_URL_RE.test(url)) {
    throw new Error('অবৈধ Google Apps Script URL।');
  }
  const body = JSON.stringify(payload);
  let lastStatus = 502;
  let lastParsed: any = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const upstream = await fetch(url, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        signal: controller.signal,
        body,
      });
      lastStatus = upstream.status;
      const text = await upstream.text();
      try {
        lastParsed = JSON.parse(text);
      } catch {
        lastParsed = { ok: false, error: 'Apps Script থেকে সঠিক JSON উত্তর আসেনি।' };
      }
      if (upstream.ok && lastParsed?.ok !== false) {
        return { ok: true, status: upstream.status, parsed: lastParsed };
      }
      if (attempt === 0 && upstream.status >= 500) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      return { ok: false, status: upstream.status, parsed: lastParsed };
    } catch (err: any) {
      lastParsed = { ok: false, error: err?.message || 'Google Apps Script সংযোগ ব্যর্থ হয়েছে।' };
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, status: lastStatus, parsed: lastParsed };
}

export default async function handler(req: any, res: any) {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'Method Not Allowed' });
      return;
    }
    const body = parseRequestBody(req);
    const dataUrl = String(body.dataUrl || '').trim();
    const fileName = String(body.fileName || `image_${Date.now()}.jpg`)
      .replace(/[\\/:*?"<>|]/g, '_')
      .slice(0, 120);
    const mimeType = String(body.mimeType || 'image/jpeg').trim().slice(0, 64);
    const folderName = String(body.folderName || 'FormFlow Images').trim().slice(0, 80);

    if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.length > 5_500_000) {
      res.status(400).json({ ok: false, error: 'সঠিক ছবির ডাটা পাওয়া যায়নি।' });
      return;
    }

    const scriptUrl = resolveAppsScriptUrl(body.url);
    const result = await postToAppsScript(scriptUrl, {
      action: 'upload_image',
      dataUrl,
      fileName,
      mimeType,
      folderName,
    });
    if (!result.ok || !result.parsed?.ok || !result.parsed?.url) {
      const msg = String(result.parsed?.error || 'Google Drive-এ ছবি আপলোড করা যায়নি।');
      const needsUpdate = msg.toLowerCase().includes('unknown action');
      res.status(needsUpdate ? 501 : 502).json({
        ok: false,
        needsScriptUpdate: needsUpdate,
        error: msg,
      });
      return;
    }
    res.status(200).json({
      ok: true,
      fileId: String(result.parsed.fileId || ''),
      url: String(result.parsed.url),
      name: String(result.parsed.name || fileName),
      folderName: String(result.parsed.folderName || folderName),
    });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'Google Drive সংযোগ ব্যর্থ হয়েছে।' });
  }
}
