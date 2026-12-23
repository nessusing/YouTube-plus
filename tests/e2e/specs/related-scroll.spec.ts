// F-24 the watch page's recommendations scroll themselves.
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { PUBLIC_LIST, VIDEOS } from '../support/env';
import { openWithSidebar, related, videoIdOf } from '../support/ui';
import { serviceWorker, storageGet, storageSet, waitForVideo } from '../support/yt';

const BOX = 'ytd-watch-flexy #secondary-inner > #related';

const top = (page: Page) => page.locator(BOX).evaluate((b) => b.scrollTop);
/** 'none' when the box is gone (one-column layout moves the recommendations). */
const overflow = (page: Page) => page.evaluate((sel) => { const b = document.querySelector(sel); return b ? getComputedStyle(b).overflowY : 'none'; }, BOX);
const anyTop = (page: Page) => page.evaluate(() => [...document.querySelectorAll('ytd-watch-flexy #related')].map((b) => b.scrollTop).reduce((a, b) => a + b, 0));
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** Mouse over the left column, away from the recommendations. */
const mouseAway = (page: Page) => page.mouse.move(200, 500);

async function setWatch(ctx: BrowserContext, watch: { autoScroll?: boolean; scrollSpeed?: number }): Promise<void> {
  const s = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as { watch?: object };
  await storageSet(ctx, 'sync', { settings: { ...s, watch: { autoScroll: true, scrollSpeed: 30, ...s.watch, ...watch } } });
}

async function cookie(ctx: BrowserContext, name: string): Promise<string | undefined> {
  return (await ctx.cookies('https://www.youtube.com')).find((c) => c.name === name)?.value;
}
async function setWide(ctx: BrowserContext, v: '0' | '1'): Promise<void> {
  await ctx.addCookies([{ name: 'wide', value: v, domain: '.youtube.com', path: '/', secure: true, expires: Math.floor(Date.now() / 1000) + 3600 * 24 * 365 }]);
}

/** A watch page in the two-column layout with the recommendations loaded, `n` of them at least. */
async function watch(page: Page, open: (p: string) => Promise<Page>, path = `/watch?v=${VIDEOS.a}`, n = 6): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await openWithSidebar(page, open, path);
  await mouseAway(page);
  await expect(related(page).nth(n - 1)).toBeVisible({ timeout: 30_000 });
}

/** The column is moving: it starts a moment after the recommendations show, and what loads above them can still shift it. */
const started = (page: Page) => expect.poll(() => top(page)).toBeGreaterThan(10);

/** How far it moved in `ms`. */
async function moved(page: Page, ms: number): Promise<number> {
  const a = await top(page);
  await page.waitForTimeout(ms);
  return (await top(page)) - a;
}

test.describe('F-24 recommendations auto-scroll', () => {
  let wideBefore: string | undefined;
  test.beforeEach(async ({ ctx }) => {
    wideBefore = await cookie(ctx, 'wide');
    await setWide(ctx, '0');
    await setWatch(ctx, { autoScroll: true, scrollSpeed: 30 });
  });
  test.afterEach(async ({ ctx }) => {
    if (wideBefore === '0' || wideBefore === '1') await setWide(ctx, wideBefore);
    await setWatch(ctx, { autoScroll: true, scrollSpeed: 30 });
  });

  test('F-24-AC1 the right column is a window-high box that scrolls on its own, chips pinned; the page still scrolls and F-08 still floats', { tag: '@smoke' }, async ({ page, open }) => {
    await watch(page, open);
    expect(await overflow(page)).toBe('auto');
    // No scrollbar of its own: it takes no width.
    expect(await page.locator(BOX).evaluate((b) => (b as HTMLElement).offsetWidth - b.clientWidth)).toBe(0);
    const sec = (await page.locator('ytd-watch-flexy #secondary').boundingBox())!;
    const masthead = (await page.locator('#masthead-container').boundingBox())!;
    expect(sec.y).toBeCloseTo(masthead.y + masthead.height, -1);
    expect(sec.y + sec.height).toBeCloseTo(1000, -1);
    // Chips stay at the box's top after it scrolls.
    await page.locator(BOX).evaluate((b) => (b.scrollTop = 1200));
    const box = (await page.locator(BOX).boundingBox())!;
    const chips = (await page.locator(`${BOX} yt-chip-cloud-renderer`).first().boundingBox())!;
    expect(Math.abs(chips.y - box.y)).toBeLessThan(30);
    // The page scrolls as before; the column stays in view; F-08 floats.
    await expect.poll(async () => {
      await page.evaluate(() => window.scrollTo({ top: 1500, behavior: 'instant' }));
      return page.evaluate(() => document.documentElement.hasAttribute('data-ytpp-float'));
    }).toBe(true);
    // (Before the comments load the page may not reach 1500.)
    expect(await scrollY(page)).toBeGreaterThan(300);
    const after = (await page.locator('ytd-watch-flexy #secondary').boundingBox())!;
    expect(after.y).toBeCloseTo(sec.y, -1);
  });

  test('F-24-AC1 the pinned chips have the page\'s background, in the light and the dark theme', async ({ page, open }) => {
    await watch(page, open);
    const bgs = () => page.evaluate((sel) => ({
      header: getComputedStyle(document.querySelector(`${sel} ytd-item-section-renderer > #header`)!).backgroundColor,
      page: getComputedStyle(document.querySelector('ytd-app')!).backgroundColor,
    }), BOX);
    const light = await bgs();
    expect(light.header).toBe(light.page);
    const wasDark = await page.evaluate(() => document.documentElement.hasAttribute('dark'));
    await page.evaluate((on) => document.documentElement.toggleAttribute('dark', on), !wasDark);
    await expect.poll(async () => { const b = await bgs(); return b.header === b.page && b.page !== light.page; }).toBe(true);
  });

  test('F-24-AC2 moves up at about 30 px a second by default', async ({ page, open }) => {
    await watch(page, open);
    // While the page still loads, frames come late and what loads above shifts the list: measured until it has settled.
    await expect.poll(async () => {
      const d = await moved(page, 3000);
      return d > 60 && d < 130 ? 'about 90 px in 3 s' : `${d} px in 3 s`;
    }, { timeout: 25_000 }).toBe('about 90 px in 3 s');
  });

  test('F-24-AC2 the speed setting and the switch apply', async ({ page, open, ctx }) => {
    await watch(page, open);
    await setWatch(ctx, { scrollSpeed: 150 });
    await page.waitForTimeout(500);
    const fast = await moved(page, 2000);
    expect(fast).toBeGreaterThan(220);
    expect(fast).toBeLessThan(400);
    await setWatch(ctx, { autoScroll: false });
    await expect.poll(() => overflow(page)).not.toBe('auto');
    expect(await moved(page, 750)).toBe(0);
  });

  test('F-24-AC2 settings page: "Watch page → Auto-scroll recommendations", on at 30 by default; turning it off greys out the speed', async ({ ctx, page }) => {
    const s = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as Record<string, unknown>;
    const { watch: _, ...rest } = s;
    await storageSet(ctx, 'sync', { settings: rest });
    const extId = new URL((await serviceWorker(ctx)).url()).host;
    await page.goto(`chrome-extension://${extId}/options.html`);
    await page.getByRole('tab', { name: 'Player' }).click();
    const group = page.locator('.group', { has: page.locator('h3', { hasText: 'Watch page' }) });
    const sw = group.getByRole('switch', { name: /Auto-scroll recommendations/ });
    const speed = group.getByRole('spinbutton', { name: 'Speed' });
    await expect(sw).toBeChecked();
    await expect(speed).toHaveValue('30');
    await speed.fill('60');
    await speed.press('Enter');
    await expect.poll(async () => ((await storageGet(ctx, 'sync', 'settings')) as { watch: { scrollSpeed: number } }).watch.scrollSpeed).toBe(60);
    await sw.uncheck();
    await expect(speed).toBeDisabled();
    await expect.poll(async () => ((await storageGet(ctx, 'sync', 'settings')) as { watch: { autoScroll: boolean } }).watch.autoScroll).toBe(false);
  });

  test('F-24-AC3 stops while the mouse is over the column, the wheel still scrolls it, and it goes on from there', { tag: '@smoke' }, async ({ page, open }) => {
    await watch(page, open);
    await expect.poll(() => moved(page, 1500)).toBeGreaterThan(20);
    const box = (await page.locator('ytd-watch-flexy #secondary').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(300);
    expect(await moved(page, 1500)).toBe(0);
    await page.mouse.wheel(0, 600);
    await expect.poll(() => top(page)).toBeGreaterThan(500);
    await page.waitForTimeout(500);
    const wheeled = await top(page);
    await mouseAway(page);
    await page.waitForTimeout(1500);
    const now = await top(page);
    expect(now).toBeGreaterThan(wheeled + 20);
    expect(now).toBeLessThan(wheeled + 100);
  });

  test('F-24-AC4 at the end YouTube loads more; when nothing more comes it fades back to the first item', async ({ page, open, ctx }) => {
    test.setTimeout(300_000);
    await watch(page, open);
    // The first batch drawn completely: from here on the list only grows when YouTube loads more.
    let before = -1;
    await expect.poll(async () => {
      const n = await related(page).count();
      const settled = n === before;
      before = n;
      return settled;
    }, { intervals: [500] }).toBe(true);
    let far = 0;
    /**
     * Skip to `left` px before the end of what is loaded: the auto-scroll itself
     * still reaches the end each time. True once it went back to the top.
     */
    const skipAhead = async (left: number): Promise<boolean> => {
      const r = await page.locator(BOX).evaluate((b, a) => {
        const back = a.far > 2000 && b.scrollTop < 100;
        if (!back) b.scrollTop = Math.max(b.scrollTop, b.scrollHeight - b.clientHeight - a.left);
        return { back, top: b.scrollTop };
      }, { far, left });
      far = Math.max(far, r.top);
      return r.back;
    };
    await setWatch(ctx, { scrollSpeed: 300 });
    await skipAhead(600);
    await expect.poll(() => related(page).count(), { timeout: 30_000 }).toBeGreaterThan(before);
    // Watch for the jump back to the top, with the fade on the way.
    await page.locator(BOX).evaluate((b) => {
      const w = window as unknown as { __ytppFaded?: boolean };
      new MutationObserver(() => { if (b.style.opacity === '0') w.__ytppFaded = true; }).observe(b, { attributes: true, attributeFilter: ['style'] });
    });
    await expect.poll(() => skipAhead(150), { timeout: 240_000, intervals: [250] }).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __ytppFaded?: boolean }).__ytppFaded)).toBe(true);
    // And it keeps going from the top.
    await expect.poll(() => top(page)).toBeGreaterThan(100);
  });

  test('F-24-AC5 another chip or another video starts again from the top', async ({ page, open, ctx }) => {
    await watch(page, open);
    await setWatch(ctx, { scrollSpeed: 300 });
    await expect.poll(() => top(page)).toBeGreaterThan(600);
    await setWatch(ctx, { scrollSpeed: 30 });
    await page.waitForTimeout(500);
    const chips = page.locator(`${BOX} yt-chip-cloud-chip-renderer`);
    await chips.nth(1).click();
    await mouseAway(page);
    await expect.poll(() => top(page)).toBeLessThan(60);
    // Another video, in the page (not a reload).
    await setWatch(ctx, { scrollSpeed: 300 });
    await expect.poll(() => top(page)).toBeGreaterThan(600);
    const next = related(page).nth(3);
    const id = await videoIdOf(next);
    await page.locator(BOX).evaluate((b) => b.querySelectorAll('yt-lockup-view-model')[3]!.scrollIntoView({ block: 'center' }));
    await setWatch(ctx, { scrollSpeed: 30 });
    await page.waitForTimeout(500);
    await next.locator('a').first().click();
    await waitForVideo(page, id);
    await mouseAway(page);
    // Back at the top; a few seconds of 30 px/s since then.
    await expect.poll(() => top(page)).toBeLessThan(200);
  });

  test('F-24-AC6 theater mode and a narrow window are left alone', async ({ page, open, ctx }) => {
    await setWide(ctx, '1');
    await open(`/watch?v=${VIDEOS.a}`);
    await mouseAway(page);
    await expect(related(page).nth(5)).toBeAttached({ timeout: 30_000 });
    await expect.poll(() => page.locator('ytd-watch-flexy').evaluate((f) => f.hasAttribute('theater'))).toBe(true);
    expect(await overflow(page)).not.toBe('auto');
    expect(await moved(page, 750)).toBe(0);
    await setWide(ctx, '0');
    await page.setViewportSize({ width: 800, height: 1000 });
    await open(`/watch?v=${VIDEOS.a}`);
    await mouseAway(page);
    await expect(page.locator('ytd-watch-flexy yt-lockup-view-model').nth(5)).toBeAttached({ timeout: 30_000 });
    await expect.poll(() => page.locator('ytd-watch-flexy').evaluate((f) => f.hasAttribute('is-two-columns_'))).toBe(false);
    expect(await overflow(page)).not.toBe('auto');
    const a = await anyTop(page);
    await page.waitForTimeout(750);
    expect(await anyTop(page)).toBe(a);
  });

  test('F-24-AC8 a short video still scrolls, the comments load, and the first screen does not move', async ({ page, open }) => {
    await page.setViewportSize({ width: 1400, height: 1200 });
    await open(`/watch?v=${VIDEOS.zoo}`);
    await mouseAway(page);
    await expect(related(page).nth(3)).toBeVisible({ timeout: 30_000 });
    // Before any scroll: at the top, the whole player in view, and some page to scroll.
    expect(await scrollY(page)).toBe(0);
    const player = (await page.locator('ytd-watch-flexy #player-container').boundingBox())!;
    expect(player.y).toBeGreaterThanOrEqual(0);
    expect(player.y + player.height).toBeLessThanOrEqual(1200);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThanOrEqual(20);
    // A wheel scroll on the left column makes YouTube start the comments.
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.locator('ytd-comments#comments ytd-comment-thread-renderer').count(), { timeout: 30_000 }).toBeGreaterThan(0);
    expect(await page.locator('ytd-comments#comments').evaluate((c) => c.hasAttribute('disable-upgrade'))).toBe(false);
  });

  test('F-24-AC7 a playlist panel above stays put; only the recommendations under it scroll', async ({ page, open }) => {
    // Under the panel there is room for few, and YouTube may draw no more than that.
    await watch(page, open, `/watch?v=${VIDEOS.a}&list=${PUBLIC_LIST}`, 2);
    const panel = page.locator('ytd-watch-flexy #secondary ytd-playlist-panel-renderer#playlist');
    await expect(panel).toBeVisible();
    await started(page);
    const p0 = (await panel.boundingBox())!;
    expect(await moved(page, 2000)).toBeGreaterThan(30);
    const p1 = (await panel.boundingBox())!;
    expect(p1.y).toBeCloseTo(p0.y, 0);
    const box = (await page.locator(BOX).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(p1.y + p1.height - 1);
  });
});
