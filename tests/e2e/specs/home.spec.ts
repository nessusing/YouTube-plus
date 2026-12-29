// F-26 the compact home page. The browser is muted (--mute-audio); "sound on"
// is the preview player's own mute state. F-26-AC11 (YouTube's "Playback in
// feeds" off) is L1 only: turning it off would change the test account.
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { VIDEOS } from '../support/env';
import { NATIVE_QUEUE_ITEM, OUR_ITEM, toMini, videoIdOf } from '../support/ui';
import { panelData, player, serviceWorker, storageGet, storageSet } from '../support/yt';

type Stored = { features?: Record<string, boolean>; home?: Record<string, unknown>; tldr?: Record<string, unknown> };
type Home = Partial<{
  title: boolean; channel: boolean; stats: boolean; avatar: boolean;
  perRow: number; gap: number; rowGap: number; rounded: boolean;
  hideMasthead: boolean; hideGuide: boolean; hideChips: boolean;
  shorts: boolean; sound: boolean;
}>;

async function setHome(ctx: BrowserContext, on: boolean, home: Home = {}): Promise<void> {
  const s = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as Stored;
  await storageSet(ctx, 'sync', { settings: { ...s, features: { ...s.features, home: on }, home } });
}

const HOME = 'ytd-browse[page-subtype="home"]:not([hidden])';
/** Videos in the grid itself, not in the Shorts and other sections. */
const items = (page: Page) => page.locator(`${HOME} ytd-rich-grid-renderer > #contents > ytd-rich-item-renderer`);
const thumbOf = (item: Locator) => item.locator('a.ytLockupViewModelContentImage');
/** Single videos: a Mix's preview has no mute or captions button (YouTube's own). */
const videos = (page: Page) => items(page).filter({ has: page.locator('a.ytLockupViewModelContentImage:not([href*="list="])') });
const overlay = (page: Page) => page.locator('ytpp-home-hover');
const MENU_ITEMS = 'ytd-popup-container yt-list-item-view-model, ytd-popup-container ytd-menu-service-item-renderer';
const menuItems = (page: Page) => page.locator(MENU_ITEMS).filter({ visible: true });

async function openHome(page: Page, open: (p: string) => Promise<Page>, width = 1600): Promise<void> {
  await page.setViewportSize({ width, height: 1000 });
  await open('/');
  await expect(items(page).nth(3)).toBeVisible({ timeout: 30_000 });
}

/**
 * Videos per row, from the card width. (Counting the first row does not work:
 * YouTube puts the Shorts section after its own count of videos.)
 */
const firstRow = (page: Page) => page.locator(`${HOME} ytd-rich-grid-renderer > #contents`).evaluate((c) => {
  const item = [...c.children].find((e) => e.tagName === 'YTD-RICH-ITEM-RENDERER' && e.getBoundingClientRect().width > 0)!;
  const cs = getComputedStyle(item);
  const outer = item.getBoundingClientRect().width + parseFloat(cs.marginLeft) + parseFloat(cs.marginRight);
  return Math.round(c.clientWidth / outer);
});

interface Preview { vid?: string; state?: number; time: number; muted?: boolean; active: boolean }
const preview = (page: Page) => page.evaluate((): Preview => {
  const p = document.querySelector('#video-preview #inline-preview-player') as (HTMLElement & {
    getVideoData?(): { video_id?: string }; getPlayerState?(): number; getCurrentTime?(): number; isMuted?(): boolean;
  }) | null;
  const box = document.querySelector('#video-preview ytd-video-preview');
  return {
    vid: p?.getVideoData?.()?.video_id, state: p?.getPlayerState?.(), time: p?.getCurrentTime?.() ?? 0, muted: p?.isMuted?.(),
    active: !!box?.classList.contains('ytdVideoPreviewActive'),
  };
});

/** Hover a card until YouTube's preview of it plays. */
async function hoverPlay(page: Page, item: Locator): Promise<string> {
  const id = await videoIdOf(item);
  await thumbOf(item).hover();
  await expect.poll(async () => { const p = await preview(page); return p.vid === id && p.state === 1; }, { message: `preview of ${id} playing`, timeout: 20_000 }).toBe(true);
  return id;
}

/** Somewhere that is not a card: the top bar's search box. */
const away = (page: Page) => page.mouse.move(800, 28);

type Rect = { x: number; y: number; width: number; height: number };
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const box = async (l: Locator): Promise<Rect> => {
  const b = await l.boundingBox({ timeout: 10_000 });
  if (!b) throw new Error('not on screen');
  return b;
};

test.afterEach(async ({ ctx }) => {
  await setHome(ctx, false);
});

test.describe('F-26 compact home page', () => {
  test('F-26-AC1 a switch on the settings page\'s Home tab, off by default, in step with the General tab', async ({ ctx, account }) => {
    void account;
    const extId = new URL((await serviceWorker(ctx)).url()).host;
    const opts = await ctx.newPage();
    try {
      await opts.goto(`chrome-extension://${extId}/options.html`);
      const inGeneral = opts.locator('section:visible input[data-feature="home"]');
      await expect(inGeneral).not.toBeChecked();
      await inGeneral.check({ force: true });
      await opts.getByRole('tab', { name: 'Home' }).click();
      const sw = opts.locator('section:visible').getByRole('switch', { name: /^Compact layout/ });
      await expect(sw).toBeChecked();
      await sw.uncheck({ force: true });
      await expect.poll(async () => ((await storageGet(ctx, 'sync', 'settings')) as Stored).features?.home).toBe(false);
      await opts.getByRole('tab', { name: 'General' }).click();
      await expect(inGeneral).not.toBeChecked();
    } finally {
      await opts.close();
    }
  });

  test('F-26-AC1 turning it on and off takes effect on the open home page at once; off is YouTube\'s own', async ({ page, open, ctx, account }) => {
    void account;
    await openHome(page, open);
    const official = await firstRow(page);
    await expect(items(page).first().locator('h3')).toBeVisible();
    await setHome(ctx, true);
    await expect(items(page).first().locator('h3')).toBeHidden();
    await expect.poll(() => firstRow(page)).not.toBe(official);
    await setHome(ctx, false);
    await expect(items(page).first().locator('h3')).toBeVisible();
    await expect.poll(() => firstRow(page)).toBe(official);
    expect(await page.locator('#ytpp-home').count()).toBe(0);
  });

  test('F-26-AC2 F-26-AC8 only the home page changes: ☰ pulls out the guide, and the next page has YouTube\'s guide and cards back', async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true);
    await openHome(page, open);
    const margin = () => page.locator('ytd-page-manager').evaluate((e) => parseFloat(getComputedStyle(e).marginLeft));
    expect(await margin()).toBe(0);
    await page.locator('ytd-masthead #guide-button button').first().click();
    const subs = page.locator('tp-yt-app-drawer#guide a[href="/feed/subscriptions"]').first();
    await expect(subs).toBeVisible();
    await subs.click();
    await expect(page).toHaveURL(/\/feed\/subscriptions/);
    const subItem = page.locator('ytd-browse[page-subtype="subscriptions"] ytd-rich-item-renderer').first();
    await expect(subItem).toBeVisible({ timeout: 30_000 });
    await expect(subItem.locator('h3')).toBeVisible();
    // YouTube's own guide (full or narrow, as the user left it) is back.
    await expect.poll(margin).toBeGreaterThan(0);
    await expect(page.locator('tp-yt-app-drawer#guide[persistent]')).toHaveCount(1);
    await page.goBack();
    await expect(items(page).first()).toBeVisible();
    await expect(items(page).first().locator('h3')).toBeHidden();
    await expect.poll(margin).toBe(0);
  });

  test('F-26-AC3 only the thumbnail and its length by default; title, channel, views and time, avatar each come back with their switch', { tag: '@smoke' }, async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true);
    await openHome(page, open);
    const card = videos(page).first();
    const title = card.locator('h3');
    const avatar = card.locator('.ytLockupMetadataViewModelAvatar');
    const row = card.locator('.ytContentMetadataViewModelMetadataRow').first();
    const channel = row.locator('> .ytContentMetadataViewModelMetadataText').first();
    const time = card.locator('.ytContentMetadataViewModelMetadataTextLastPart');
    await expect(thumbOf(card).locator('img')).toBeVisible();
    await expect(thumbOf(card).locator('badge-shape').first()).toBeVisible();
    for (const l of [title, avatar, channel, time]) await expect(l).toBeHidden();

    await setHome(ctx, true, { title: true });
    await expect(title).toBeVisible();
    for (const l of [avatar, channel, time]) await expect(l).toBeHidden();
    await setHome(ctx, true, { channel: true });
    await expect(channel).toBeVisible();
    await expect(time).toBeHidden();
    await setHome(ctx, true, { stats: true });
    await expect(time).toBeVisible();
    await expect(channel).toBeHidden();
    await setHome(ctx, true, { avatar: true });
    await expect(avatar).toBeVisible();
    await expect(title).toBeHidden();
  });

  test('F-26-AC4 F-26-AC10 F-01-AC8 title off: hovering shows the title over the top and ⋮ left of the preview\'s mute button, clear of its controls; ⋮ opens YouTube\'s menu', async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true);
    await openHome(page, open);
    await away(page);
    await expect(overlay(page)).toBeHidden();
    const card = videos(page).nth(1);
    await hoverPlay(page, card);
    await expect(overlay(page)).toBeVisible();
    const text = (await card.locator('.ytLockupMetadataViewModelTitle').textContent())!.trim();
    await expect(overlay(page).locator('.title')).toHaveText(text);
    // The home page's own video title style.
    expect(await overlay(page).locator('.title').evaluate((e) => `${getComputedStyle(e).fontSize}/${getComputedStyle(e).lineHeight}`)).toBe('16px/22px');
    const thumb = await box(thumbOf(card));
    const over = await box(overlay(page));
    expect(Math.abs(over.y - thumb.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(over.x - thumb.x)).toBeLessThanOrEqual(1);

    // YouTube's preview controls: mute and captions top right, the seek bar along the bottom.
    const mute = await box(page.locator('#video-preview .ytmMuteButtonButton'));
    const cc = await box(page.locator('#video-preview .ytmClosedCaptioningButtonButton'));
    const seek = await box(page.locator('#video-preview yt-progress-bar').first());
    const menu = await box(overlay(page).locator('button'));
    const title = await box(overlay(page).locator('.title'));
    for (const c of [mute, cc, seek]) {
      expect(overlaps(menu, c)).toBe(false);
      expect(overlaps({ ...title, width: title.width - 100 }, c)).toBe(false); // the title text, not its right padding
    }
    expect(menu.x + menu.width).toBeLessThanOrEqual(mute.x + 1);
    expect(Math.abs(menu.y + menu.height / 2 - (mute.y + mute.height / 2))).toBeLessThanOrEqual(6);
    // The title strip's right padding leaves the buttons uncovered by text.
    expect(await overlay(page).locator('.title').evaluate((e) => parseFloat(getComputedStyle(e).paddingRight))).toBeGreaterThanOrEqual(thumb.x + thumb.width - menu.x);

    await overlay(page).locator('button').click();
    await expect(menuItems(page).first()).toBeVisible();
    // YouTube's menu opens next to the ⋮ (below it, or above when there is no room).
    const drop = await box(page.locator('ytd-popup-container tp-yt-iron-dropdown').filter({ visible: true }).first());
    expect(Math.abs(drop.x - menu.x)).toBeLessThan(60);
    const below = Math.abs(drop.y - (menu.y + menu.height)) < 40;
    const above = Math.abs(drop.y + drop.height - menu.y) < 40;
    expect(below || above, JSON.stringify({ menu, drop })).toBe(true);
    expect((await menuItems(page).allInnerTexts()).length).toBeGreaterThanOrEqual(3);
    await page.keyboard.press('Escape');
  });

  test('F-26-AC5 TL;DR icons stay on the thumbnails, and the ⋮ menu\'s Add to queue works', async ({ page, open, ctx, account }) => {
    void account;
    const s = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as Stored;
    // TL;DR on without prefetch: icons, no Gemini calls (as in tldr.spec.ts).
    await storageSet(ctx, 'sync', { settings: { ...s, features: { ...s.features, home: true, tldr: true }, home: {}, tldr: { ...s.tldr, prefetch: false } } });
    try {
      await openHome(page, open);
      const card = videos(page).nth(2);
      await expect(card.locator('ytpp-tldr-icon')).toHaveCount(1, { timeout: 20_000 });
      await expect(card.locator('ytpp-tldr-icon')).toBeVisible();
      const id = await videoIdOf(card);
      await thumbOf(card).hover();
      await expect(overlay(page)).toBeVisible();
      await overlay(page).locator('button').click();
      await expect(menuItems(page).first()).toBeVisible();
      await page.waitForTimeout(500); // our relabel runs a frame or two after the menu opens
      const add = menuItems(page).filter({ hasText: OUR_ITEM }).or(menuItems(page).filter({ hasText: NATIVE_QUEUE_ITEM })).first();
      await add.click();
      await expect.poll(async () => (await panelData(page)).videoIds, { timeout: 20_000 }).toContain(id);
    } finally {
      const now = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as Stored;
      await storageSet(ctx, 'sync', { settings: { ...now, features: { ...now.features, tldr: false }, tldr: s.tldr } });
    }
  });

  test('F-26-AC6 per row: about 320 px each by default (7–8 across 2560 px); a fixed 3–10 wins', async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true);
    await openHome(page, open);
    const width = await page.locator(`${HOME} ytd-rich-grid-renderer`).evaluate((e) => e.clientWidth);
    await expect.poll(() => firstRow(page)).toBe(Math.round((width - 4) / 320));
    await page.setViewportSize({ width: 2560, height: 1000 });
    await expect.poll(async () => { const n = await firstRow(page); return n >= 7 && n <= 8; }).toBe(true);
    for (const n of [3, 10]) {
      await setHome(ctx, true, { perRow: n });
      await expect.poll(() => firstRow(page)).toBe(n);
    }
  });

  test('F-26-AC7 the gaps across and between rows follow their settings (default 4 px each); square corners unless turned on', async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true);
    await openHome(page, open);
    const gaps = () => items(page).evaluateAll((els) => {
      const r = els.slice(0, 40).map((e) => e.querySelector('a.ytLockupViewModelContentImage')!.getBoundingClientRect()).filter((x) => x.width > 0);
      const a = r[0]!, b = r[1]!;
      // Between rows: the smallest gap down a column (a Shorts section may sit between some rows).
      const downs = r.flatMap((x) => r.filter((y) => Math.abs(y.left - x.left) < 1 && y.top > x.bottom - 1).map((y) => y.top - x.bottom));
      return [Math.round(b.left - a.right), Math.round(Math.min(...downs))];
    });
    // YouTube rounds the thumbnail's frame, not the image.
    const radius = () => thumbOf(items(page).first()).evaluate((a) => Math.max(...[a, ...a.querySelectorAll('yt-thumbnail-view-model, .ytThumbnailViewModelImage, img')]
      .map((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius))));
    await expect.poll(gaps).toEqual([4, 4]);
    expect(await radius()).toBe(0);
    await setHome(ctx, true, { gap: 0, rowGap: 0, rounded: true });
    await expect.poll(gaps).toEqual([0, 0]);
    await expect.poll(radius).toBeGreaterThan(0);
    await setHome(ctx, true, { gap: 16 });
    await expect.poll(gaps).toEqual([16, 4]);
    await setHome(ctx, true, { gap: 2, rowGap: 12 });
    await expect.poll(gaps).toEqual([2, 12]);
  });

  test('F-26-AC8 by default the top bar stays, the chips and the guide (narrow strip too) go; each has its switch; Esc puts the pulled-out guide away', async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true);
    await openHome(page, open);
    const masthead = page.locator('#masthead-container');
    const chips = page.locator(`${HOME} ytd-feed-filter-chip-bar-renderer`);
    const guideOpen = () => page.locator('tp-yt-app-drawer#guide #contentContainer').evaluate((e) => {
      const r = e.getBoundingClientRect();
      return r.right > 0 && getComputedStyle(e.closest('tp-yt-app-drawer')!).display !== 'none';
    });
    await expect(masthead).toBeVisible();
    await expect(chips).toBeHidden();
    await expect(page.locator('ytd-mini-guide-renderer')).toBeHidden();
    expect(await guideOpen()).toBe(false);
    expect((await box(items(page).first())).x).toBeLessThanOrEqual(8);
    // The first row is not under the top bar.
    expect((await box(thumbOf(items(page).first()))).y).toBeGreaterThanOrEqual((await box(masthead)).height);

    await page.locator('ytd-masthead #guide-button button').first().click();
    await expect.poll(guideOpen).toBe(true);
    expect((await box(items(page).first())).x).toBeLessThanOrEqual(8); // over the page, not pushing it
    await page.keyboard.press('Escape');
    await expect.poll(guideOpen).toBe(false);

    await setHome(ctx, true, { hideMasthead: true, hideChips: false, hideGuide: false });
    await expect(masthead).toBeHidden();
    await expect(chips).toBeVisible();
    const wrapper = page.locator(`${HOME} #chips-wrapper`);
    expect((await box(wrapper)).y).toBeLessThanOrEqual(1);
    await expect.poll(async () => (await box(items(page).first())).x).toBeGreaterThan(8);
    // The chips do not cover the first row.
    const c = await box(wrapper);
    expect((await box(thumbOf(items(page).first()))).y).toBeGreaterThanOrEqual(c.y + c.height - 1);
  });

  test('F-26-AC9 F-26-AC14 nothing goes missing: sections keep their own rows, and scrolling loads more', async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true, { shorts: true }); // the sections there usually are Shorts
    await openHome(page, open);
    const sections = page.locator(`${HOME} ytd-rich-grid-renderer > #contents > ytd-rich-section-renderer`);
    await expect(sections.first()).toBeAttached({ timeout: 20_000 });
    await sections.first().scrollIntoViewIfNeeded();
    await expect(sections.first()).toBeVisible();
    const grid = await box(page.locator(`${HOME} ytd-rich-grid-renderer > #contents`));
    const sec = await box(sections.first());
    expect(sec.width).toBeGreaterThan(grid.width * 0.95); // a row of its own
    // The rows above it are full (D-048).
    const perRow = await firstRow(page);
    await expect.poll(() => sections.first().evaluate((s) => [...s.parentElement!.children].filter((c) => c.localName === 'ytd-rich-item-renderer'
      && c.getBoundingClientRect().width > 0 && c.getBoundingClientRect().top < s.getBoundingClientRect().top).length).then((n) => n % perRow)).toBe(0);
    const before = await items(page).count();
    await expect.poll(async () => {
      await page.mouse.wheel(0, 3000);
      return items(page).count();
    }, { timeout: 30_000 }).toBeGreaterThan(before);
  });

  test('F-26-AC10 hovering plays YouTube\'s preview with its own controls, muted by default and with sound when turned on; moving away stops it', { tag: '@smoke' }, async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true);
    await openHome(page, open);
    await away(page);
    await hoverPlay(page, videos(page).first());
    await expect(page.locator('#video-preview .ytmMuteButtonButton')).toBeVisible();
    for (let i = 0; i < 6; i++) {
      expect((await preview(page)).muted).toBe(true);
      await page.waitForTimeout(250); // sound would go on at the next tick (home-main.ts, TICK_MS = 250)
    }
    await away(page);
    await expect.poll(async () => (await preview(page)).state).not.toBe(1);

    await setHome(ctx, true, { sound: true });
    await hoverPlay(page, videos(page).nth(1));
    await expect.poll(async () => (await preview(page)).muted).toBe(false);
    await away(page);
    await expect.poll(async () => (await preview(page)).state).not.toBe(1);
  });

  test('F-26-AC10 a preview YouTube left playing out of sight makes no sound: on the home page, nor on the video page after a click', async ({ page, open, ctx, account }) => {
    void account;
    // YouTube's own late start (D-054), done by hand: it needs a slow network and the right millisecond.
    const leftover = (sound: boolean) => page.evaluate((sound) => {
      const p = document.querySelector('#video-preview #inline-preview-player') as HTMLElement & { mute(): void; unMute(): void; playVideo(): void };
      if (sound) p.unMute();
      else p.mute();
      p.playVideo();
    }, sound);
    const heard = async () => { const p = await preview(page); return p.state === 1 && !p.muted; };

    await setHome(ctx, true, { sound: true });
    await openHome(page, open);
    await hoverPlay(page, videos(page).first());
    await expect.poll(heard).toBe(true);
    await away(page);
    await expect.poll(async () => (await preview(page)).state).toBe(2);

    await leftover(false);
    await expect.poll(async () => (await preview(page)).state).toBe(1);
    expect((await preview(page)).active).toBe(false);
    for (let i = 0; i < 8; i++) {
      expect(await heard(), 'sound from a preview that is not on screen').toBe(false);
      await page.waitForTimeout(250);
    }

    await hoverPlay(page, videos(page).nth(1));
    await expect.poll(heard).toBe(true);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page).toHaveURL(/\/watch/);
    await expect.poll(async () => (await preview(page)).state).toBe(2);
    await leftover(true);
    await expect.poll(async () => (await preview(page)).state).toBe(1);
    await expect.poll(heard, { timeout: 5000 }).toBe(false);
  });

  test('F-26-AC10 the miniplayer closed with ✕: the preview under the mouse plays muted, and gets its sound once the mouse moves', async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true, { sound: true });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(`/watch?v=${VIDEOS.a}&list=RD${VIDEOS.a}`);
    await expect.poll(async () => (await player(page)).videoId, { timeout: 30_000 }).toBe(VIDEOS.a);
    await toMini(page);
    await expect(items(page).nth(3)).toBeVisible({ timeout: 30_000 });
    await page.locator('ytd-miniplayer #movie_player').hover();
    const x = await box(page.locator('ytd-miniplayer .ytp-miniplayer-close-button:visible').first());
    const at = { x: x.x + x.width / 2, y: x.y + x.height / 2 };
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => (await player(page)).mini).toBe(false);
    await expect.poll(async () => { const p = await preview(page); return p.active && p.state === 1; }, { message: 'a card under the ✕ starts its preview', timeout: 20_000 }).toBe(true);
    for (let i = 0; i < 8; i++) {
      expect((await preview(page)).muted, 'muted until the mouse moves').toBe(true);
      await page.waitForTimeout(250);
    }
    await page.mouse.move(at.x - 10, at.y - 10, { steps: 3 });
    await expect.poll(async () => { const p = await preview(page); return p.state === 1 && p.muted === false; }).toBe(true);
  });

  test('F-26-AC12 back to a video it picks up where it was; after a reload it starts over', async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true);
    await openHome(page, open);
    await away(page);
    const a = videos(page).nth(0);
    await hoverPlay(page, a);
    // Well into the video, then a second of playing for the place to be noted (home-main.ts, TICK_MS = 250).
    await page.evaluate(() => (document.querySelector('#video-preview #inline-preview-player') as HTMLElement & { seekTo(s: number, a: boolean): void }).seekTo(8, true));
    await expect.poll(async () => (await preview(page)).time, { timeout: 20_000 }).toBeGreaterThan(9);
    await hoverPlay(page, videos(page).nth(1));
    await page.waitForTimeout(1000);
    await away(page);
    await hoverPlay(page, a);
    await expect.poll(async () => (await preview(page)).time, { timeout: 5000 }).toBeGreaterThan(7);

    await page.reload();
    await expect(items(page).nth(3)).toBeVisible({ timeout: 30_000 });
    await away(page);
    await hoverPlay(page, a);
    expect((await preview(page)).time).toBeLessThan(5);
  });

  test('F-26-AC13 muted in the preview: later previews in this tab stay muted', async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true, { sound: true });
    await openHome(page, open);
    await away(page);
    await hoverPlay(page, videos(page).nth(0));
    await expect.poll(async () => (await preview(page)).muted).toBe(false);
    await page.locator('#video-preview .ytmMuteButtonButton').click();
    await expect.poll(async () => (await preview(page)).muted).toBe(true);
    await away(page);
    await hoverPlay(page, videos(page).nth(1));
    for (let i = 0; i < 6; i++) {
      expect((await preview(page)).muted).toBe(true);
      await page.waitForTimeout(250); // sound would go on at the next tick (home-main.ts, TICK_MS = 250)
    }
  });

  test('F-26-AC14 Shorts hidden by default; shown at twice the videos per row, trimmed like the videos', async ({ page, open, ctx, account }) => {
    void account;
    await setHome(ctx, true);
    await openHome(page, open);
    const shelf = page.locator(`${HOME} ytd-rich-shelf-renderer[is-shorts]`);
    await page.mouse.wheel(0, 2000);
    // In the page, but not shown.
    await expect(shelf.first()).toBeAttached({ timeout: 20_000 });
    expect(await shelf.evaluateAll((els) => els.map((e) => getComputedStyle(e).display).filter((d) => d !== 'none'))).toEqual([]);
    expect(await shelf.filter({ visible: true }).count()).toBe(0);

    await setHome(ctx, true, { shorts: true });
    await expect(shelf.first()).toBeAttached({ timeout: 20_000 });
    await shelf.first().scrollIntoViewIfNeeded();
    await expect(shelf.first()).toBeVisible();
    const short = shelf.first().locator('ytd-rich-item-renderer').first();
    const title = short.locator('.shortsLockupViewModelHostOutsideMetadataTitle');
    const views = short.locator('.shortsLockupViewModelHostOutsideMetadataSubhead');
    await expect.poll(async () => {
      const v = (await box(items(page).first())).width;
      const sh = (await box(short)).width;
      const drawn = await shelf.first().locator('ytd-rich-item-renderer:visible').count();
      const data = await shelf.first().evaluate((e) => (e as unknown as { data: { contents: unknown[] } }).data.contents.length);
      const perRow = await firstRow(page);
      // Twice per row, or everything the shelf has: then each is a little wider.
      return drawn === Math.min(2 * perRow, data) && Math.abs(sh - ((v + 4) * perRow / drawn - 4)) <= 3; // 4 px gap
    }).toBe(true);
    // The row is full: the last card ends where the shelf's row does.
    await expect.poll(async () => {
      const row = await box(shelf.first().locator('#contents').first());
      const last = await box(shelf.first().locator('ytd-rich-item-renderer:visible').last());
      return Math.abs(row.x + row.width - (last.x + last.width)) <= 12;
    }).toBe(true);
    await expect(title).toBeHidden();
    await expect(views).toBeHidden();
    const radius = await short.locator('yt-thumbnail-view-model').evaluate((e) => parseFloat(getComputedStyle(e.closest('.shortsLockupViewModelHostThumbnailParentContainer') ?? e).borderTopLeftRadius));
    expect(radius).toBe(0);

    await setHome(ctx, true, { shorts: true, title: true, stats: true });
    await expect(title).toBeVisible();
    await expect(views).toBeVisible();
  });
});
