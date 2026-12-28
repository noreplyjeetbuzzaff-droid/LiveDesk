import {
  APPS_SCRIPT_URL_RE,
  parseRequestBody,
  postToAppsScript,
  resolveAppsScriptUrlServer,
} from '../_utils';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }
  const body = parseRequestBody(req);
  const url = resolveAppsScriptUrlServer(body.url);
  if (!APPS_SCRIPT_URL_RE.test(url)) {
    res.status(400).json({ ok: false, error: 'অবৈধ Google Apps Script URL।' });
    return;
  }
  const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
  try {
    const result = await postToAppsScript(url, payload);
    res.status(result.ok ? 200 : 502).json(result.parsed || { ok: result.ok });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'Apps Script proxy error' });
  }
}
