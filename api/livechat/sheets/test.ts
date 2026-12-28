import {
  formatDhakaNow,
  LIVE_CHAT_SMS_FIELDS,
  parseRequestBody,
  postToAppsScript,
  resolveAppsScriptUrlServer,
  sanitizeSheetTitle,
} from '../../_utils';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }
  const body = parseRequestBody(req);
  const scriptUrl = resolveAppsScriptUrlServer(body.appsScriptUrl);
  const sheetTitle = sanitizeSheetTitle(String(body.sheetTitle || 'Live Chat SMS'));
  const fieldLabels: Record<string, string> = {};
  for (const f of LIVE_CHAT_SMS_FIELDS) fieldLabels[f.id] = f.label;
  const rowId = `lctest_${Date.now().toString(36)}`;

  try {
    const result = await postToAppsScript(scriptUrl, {
      action: 'submit',
      allowDuplicateUid: true,
      sheetTitle,
      formTitle: sheetTitle,
      fields: LIVE_CHAT_SMS_FIELDS,
      submission: {
        id: rowId,
        uidValue: rowId,
        displayDateTime: formatDhakaNow(),
        status: 'approved',
        data: {
          session_id: 'TEST_SESSION',
          sender: 'সিস্টেম টেস্ট',
          sender_name: 'Admin Test',
          contact: '—',
          topic: 'Google Sheet সংযোগ যাচাই',
          message_type: 'text',
          message: 'লাইভ চ্যাট SMS Google Sheet সংযোগ সফল হয়েছে!',
          form_title: 'Live Chat Test',
        },
        fieldLabels,
      },
    });
    if (!result.ok || result.parsed?.ok === false) {
      res.status(502).json({
        ok: false,
        error: result.parsed?.error || 'টেস্ট সারি পাঠানো যায়নি।',
      });
      return;
    }
    res.status(200).json({ ok: true, sheetTitle });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'টেস্ট সারি পাঠানো যায়নি।' });
  }
}
