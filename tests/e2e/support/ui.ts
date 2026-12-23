// Driving YouTube's own UI. The fixture puts YouTube in English (F-04: our
// texts follow it), but these still find things by structure, not by text,
// and the few texts they match accept Chinese too.

import { expect, type Locator, type Page } from '@playwright/test';
import { panelRowsShown, player } from './yt';

/** "Add to queue" as YouTube words it (zh / en). */
export const NATIVE_QUEUE_ITEM = /^(添加到待播列表|加入队列|Add to queue)$/;
/** Our label, "Add to <list name>". */
export const OUR_ITEM = /^Add to YouTube\+ e2e/;

export const related = (page: Page) => page.locator('ytd-watch-flexy #secondary yt-lockup-view-model');
export const homeItems = (page: Page) => page.locator('ytd-rich-item-renderer yt-lockup-view-model');

/**
 * Open a watch page with the recommendations beside the video. On some loads YouTube shows visitors who
 * are not signed in a new page with them under it (seen 2026-12-22): then it is loaded again.
 */
export async function openWithSidebar(page: Page, open: (p: string) => Promise<Page>, path: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await open(path);
    await expect(page.locator('ytd-watch-flexy yt-lockup-view-model').first()).toBeAttached({ timeout: 30_000 });
    if (await related(page).count()) return;
  }
  throw new Error('YouTube kept showing the new watch page, with no recommendations beside the video');
}

export async function videoIdOf(lockup: Locator): Promise<string> {
  const href = await lockup.locator('a[href*="/watch?v="], a[href*="/shorts/"]').first().getAttribute('href');
  const url = href ? new URL(href, 'https://www.youtube.com') : undefined;
  const id = url?.searchParams.get('v') ?? url?.pathname.match(/^\/shorts\/([\w-]+)/)?.[1];
  if (!id) throw new Error('no video link in this item');
  return id;
}

/** New-style (yt-list-item-view-model) and old-style (ytd-menu-service-item-renderer) menu items. */
const MENU_ITEMS = 'ytd-popup-container yt-list-item-view-model, ytd-popup-container ytd-menu-service-item-renderer, ytd-popup-container [data-ytpp-digest-row]';
const visibleItems = (page: Page) => page.locator(MENU_ITEMS).filter({ visible: true });

/** Open the ⋯ menu of a thumbnail item; returns the visible menu item texts. */
export async function openMenu(page: Page, lockup: Locator): Promise<string[]> {
  // The watch page's column scrolls by itself until the mouse is over it (F-24), and Playwright waits for an item to stand still.
  const column = await page.locator('ytd-watch-flexy:not([hidden]) #secondary-inner').boundingBox({ timeout: 1000 }).catch(() => null);
  if (column) await page.mouse.move(column.x + column.width - 4, Math.max(column.y, 60) + 10);
  const old = lockup.locator('ytd-menu-renderer button');
  const fallback = lockup.locator('button[aria-label]:not([aria-label^="TL;DR"])').last();
  const title = lockup.locator('#video-title');
  let more = fallback;
  // Straight to the ⋯: YouTube's hover preview covers the thumbnail. Drawn anew while the page settles, the item can be gone for a moment.
  await expect(async () => {
    await lockup.scrollIntoViewIfNeeded({ timeout: 3000 });
    // An old-style item draws its ⋮ late: point at its title and only then choose the button.
    if (await title.count()) await title.first().hover({ timeout: 3000 });
    more = (await old.count()) ? old.first() : fallback;
    await more.hover({ timeout: 3000 });
  }).toPass({ timeout: 30_000 });
  await more.click();
  await expect(visibleItems(page).first()).toBeVisible();
  // The relabel runs a frame or two after the menu opens.
  await page.waitForTimeout(500);
  return (await visibleItems(page).allInnerTexts()).map((t) => t.trim()).filter(Boolean);
}

/** Close it by clicking a blank spot of the top bar (Escape would also close the miniplayer). */
export async function closeMenu(page: Page): Promise<void> {
  const start = await page.locator('ytd-masthead #start').boundingBox();
  if (!start) throw new Error('no masthead');
  await page.mouse.click(start.x + start.width + 12, start.y + start.height / 2);
  await expect(visibleItems(page)).toHaveCount(0).catch(() => {});
}

/**
 * Click the item's Add to queue (ours or YouTube's, whichever the menu shows)
 * and return the clicked label and the video ID.
 */
export async function addFromMenu(page: Page, lockup: Locator): Promise<{ label: string; videoId: string }> {
  const videoId = await videoIdOf(lockup);
  const texts = await openMenu(page, lockup);
  const label = texts.find((t) => OUR_ITEM.test(t) || NATIVE_QUEUE_ITEM.test(t));
  if (!label) throw new Error(`no Add to queue item in the menu: ${JSON.stringify(texts)}`);
  await visibleItems(page).filter({ hasText: label }).first().click();
  return { label, videoId };
}

/** The first related / home item that is not one of `skip`, held by its video: the page can still reorder them. */
export async function pickItem(items: Locator, skip: string[] = []): Promise<Locator> {
  await expect(items.first()).toBeVisible();
  const n = await items.count();
  for (let i = 0; i < n; i++) {
    const it = items.nth(i);
    const id = await videoIdOf(it).catch(() => undefined);
    // Skip Shorts, mixes and the videos the test already uses.
    if (id && !skip.includes(id) && !(await it.locator('a[href*="list="], a[href*="/shorts/"]').count())) return items.filter({ has: items.page().locator(`a[href*="${id}"]`) }).first();
  }
  throw new Error('no usable item on the page');
}

/**
 * Full screen by the player's own button. Pointed at first: with the control bar hidden, Playwright
 * scrolls the page to reach the button, and the player goes to the small window, which has none (F-08).
 */
export async function enterFullscreen(page: Page): Promise<void> {
  const full = () => page.evaluate(() => !!document.fullscreenElement);
  await expect(async () => {
    if (await full()) return;
    await page.locator('#movie_player').hover({ timeout: 3000 });
    await page.locator('#movie_player .ytp-fullscreen-button').click({ timeout: 3000 });
    await expect.poll(full, { timeout: 3000 }).toBe(true);
  }).toPass({ timeout: 30_000 });
}

// ---------- miniplayer ----------

export async function toMini(page: Page): Promise<void> {
  // The player's own miniplayer button; the "i" shortcut depends on where focus is.
  await expect(async () => {
    if ((await player(page)).mini) return;
    await page.locator('#movie_player').hover();
    const btn = page.locator('#movie_player .ytp-miniplayer-button:visible');
    if (await btn.count()) await btn.first().click();
    else await page.keyboard.press('i');
    await expect.poll(async () => (await player(page)).mini, { timeout: 3000, intervals: [100, 250] }).toBe(true);
  }).toPass({ timeout: 20_000 });
  await page.mouse.move(5, 300);
}

export async function toWatch(page: Page): Promise<void> {
  await page.locator('ytd-miniplayer #movie_player').hover();
  await page.locator('ytd-miniplayer .ytp-miniplayer-expand-watch-page-button:visible').first().click();
  await expect.poll(async () => (await player(page)).mini).toBe(false);
  await expect(page).toHaveURL(/\/watch\?/);
}

/** The miniplayer's info bar: title, and "<list> • i / n" when in a list or the queue. */
export async function miniInfo(page: Page): Promise<string> {
  return (await page.locator('ytd-miniplayer-info-bar').innerText()).replace(/\s+/g, ' ').trim();
}

/** The rows of the list panel under the miniplayer, expanding it if needed. */
export async function miniRows(page: Page): Promise<string[]> {
  let rows = await panelRowsShown(page, 'mini');
  if (!rows.length) {
    await page.locator('ytd-miniplayer-info-bar button').last().click();
    // Open once two looks in a row show the same rows.
    await expect.poll(async () => {
      const before = rows.join();
      rows = await panelRowsShown(page, 'mini');
      return rows.length > 0 && rows.join() === before;
    }, { intervals: [250], message: 'the rows under the miniplayer' }).toBe(true);
  }
  return rows;
}

/** Native queue in the miniplayer, playing `first`, with two more items from the home page. */
export async function startNativeQueue(page: Page, first: string): Promise<string[]> {
  await page.goto(`https://www.youtube.com/watch?v=${first}`);
  await expect.poll(async () => (await player(page)).videoId, { timeout: 30_000 }).toBe(first);
  await toMini(page);
  const added: string[] = [];
  for (let i = 0; i < 2; i++) {
    const it = await pickItem(homeItems(page), [first, ...added]);
    const r = await addFromMenu(page, it);
    expect(r.label).toMatch(NATIVE_QUEUE_ITEM);
    added.push(r.videoId);
    // In YouTube's queue once the info bar counts it ("1 / 2", then "1 / 3").
    await expect.poll(() => miniInfo(page)).toMatch(new RegExp(`1 / ${added.length + 1}\\b`));
  }
  return [first, ...added];
}

// ---------- our closed shadow roots (notifications, back to top) ----------

/**
 * Box and class of the element matching `selector` inside the closed shadow
 * root of `host`, which locators cannot enter; found through the DevTools
 * protocol, which pierces it. Undefined if there is no such element.
 */
export async function inClosedShadow(page: Page, host: string, selector: string): Promise<{ x: number; y: number; w: number; h: number; className: string } | undefined> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: { nodeId: number } };
    const { nodeId: hostId } = (await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: host })) as { nodeId: number };
    if (!hostId) return undefined;
    const { node } = (await cdp.send('DOM.describeNode', { nodeId: hostId, depth: 1, pierce: true })) as { node: { shadowRoots?: { backendNodeId: number }[] } };
    const shadow = node.shadowRoots?.[0];
    if (!shadow) return undefined;
    const { nodeIds } = (await cdp.send('DOM.pushNodesByBackendIdsToFrontend', { backendNodeIds: [shadow.backendNodeId] })) as { nodeIds: number[] };
    const { nodeId } = (await cdp.send('DOM.querySelector', { nodeId: nodeIds[0]!, selector })) as { nodeId: number };
    if (!nodeId) return undefined;
    const { model } = (await cdp.send('DOM.getBoxModel', { nodeId })) as { model: { content: number[] } };
    const [x1, y1, , , x3, y3] = model.content as [number, number, number, number, number, number];
    const { attributes } = (await cdp.send('DOM.getAttributes', { nodeId })) as { attributes: string[] };
    const ci = attributes.indexOf('class');
    return { x: x1, y: y1, w: x3 - x1, h: y3 - y1, className: ci >= 0 ? attributes[ci + 1]! : '' };
  } finally {
    await cdp.detach();
  }
}

/** Click the toast's action ("Undo", "View"…). */
export async function clickToastAction(page: Page): Promise<void> {
  const b = await inClosedShadow(page, 'ytpp-notify', '.newest .link');
  if (!b) throw new Error('the toast has no action');
  await page.mouse.click(b.x + b.w / 2, b.y + b.h / 2);
}

// ---------- fonts and tooltips (F-01-AC7, AC9) ----------

/** The text of our page tooltip, '' when none shows. */
export const pageTip = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector('ytpp-tooltip')?.shadowRoot?.querySelector('div')?.textContent ?? '');

export const textStyle = (el: Locator): Promise<{ family: string; size: string; line: string; weight: string }> =>
  el.evaluate((e) => {
    const c = getComputedStyle(e);
    return { family: c.fontFamily, size: c.fontSize, line: c.lineHeight, weight: c.fontWeight };
  });

/** The font files that really drew this element's own text (not its children's). */
export async function renderedFonts(page: Page, selector: string): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1 })) as { root: { nodeId: number } };
    const { nodeId } = (await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector })) as { nodeId: number };
    if (!nodeId) return [];
    const { fonts } = (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })) as { fonts: { familyName: string; isCustomFont: boolean }[] };
    return fonts.map((f) => `${f.familyName}${f.isCustomFont ? ' (web)' : ''}`);
  } finally {
    await cdp.detach();
  }
}

