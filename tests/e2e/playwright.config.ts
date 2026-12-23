import { defineConfig } from '@playwright/test';

/** Specs that need no account: only public videos and lists, the player and the settings page. */
const GUEST = /\/(danmaku|danmaku-preview|fresh-profile|from-chip|lang|notify|pip|player|related-scroll|settings-layout)\.spec\.ts$/;

// L4: the built extension in Playwright's Chromium, on the real YouTube. Two
// browsers side by side (D-065): `e2e` is signed in with the profile `npm run
// e2e:login` prepared, one worker, as there is one account and the lists are
// shared; `guest` is not signed in and starts from an empty profile. A second
// guest slowed all three down so much that the speeds tested were off.
export default defineConfig<object, { guest: boolean }>({
  testDir: '.',
  globalSetup: './support/global-setup.ts',
  outputDir: './.out/results',
  workers: 2,
  fullyParallel: false,
  // One retry: a test that passes only on it is reported flaky, not failed (D-022).
  retries: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { outputFolder: './.out/report', open: 'never' }]],
  projects: [
    { name: 'e2e', testMatch: 'specs/**/*.spec.ts', testIgnore: GUEST, workers: 1 },
    { name: 'guest', testMatch: GUEST, workers: 1, use: { guest: true } },
    { name: 'cleanup', testMatch: 'tools/cleanup.spec.ts' },
  ],
});
