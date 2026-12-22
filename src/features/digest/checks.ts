// Digest later self-checks (F-27-AC17), run in the service worker.

import { t } from '@/core/i18n';
import type { SelfCheck } from '@/core/selfcheck';
import type { NotebookClient } from './client';
import { NotebookError } from './types';

export function digestChecks(client: Pick<NotebookClient, 'tokens' | 'quota' | 'countNotebooks'>): SelfCheck[] {
  let signedIn = false;
  return [
    {
      feature: 'digest',
      name: 'check.digest.login',
      async run() {
        signedIn = false;
        try {
          await client.tokens(true);
          signedIn = true;
          return { status: 'pass', detail: t('check.digest.notebooks', { n: await client.countNotebooks() }) };
        } catch (e) {
          if (e instanceof NotebookError && e.code === 'auth') return { status: 'fail', detail: t('digest.fail.auth') };
          return { status: 'fail', detail: e instanceof Error ? e.message : String(e) };
        }
      },
    },
    {
      feature: 'digest',
      name: 'check.digest.quota',
      async run() {
        if (!signedIn) return { status: 'skip', detail: t('check.prevFailed') };
        const q = await client.quota();
        return q ? { status: 'pass', detail: t('digest.left', { n: Math.round(q.left) }) } : { status: 'warn', detail: t('check.digest.noQuota') };
      },
    },
  ];
}
