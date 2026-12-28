import { resolveEnvTelegramConfig } from '../../_utils';

export default async function handler(_req: any, res: any) {
  const cfg = resolveEnvTelegramConfig();
  res.status(200).json({
    ok: true,
    configured: cfg.enabled,
    source: cfg.enabled ? 'env' : 'none',
    syncedFormsCount: 0,
  });
}
