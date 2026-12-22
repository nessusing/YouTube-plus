import { startDigestMain } from '@/features/digest/main-world';

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    startDigestMain();
  },
});
