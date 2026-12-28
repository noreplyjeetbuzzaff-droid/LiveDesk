import { parseRequestBody, resolveEnvTelegramConfig } from '../_utils';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }
  const body = parseRequestBody(req);
  const configs = Array.isArray(body.configs) ? body.configs : [];
  const envCfg = resolveEnvTelegramConfig();
  res.status(200).json({
    ok: true,
    synced: configs.length,
    serverless: true,
    envConfigured: envCfg.enabled,
  });
}
