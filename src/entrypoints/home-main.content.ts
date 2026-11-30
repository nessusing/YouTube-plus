import { startHomeMain } from '@/features/home/home-main';

// Page JS world: the preview player's API and the side guide's drawer (F-26).
export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  world: 'MAIN',
  runAt: 'document_idle',
  main() {
    startHomeMain();
  },
});
