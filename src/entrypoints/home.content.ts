import { createLogger } from '@/core/log';
import { startHome } from '@/features/home';

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  // Early, so the home page does not show YouTube's layout first.
  runAt: 'document_start',
  main() {
    startHome().catch((e) => createLogger('home').error('start failed', e));
  },
});
