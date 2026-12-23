// Playwright fixtures: one Chromium with the extension and the signed-in
// profile per run; a fresh tab per test; test lists from a pool kept between runs.

import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { EXTENSION_DIR, LAUNCH_ARGS, PROFILE_DIR, WINDOW } from './env';
import { extensionLang, pageLang, rpc, serviceWorker, setQueueProfile, setYouTubeLang, storageGet, storageSet, TestLists, waitForExtension, type Identity, type QueueProfile } from './yt';

export interface Account {
  me: Identity & { key: string };
  /** A YouTube tab kept open for reads and for edits "from elsewhere". */
  helper: Page;
}

interface TestFixtures {
  page: Page;
  lists: TestLists;
  /** Set this identity's queue settings, as the settings page would. */
  setProfile: (p: QueueProfile) => Promise<void>;
  /** A YouTube page with the extension ready. */
  open: (path: string) => Promise<Page>;
}

interface WorkerFixtures {
  /** Not signed in, in a new profile of its own (the `guest` project); `account`, `lists` and `setProfile` need the other. */
  guest: boolean;
  ctx: BrowserContext;
  account: Account;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  guest: [false, { scope: 'worker', option: true }],

  ctx: [async ({ guest }, use, info) => {
    if (!existsSync(`${EXTENSION_DIR}/manifest.json`)) throw new Error(`no build at ${EXTENSION_DIR}: run wxt build (npm run test:e2e does)`);
    if (!guest && !existsSync(PROFILE_DIR)) throw new Error(`no signed-in profile at ${PROFILE_DIR}: run npm run e2e:login first`);
    const profile = guest ? mkdtempSync(join(tmpdir(), 'ytpp-guest-')) : PROFILE_DIR;
    const ctx = await chromium.launchPersistentContext(profile, {
      // The new headless mode ('chromium' channel) runs extensions.
      ...(WINDOW === 'headless' ? { headless: true, channel: 'chromium' } : { headless: false }),
      args: LAUNCH_ARGS,
      viewport: null,
    });
    // An element that is not there fails its test in half a minute, not when the whole test times out (D-065).
    ctx.setDefaultTimeout(30_000);
    ctx.setDefaultNavigationTimeout(60_000);
    if (WINDOW === 'minimized') {
      const minimize = async (page: Page) => {
        const cdp = await ctx.newCDPSession(page);
        const { windowId } = (await cdp.send('Browser.getWindowForTarget')) as { windowId: number };
        await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
        await cdp.detach();
      };
      for (const p of ctx.pages()) await minimize(p).catch(() => {});
      ctx.on('page', (p) => void minimize(p).catch(() => {}));
    }
    // Each build starts with empty storage (EXTENSION_DIR): before any page, TL;DR off, or it asks Gemini about every thumbnail.
    if (!(await storageGet(ctx, 'sync', 'settings'))) await storageSet(ctx, 'sync', { settings: { features: { tldr: false } } });
    if (guest) {
      await setYouTubeLang(ctx, 'en');
      // A new install opens the settings page; out of the way before the first test.
      const isOptions = (p: Page) => p.url().includes('/options.html');
      await expect.poll(() => ctx.pages().some(isOptions), { message: 'the settings page opens on install' }).toBe(true);
      for (const p of ctx.pages().filter(isOptions)) await p.close();
    }
    // Filming a page with a video playing takes three times the CPU of the rest, and DOM snapshots slow
    // every step down. A failure starts a new worker, so its retry has both (D-065).
    const again = info.workerIndex !== info.parallelIndex;
    await ctx.tracing.start({ screenshots: again, snapshots: again });
    await use(ctx);
    await ctx.tracing.stop();
    await ctx.close();
    if (guest) rmSync(profile, { recursive: true, force: true });
  }, { scope: 'worker' }],

  account: [async ({ ctx }, use) => {
    await serviceWorker(ctx);
    // The extension's language follows YouTube's (F-04), and the suite reads
    // our English texts, so YouTube itself is put in English for this profile.
    await setYouTubeLang(ctx, 'en');
    const helper = await ctx.newPage();
    await helper.goto('https://www.youtube.com/');
    await waitForExtension(helper);
    const hl = await pageLang(helper);
    if (!/^en\b/i.test(hl)) throw new Error(`YouTube is shown in "${hl}" even with PREF hl=en: set this account's YouTube language to English (avatar → Language) in the e2e profile`);
    // Nothing stored yet (a fresh copy of the extension): it goes by the browser, which is in English.
    await expect.poll(async () => (await extensionLang(ctx)) ?? 'en', { message: 'the extension did not follow YouTube to English' }).toBe('en');
    const me = await rpc<Identity>(helper, 'identity');
    if (!me.loggedIn || !me.key) throw new Error('not signed in to YouTube in the e2e profile: run npm run e2e:login');
    const left = await TestLists.sweep(helper);
    if (left.length) console.log(`deleted ${left.length} test list(s) left by an earlier run`);
    // TL;DR off (it would call Gemini for every thumbnail).
    const settings = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as { features?: Record<string, boolean> };
    await storageSet(ctx, 'sync', { settings: { ...settings, features: { ...settings.features, tldr: false, queue: true, player: true } } });
    await use({ me: me as Account['me'], helper });
    await helper.close();
  }, { scope: 'worker' }],

  page: async ({ ctx }, use, info) => {
    // YouTube remembers theater mode in the profile: a test that left it on would change every page after it.
    await ctx.addCookies([{ name: 'wide', value: '0', domain: '.youtube.com', path: '/', secure: true, expires: Math.floor(Date.now() / 1000) + 365 * 86400 }]);
    await ctx.tracing.startChunk({ title: info.title });
    const page = await ctx.newPage();
    await use(page);
    const failed = info.status !== info.expectedStatus;
    await ctx.tracing.stopChunk(failed ? { path: info.outputPath('trace.zip') } : undefined);
    if (failed) {
      const shot = await page.screenshot({ timeout: 10_000 }).catch(() => undefined);
      if (shot) await info.attach('screenshot.png', { body: shot, contentType: 'image/png' });
      const log = await storageGet(ctx, 'local', 'log').catch(() => undefined);
      if (log) await info.attach('extension-log.json', { body: JSON.stringify(log, null, 2), contentType: 'application/json' });
    }
    await page.close();
  },

  lists: async ({ account }, use) => {
    const lists = new TestLists(account.helper);
    await use(lists);
    await lists.release();
  },

  setProfile: async ({ ctx, account }, use) => {
    await use((p) => setQueueProfile(ctx, account.me.key, p));
    // Leave the identity on the native queue between tests.
    await setQueueProfile(ctx, account.me.key, { mode: 'native', removeWatched: true });
  },

  open: async ({ page }, use) => {
    await use(async (path) => {
      await page.goto(`https://www.youtube.com${path}`);
      // The settings page the extension opens as it is loaded can lie over this one, and Chromium draws a covered page about once a second.
      await page.bringToFront();
      await waitForExtension(page);
      return page;
    });
  },
});

export { expect } from '@playwright/test';
