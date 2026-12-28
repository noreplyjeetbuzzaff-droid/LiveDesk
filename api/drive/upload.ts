import {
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

  const scriptUrl = resolveAppsScriptUrlServer(body.url);
  try {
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
