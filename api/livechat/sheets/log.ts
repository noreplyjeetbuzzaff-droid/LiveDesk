import {
  formatDhakaNow,
  LIVE_CHAT_SMS_FIELDS,
  LIVE_CHAT_USERS_FIELDS,
  parseRequestBody,
  postToAppsScript,
  randomRowSuffix,
  resolveAppsScriptUrlServer,
  SAFE_TOKEN_RE,
  sanitizeCellValue,
  sanitizeSheetTitle,
} from '../../_utils';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }
  const body = parseRequestBody(req);
  if (body.sheetSyncEnabled === false) {
    res.status(200).json({ ok: true, skipped: true, reason: 'disabled' });
    return;
  }

  const sessionId = String(body.sessionId || '').trim().slice(0, 128);
  if (!sessionId || !SAFE_TOKEN_RE.test(sessionId)) {
    res.status(200).json({ ok: true, skipped: true, reason: 'invalid_session' });
    return;
  }

  const senderRaw = String(body.sender || 'visitor').trim().toLowerCase();
  const senderLabel =
    senderRaw === 'agent'
      ? 'এজেন্ট (Admin)'
      : senderRaw === 'system'
      ? 'সিস্টেম / অটো ফর্ম'
      : 'কাস্টমার';
  const senderName = String(body.senderName || 'কাস্টমার').trim().slice(0, 100);
  const contact = String(body.visitorContact || '').trim().slice(0, 120);
  const topic = String(body.topic || 'সাধারণ সাপোর্ট').trim().slice(0, 120);
  const messageType = String(body.messageType || 'text').trim().slice(0, 32);
  const rawText = String(body.text || '').trim().slice(0, 1800);
  const driveUrl = String(body.driveUrl || '').trim();
  const safeDriveUrl = /^https:\/\/(drive\.google\.com|lh3\.googleusercontent\.com)\//.test(driveUrl)
    ? driveUrl
    : '';
  const text = safeDriveUrl
    ? `${rawText || 'স্ক্রিনশট পাঠানো হয়েছে'}\n${safeDriveUrl}`.slice(0, 1800)
    : rawText;
  const formTitle = String(body.formTitle || 'লাইভ চ্যাট').trim().slice(0, 140);
  const scriptUrl = resolveAppsScriptUrlServer(body.appsScriptUrl);
  const sheetTitle = sanitizeSheetTitle(String(body.sheetTitle || 'Live Chat SMS'));
  const displayDateTime = formatDhakaNow();
  const isNewChat = Boolean(body.isNewChat) || messageType === 'new_chat';

  try {
    let userListed = false;
    if (isNewChat) {
      const userLabels: Record<string, string> = {};
      for (const f of LIVE_CHAT_USERS_FIELDS) userLabels[f.id] = f.label;
      try {
        const usrRes = await postToAppsScript(scriptUrl, {
          action: 'submit',
          allowDuplicateUid: false,
          sheetTitle: 'Live Chat Users',
          formTitle: 'Live Chat Users',
          fields: LIVE_CHAT_USERS_FIELDS,
          submission: {
            id: sanitizeCellValue(`usr_${sessionId}`),
            uidValue: sanitizeCellValue(sessionId),
            displayDateTime,
            status: 'pending',
            data: {
              session_id: sanitizeCellValue(sessionId.slice(0, 64)),
              visitor_name: sanitizeCellValue(senderName),
              contact: sanitizeCellValue(contact),
              topic: sanitizeCellValue(topic),
              first_message: sanitizeCellValue(text.slice(0, 1000) || 'নতুন চ্যাট শুরু হয়েছে'),
              form_title: sanitizeCellValue(formTitle),
            },
            fieldLabels: userLabels,
          },
        });
        userListed = Boolean(usrRes.ok && !usrRes.parsed?.skipped);
      } catch {
        // continue to SMS log
      }
    }

    const smsLabels: Record<string, string> = {};
    for (const f of LIVE_CHAT_SMS_FIELDS) smsLabels[f.id] = f.label;
    const rowId = `lc_${Date.now().toString(36)}_${randomRowSuffix(6)}`;
    const smsRes = await postToAppsScript(scriptUrl, {
      action: 'submit',
      allowDuplicateUid: true,
      sheetTitle,
      formTitle: sheetTitle,
      fields: LIVE_CHAT_SMS_FIELDS,
      submission: {
        id: rowId,
        uidValue: rowId,
        displayDateTime,
        status: senderRaw === 'agent' ? 'approved' : 'pending',
        data: {
          session_id: sanitizeCellValue(sessionId.slice(0, 64)),
          sender: sanitizeCellValue(senderLabel),
          sender_name: sanitizeCellValue(senderName),
          contact: sanitizeCellValue(contact),
          topic: sanitizeCellValue(topic),
          message_type: sanitizeCellValue(messageType),
          message: sanitizeCellValue(
            text || (messageType === 'image' ? 'স্ক্রিনশট পাঠানো হয়েছে' : ''),
          ),
          form_title: sanitizeCellValue(formTitle),
        },
        fieldLabels: smsLabels,
      },
    });

    if (!smsRes.ok || smsRes.parsed?.ok === false) {
      res.status(502).json({
        ok: false,
        error: smsRes.parsed?.error || 'Google Sheet-এ SMS সেভ করা যায়নি।',
      });
      return;
    }

    res.status(200).json({
      ok: true,
      logged: !smsRes.parsed?.skipped,
      skipped: Boolean(smsRes.parsed?.skipped),
      userListed,
      sheetTitle,
      usersSheetTitle: 'Live Chat Users',
    });
  } catch (err: any) {
    res.status(502).json({ ok: false, error: err?.message || 'Google Sheet সংযোগ ব্যর্থ হয়েছে।' });
  }
}
