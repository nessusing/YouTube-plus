// F-25 the "From <channel>" chip in the watch page's sidebar, when YouTube has none.
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { author, chipData, items, SIDEBAR } from '../support/chips';
import { VIDEOS } from '../support/env';
import { openWithSidebar } from '../support/ui';
import { lastToast, pageLang, serviceWorker, setYouTubeLang, storageGet, storageSet, waitForExtension, waitForVideo } from '../support/yt';

const chips = (page: Page) => page.locator(`${SIDEBAR} yt-chip-cloud-chip-renderer`);
const chipTexts = async (page: Page) => (await chips(page).allTextContents()).map((t) => t.trim());
/** Each shown item's channel line and video id. */
const shown = (page: Page) => items(page).evaluateAll((ls) => ls.map((l) => ({
  id: [...l.querySelectorAll('a[href*="/watch?v="]')].map((a) => new URL((a as HTMLAnchorElement).href).searchParams.get('v'))[0],
  channel: l.querySelector('.yt-content-metadata-view-model__metadata-row, [class*="MetadataRow"]')?.textContent?.trim(),
})));
/** Bring the end of the list into view (the page or the sidebar box scrolls, F-24). */
const toEnd = (page: Page) => page.evaluate((sel) => {
  const end = document.querySelector(`${sel} ytd-continuation-item-renderer`) ?? [...document.querySelectorAll(`${sel} yt-lockup-view-model`)].pop();
  end?.scrollIntoView({ block: 'end' });
}, SIDEBAR);
/** The chip's look: what tells selected, hovered and plain apart. */
const look = (page: Page, i: number) => chips(page).nth(i).evaluate((c) => {
  // Not the <button> around it: that one has no background or color of its own, selected or not.
  const b = (c.querySelector('.ytChipShapeChip') ?? c.querySelector('button, [role="tab"], #chip-container') ?? c) as HTMLElement;
  const s = getComputedStyle(b);
  return { bg: s.backgroundColor, color: s.color, h: Math.round(b.getBoundingClientRect().height), font: `${s.fontSize} ${s.fontWeight}`, radius: s.borderRadius };
}, undefined, { timeout: 10_000 });

/**
 * YouTube shows its own "From <channel>" chip on some loads and not on others.
 * Take it out of the bar's data, as if YouTube had not sent it, and let the
 * extension look again; returns whether there was one.
 */
async function dropOfficialFrom(page: Page): Promise<boolean> {
  const name = await author(page);
  await expect.poll(async () => (await chipData(page)).length, { timeout: 20_000 }).toBeGreaterThan(0);
  return page.evaluate(({ sel, name }) => {
    const cloud = document.querySelector(`${sel} yt-chip-cloud-renderer`) as unknown as { data: { chips: { chipCloudChipRenderer?: { text?: { simpleText?: string }; ytppFromChip?: boolean } }[] } };
    const chips = cloud.data.chips.filter((c) => c.chipCloudChipRenderer?.ytppFromChip || !(c.chipCloudChipRenderer?.text?.simpleText ?? '').includes(name));
    if (chips.length === cloud.data.chips.length) return false;
    cloud.data = { ...cloud.data, chips };
    document.dispatchEvent(new Event('yt-page-data-updated'));
    return true;
  }, { sel: SIDEBAR, name });
}

async function noAutoScroll(ctx: BrowserContext, on = false): Promise<void> {
  const s = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as Record<string, unknown>;
  await storageSet(ctx, 'sync', { settings: { ...s, watch: { autoScroll: on, scrollSpeed: 30 } } });
}

async function watch(page: Page, open: (p: string) => Promise<Page>, v = VIDEOS.a): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await openWithSidebar(page, open, `/watch?v=${v}`);
  await page.mouse.move(200, 500);
  await expect(items(page).nth(3)).toBeVisible({ timeout: 30_000 });
  await dropOfficialFrom(page);
}

/** The setting (F-25-AC7), as the settings page writes it. */
async function setFromChip(ctx: BrowserContext, fromChip: boolean): Promise<void> {
  const s = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as { watch?: object };
  await storageSet(ctx, 'sync', { settings: { ...s, watch: { ...s.watch, fromChip } } });
}

test.describe('F-25 From <channel> chip', () => {
  test.beforeEach(async ({ ctx }) => noAutoScroll(ctx));
  test.afterEach(async ({ ctx }) => noAutoScroll(ctx, true));

  test('F-25-AC2 no official From chip: ours goes right after All, looking like the others', async ({ page, open }) => {
    await watch(page, open);
    const name = await author(page);
    await expect.poll(() => chipTexts(page)).toContain(`From ${name}`);
    const texts = await chipTexts(page);
    expect(texts[0]).toBe('All');
    expect(texts[1]).toBe(`From ${name}`);
    // Compared with All: on some loads YouTube sends no chip bar, and All and ours are all there is.
    const selected = await look(page, 0);
    const plain = await look(page, 1);
    expect(plain, 'look() tells selected and plain apart').not.toEqual(selected);
    if (texts.length > 2) expect(plain).toEqual(await look(page, 2));
    await chips(page).nth(1).hover();
    await page.waitForTimeout(400);
    const hovered = await look(page, 1);
    // Selected: like All was; All goes plain, like ours was.
    await chips(page).nth(1).click();
    await page.mouse.move(200, 500);
    await expect.poll(() => look(page, 1)).toEqual(selected);
    await expect.poll(() => look(page, 0)).toEqual(plain);
    // Hovered: All, plain now, looks like ours did.
    await chips(page).nth(0).hover();
    await page.waitForTimeout(400);
    expect(await look(page, 0)).toEqual(hovered);
    // Another of YouTube's chips clicked (All if there is no other): ours goes plain again.
    await chips(page).nth(texts.length > 2 ? 2 : 0).click();
    await page.mouse.move(200, 500);
    await expect.poll(() => look(page, 1)).toEqual(plain);
  });

  test('F-25-AC2 F-25-AC4 F-25-AC7 no chip bar at all: All and ours, both work; turned off, the bar goes', async ({ page, open, ctx }) => {
    await watch(page, open);
    const name = await author(page);
    // YouTube gives none on some loads; here on every one.
    await page.evaluate((sel) => {
      const s = document.querySelector(`${sel} ytd-item-section-renderer`) as HTMLElement & { data: object };
      s.data = { ...s.data, header: undefined };
      document.dispatchEvent(new Event('yt-page-data-updated'));
    }, SIDEBAR);
    await expect.poll(() => chipTexts(page)).toEqual(['All', `From ${name}`]);
    const own = await shown(page);
    await chips(page).nth(1).click();
    await expect.poll(async () => (await shown(page))[0]?.id).not.toBe(own[0]!.id);
    await chips(page).nth(0).click();
    await expect.poll(async () => (await shown(page))[0]?.id).toBe(own[0]!.id);
    // Turned off while ours is chosen: no bar, and YouTube's list again.
    await chips(page).nth(1).click();
    await expect.poll(async () => (await shown(page))[0]?.id).not.toBe(own[0]!.id);
    await setFromChip(ctx, false);
    try {
      await expect(chips(page)).toHaveCount(0);
      await expect.poll(async () => (await shown(page))[0]?.id).toBe(own[0]!.id);
    } finally {
      await setFromChip(ctx, true);
    }
  });

  test('F-25-AC2 the label follows YouTube\'s language', async ({ page, open, ctx }) => {
    try {
      await setYouTubeLang(ctx, 'zh-CN');
      await watch(page, open);
      expect(await pageLang(page)).toMatch(/^zh/i);
      const name = await author(page);
      await expect.poll(() => chipTexts(page)).toContain(`来自${name}`);
    } finally {
      await setYouTubeLang(ctx, 'en');
      await page.goto('https://www.youtube.com/');
      await waitForExtension(page);
    }
  });

  test('F-25-AC3 clicking it shows the channel\'s other videos as sidebar items, with the ⋮ menu; more load at the end; an item opens', { tag: '@smoke' }, async ({ page, open }) => {
    await watch(page, open);
    const name = await author(page);
    await expect.poll(() => chipTexts(page)).toContain(`From ${name}`);
    await chips(page).nth(1).click();
    await page.mouse.move(200, 500);
    await expect.poll(async () => (await shown(page)).every((s) => s.channel === name)).toBe(true);
    const list = await shown(page);
    expect(list.length).toBeGreaterThan(5);
    expect(list.map((s) => s.id)).not.toContain(VIDEOS.a);
    // Thumbnail with duration, title, views and date: the sidebar's look.
    const first = items(page).first();
    await expect(first.locator('img').first()).toBeVisible();
    await expect(first.locator('badge-shape, .yt-badge-shape, [class*="Badge"]').first()).toContainText(/\d+:\d\d/);
    await expect(first.locator('h3, [class*="Title"]').first()).not.toBeEmpty();
    await expect(first).toContainText(/\d[\d.,]*[KMB]?( views)?\W*\d+ ?\w+ ago/); // "29K 3w ago"
    // YouTube's own ⋮ menu.
    await first.hover();
    await first.locator('button[aria-label]').last().click();
    await expect(page.locator('ytd-popup-container yt-list-item-view-model').first()).toBeVisible();
    const menu = (await page.locator('ytd-popup-container yt-list-item-view-model').allTextContents()).map((t) => t.trim());
    expect(menu).toEqual(expect.arrayContaining(['Save to playlist', 'Share']));
    await page.keyboard.press('Escape');
    // More at the end of the list.
    const before = await items(page).count();
    await expect.poll(async () => {
      await toEnd(page);
      return items(page).count();
    }, { timeout: 30_000 }).toBeGreaterThan(before);
    const more = await shown(page);
    expect(more.every((s) => s.channel === name)).toBe(true);
    expect(new Set(more.map((s) => s.id)).size).toBe(more.length);
    // Opening one.
    await page.evaluate(() => window.scrollTo(0, 0));
    await items(page).first().scrollIntoViewIfNeeded();
    const id = list[0]!.id!;
    await items(page).first().locator('a[href*="/watch"]').first().click();
    await waitForVideo(page, id);
  });

  test('F-25-AC4 All brings back the recommendations', async ({ page, open }) => {
    await watch(page, open);
    const name = await author(page);
    const before = (await shown(page)).map((s) => s.id);
    await expect.poll(() => chipTexts(page)).toContain(`From ${name}`);
    await chips(page).nth(1).click();
    await expect.poll(async () => (await shown(page)).every((s) => s.channel === name)).toBe(true);
    await chips(page).nth(0).click();
    await expect.poll(async () => (await shown(page)).slice(0, 5).map((s) => s.id)).toEqual(before.slice(0, 5));
  });

  test('F-24-AC5 our chip, too, starts the auto-scroll again from the top', async ({ page, open, ctx }) => {
    await noAutoScroll(ctx, true);
    await watch(page, open);
    const name = await author(page);
    await expect.poll(() => chipTexts(page)).toContain(`From ${name}`);
    await page.locator(SIDEBAR).evaluate((b) => { b.scrollTop = 800; });
    await chips(page).nth(1).click();
    expect(await page.locator(SIDEBAR).evaluate((b) => b.scrollTop)).toBeLessThan(60);
  });

  test('F-25-AC5 a channel with no other videos gets no chip', async ({ page, open }) => {
    // VIDEOS.zoo is its channel's only video. YouTube may give it no chip bar at all, so no watch().
    const asked = page.waitForResponse((r) => r.url().includes('/youtubei/v1/browse') && (r.request().postData() ?? '').includes('EgZ2aWRlb3PyBgQKAjoA'), { timeout: 30_000 });
    await page.setViewportSize({ width: 1400, height: 1000 });
    await open(`/watch?v=${VIDEOS.zoo}`);
    await (await asked).finished();
    await page.waitForTimeout(1500);
    const texts = await chipTexts(page);
    expect(texts.some((t) => t.startsWith('From '))).toBe(false);
  });

  test('F-25-AC6 the channel videos cannot be fetched: no chip, the list stays as it is', async ({ page, open }) => {
    let aborted = 0;
    await page.route('**/youtubei/v1/browse?**', (route) => {
      const body = route.request().postData() ?? '';
      if (!body.includes('EgZ2aWRlb3PyBgQKAjoA')) return route.continue();
      aborted++;
      return route.abort();
    });
    await page.setViewportSize({ width: 1400, height: 1000 });
    await openWithSidebar(page, open, `/watch?v=${VIDEOS.a}`);
    await page.mouse.move(200, 500);
    await expect(items(page).nth(3)).toBeVisible({ timeout: 30_000 });
    // The extension did ask, and got nothing.
    await expect.poll(() => aborted).toBeGreaterThan(0);
    // On some loads YouTube sends no chip bar at all; then there must be none later either.
    const bar = (await chipData(page)).length > 0;
    if (bar) await dropOfficialFrom(page);
    await page.waitForTimeout(1500);
    const texts = await chipTexts(page);
    expect(texts.some((t) => t.startsWith('From '))).toBe(false);
    expect(texts[0]).toBe(bar ? 'All' : undefined);
  });

  test('F-25-AC6 loading more fails: a notice says so and the list stays', async ({ page, open }) => {
    await watch(page, open);
    const name = await author(page);
    await expect.poll(() => chipTexts(page)).toContain(`From ${name}`);
    // From here on every browse is a "more" (bodies may be gzipped, so not read).
    await page.route('**/youtubei/v1/browse?**', (route) => route.abort());
    await chips(page).nth(1).click();
    await page.mouse.move(200, 500);
    await expect.poll(async () => (await shown(page)).every((s) => s.channel === name)).toBe(true);
    const n = await items(page).count();
    await expect.poll(async () => {
      await toEnd(page);
      return lastToast(page);
    }, { timeout: 30_000 }).toBe('Couldn\'t load more videos from this channel');
    // The list stays as loaded (YouTube may still be drawing the first page, hence `>=`), nothing more comes.
    const after = await items(page).count();
    expect(after).toBeGreaterThanOrEqual(n);
    await page.waitForTimeout(3000);
    expect(await items(page).count()).toBe(after);
    expect((await shown(page)).every((x) => x.channel === name)).toBe(true);
  });

  test('F-25-AC7 the setting turns the chip off and on', async ({ page, open, ctx }) => {
    await watch(page, open);
    const name = await author(page);
    await expect.poll(async () => (await chipData(page)).some((c) => c.ours)).toBe(true);
    try {
      await setFromChip(ctx, false);
      await expect.poll(async () => (await chipData(page)).some((c) => c.ours)).toBe(false);
      await expect.poll(() => chipTexts(page)).not.toContain(`From ${name}`);
      await setFromChip(ctx, true);
      await expect.poll(async () => (await chipData(page)).some((c) => c.ours)).toBe(true);
    } finally {
      await setFromChip(ctx, true);
    }
  });

  test('F-25-AC7 settings page: "Watch page" has the From chip switch, on by default', async ({ ctx, page }) => {
    const s = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as { watch?: Record<string, unknown> };
    const { fromChip: _, ...watch } = s.watch ?? {};
    await storageSet(ctx, 'sync', { settings: { ...s, watch } });
    const extId = new URL((await serviceWorker(ctx)).url()).host;
    await page.goto(`chrome-extension://${extId}/options.html`);
    await page.getByRole('tab', { name: 'Player' }).click();
    const group = page.locator('.group', { has: page.locator('h3', { hasText: 'Watch page' }) });
    const sw = group.getByRole('switch', { name: /From <channel>/ });
    await expect(sw).toBeChecked();
    await sw.uncheck();
    await expect.poll(async () => ((await storageGet(ctx, 'sync', 'settings')) as { watch: { fromChip: boolean } }).watch.fromChip).toBe(false);
    await sw.check();
    await expect.poll(async () => ((await storageGet(ctx, 'sync', 'settings')) as { watch: { fromChip: boolean } }).watch.fromChip).toBe(true);
  });
});
