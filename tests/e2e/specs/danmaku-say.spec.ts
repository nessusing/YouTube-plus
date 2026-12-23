// The danmaku input (F-21) on real YouTube. Nothing is posted: the
// create-comment request is answered here (the repo is public and the test
// account leaves traces). Real posting is a manual test on the test account's
// own channel.
import type { BrowserContext, Page, Route } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { VIDEOS } from '../support/env';
import { enterFullscreen, renderedFonts, textStyle, toMini, toWatch } from '../support/ui';
import { lastToast, player, storageGet, storageRemove, storageSet, waitForVideo } from '../support/yt';

const BTN = '#movie_player .ytpp-dm-btn';
const SAY = '#movie_player .ytpp-dm-say';
const INPUT = `${SAY} input`;
const STAMP = `${SAY} .stamp`;
const UNSTAMP = `${SAY} .unstamp`;
const LEFT = `${SAY} .left`;
const SEND = `${SAY} .send`;
const CREATE = '**/youtubei/v1/comment/create_comment**';
const NEXT = '**/youtubei/v1/next**';
const CACHE = (id: string) => `danmaku/cache/${id}`;
const SENT = 'danmaku/sent';
const VID = VIDEOS.a;

async function setDanmaku(ctx: BrowserContext, feature: boolean, active = true): Promise<void> {
  const s = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as { features?: Record<string, boolean>; danmaku?: Record<string, unknown> };
  await storageSet(ctx, 'sync', { settings: { ...s, features: { ...s.features, danmaku: feature }, danmaku: { ...s.danmaku, active, placement: 'local', style: 'card' } } });
}

/** A complete cache entry with no comments: the session fetches nothing. */
async function seedEmpty(ctx: BrowserContext): Promise<void> {
  const now = Date.now();
  await storageSet(ctx, 'local', { [CACHE(VID)]: { t: now, used: now, total: 0, heatmap: [], comments: [], complete: true, placements: {} } });
}

async function watch(page: Page, open: (p: string) => Promise<Page>): Promise<void> {
  await open(`/watch?v=${VID}`);
  await waitForVideo(page, VID);
  await expect(page.locator(BTN)).toHaveCount(1, { timeout: 20_000 });
  // YouTube puts the focus on the player about a second after the page has loaded (measured 2026-12-22): typing before that would go astray.
  await page.waitForFunction(() => document.activeElement?.id === 'movie_player', undefined, { timeout: 4000 }).catch(() => {});
}

async function pauseAt(page: Page, t: number): Promise<void> {
  await page.evaluate((t) => {
    const p = document.querySelector('#movie_player') as HTMLElement & { seekTo(s: number, a: boolean): void; pauseVideo(): void };
    p.pauseVideo();
    p.seekTo(t, true);
  }, t);
  await expect.poll(async () => Math.abs((await player(page)).time - t) < 0.3).toBe(true);
}

const seek = (page: Page, t: number) => page.evaluate((t) => (document.querySelector('#movie_player') as HTMLElement & { seekTo(s: number, a: boolean): void }).seekTo(t, true), t);

async function showBar(page: Page): Promise<void> {
  await page.locator('#movie_player').hover();
  await page.mouse.move(400, 300);
  await page.mouse.move(420, 320);
  await expect.poll(() => page.evaluate(() => !document.querySelector('#movie_player')!.classList.contains('ytp-autohide'))).toBe(true);
}

/**
 * Answer create_comment here; returns what was sent. Called after watch() and before anything is typed:
 * routing turns the HTTP cache off, and the watch page then takes about a second longer to load.
 */
async function fakeCreate(page: Page, ok = true): Promise<string[]> {
  const sent: string[] = [];
  await page.route(CREATE, async (route) => {
    sent.push(String((route.request().postDataJSON() as { commentText?: string }).commentText));
    await route.fulfill({ json: ok
      ? { actionResult: { status: 'STATUS_SUCCEEDED' }, frameworkUpdates: { entityBatchUpdate: { mutations: [{ payload: { commentEntityPayload: { properties: { commentId: `UgxFAKE${sent.length}` }, author: { displayName: '@e2e-me' } } } }] } } }
      : { actionResult: { status: 'STATUS_FAILED', feedback: [{ message: { simpleText: 'Comment failed to post.' } }] } } });
  });
  return sent;
}

/** Let the real `next` through, changed by `edit` (the comments header or the comments section). */
async function editNext(page: Page, edit: (j: Record<string, unknown>) => void): Promise<void> {
  await page.route(NEXT, async (route: Route) => {
    const res = await route.fetch();
    const j = (await res.json()) as Record<string, unknown>;
    edit(j);
    await route.fulfill({ response: res, json: j });
  });
}

test.describe('danmaku input', () => {
  test.beforeEach(async ({ ctx }) => {
    await seedEmpty(ctx);
    await setDanmaku(ctx, true);
  });
  test.afterEach(async ({ ctx, page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await setDanmaku(ctx, false);
    await storageRemove(ctx, 'local', CACHE(VID));
    await storageRemove(ctx, 'local', SENT);
  });

  test('F-21-AC5 right after the danmaku button, only while danmaku is on; also in theater and fullscreen', { tag: '@smoke' }, async ({ page, open, ctx }) => {
    await watch(page, open);
    await expect(page.locator(SAY)).toBeVisible();
    expect(await page.evaluate(() => document.querySelector('#movie_player .ytpp-dm-btn')!.nextElementSibling?.className)).toBe('ytpp-dm-say');

    await setDanmaku(ctx, true, false);
    await expect(page.locator(SAY)).toHaveCount(0);
    await setDanmaku(ctx, true, true);
    await expect(page.locator(SAY)).toBeVisible();

    await showBar(page);
    await page.locator('#movie_player .ytp-size-button').click();
    await expect.poll(() => page.locator('ytd-watch-flexy').evaluate((f) => f.hasAttribute('theater'))).toBe(true);
    await expect(page.locator(SAY)).toBeVisible();
    await page.locator('#movie_player .ytp-size-button').click();

    await showBar(page);
    await enterFullscreen(page);
    await showBar(page);
    await expect(page.locator(SAY)).toBeVisible();
    await page.evaluate(() => document.exitFullscreen());
  });

  test('F-21-AC5 not in the small window (F-08), nor when the player is too narrow', async ({ page, open }) => {
    await watch(page, open);
    await expect(page.locator(SAY)).toBeVisible();
    await expect.poll(async () => {
      await page.evaluate(() => window.scrollTo({ top: 1500, behavior: 'instant' }));
      return page.evaluate(() => document.documentElement.hasAttribute('data-ytpp-float'));
    }).toBe(true);
    await expect(page.locator(SAY)).toBeHidden();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => document.documentElement.hasAttribute('data-ytpp-float'))).toBe(false);
    await expect(page.locator(SAY)).toBeVisible();

    const before = page.viewportSize();
    await page.setViewportSize({ width: 520, height: 800 });
    await expect(page.locator(SAY)).toBeHidden();
    await page.setViewportSize(before ?? { width: 1400, height: 1000 });
    await expect(page.locator(SAY)).toBeVisible();
  });

  test('F-12-AC2 F-21-AC5 no danmaku button or input in the miniplayer’s or the pop-out window’s control bar', async ({ ctx, page, open }) => {
    await watch(page, open);
    await expect(page.locator(SAY)).toBeVisible();

    await toMini(page);
    const mini = page.locator('ytd-miniplayer #movie_player');
    await mini.hover();
    // The official bar is there (F-07-AC1), without ours.
    await expect(mini.locator('.ytp-chrome-bottom')).toBeVisible();
    await expect(page.locator(BTN)).toBeHidden();
    await expect(page.locator(SAY)).toBeHidden();

    const [pip] = await Promise.all([ctx.waitForEvent('page'), page.keyboard.press('Shift+I')]);
    await pip.mouse.move(200, 150);
    await expect(pip.locator('.ytp-chrome-bottom')).toBeVisible();
    await expect(pip.locator(BTN)).toHaveCount(1);
    await expect(pip.locator(BTN)).toBeHidden();
    await expect(pip.locator(SAY)).toBeHidden();

    // Back on the watch page, both are there again.
    await pip.locator('.ytpp-pip-close').click();
    await toWatch(page);
    await showBar(page);
    await expect(page.locator(BTN)).toBeVisible();
    await expect(page.locator(SAY)).toBeVisible();
  });

  test('F-01-AC7 F-01-AC8 the input uses the player\'s font, at the control bar\'s size', async ({ page, open }) => {
    await watch(page, open);
    await showBar(page);
    await page.locator(INPUT).click();
    await page.keyboard.type('hello');
    const official = await textStyle(page.locator('#movie_player .ytp-time-current'));
    for (const sel of [INPUT, STAMP]) {
      expect(await textStyle(page.locator(sel))).toMatchObject({ family: official.family, size: official.size, weight: official.weight });
    }
    expect(await renderedFonts(page, LEFT)).toEqual([expect.stringMatching(/^Roboto.*\(web\)$/)]);
  });

  test('F-01-AC9 its parts have the player\'s tooltips, no native ones', async ({ page, open }) => {
    await watch(page, open);
    await showBar(page);
    await page.locator(INPUT).click();
    await page.keyboard.type('hello');
    const tip = page.locator('#movie_player .ytpp-dm-say-tip');
    expect(await page.locator(`${SAY}[title], ${SAY} [title]`).count()).toBe(0);
    for (const [sel, text] of [[STAMP, /\S/], [UNSTAMP, /\S/], [LEFT, /45/], [SEND, /\S/]] as const) {
      await page.locator(sel).hover();
      await expect(tip).toBeVisible();
      await expect(tip).toHaveText(text);
      const [t, a] = [(await tip.boundingBox())!, (await page.locator(sel).boundingBox())!];
      expect(t.y + t.height).toBeLessThan(a.y);
    }
    await page.locator(INPUT).hover();
    await expect(tip).toBeHidden();
  });

  test('F-21-AC6 keys stay in the input, the bar stays while it has focus, Enter sends', async ({ page, open }) => {
    await watch(page, open);
    const sent = await fakeCreate(page);
    await pauseAt(page, 10);
    await showBar(page);
    await page.locator(INPUT).click();
    const muted = await page.evaluate(() => document.querySelector('video')!.muted);
    await page.keyboard.type('kfm 5j0');
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => ({ paused: document.querySelector('video')!.paused, fs: !!document.fullscreenElement, muted: document.querySelector('video')!.muted, t: document.querySelector('video')!.currentTime }));
    expect(st).toMatchObject({ paused: true, fs: false, muted });
    expect(Math.abs(st.t - 10)).toBeLessThan(0.5);
    await expect(page.locator(INPUT)).toHaveValue('kfm 5j0');

    // Playing, with the mouse away, the player would hide the bar after ~3 s; paused, it never does.
    await page.evaluate(() => document.querySelector('video')!.play());
    await page.mouse.move(5, 5);
    await page.waitForTimeout(5000);
    expect(await page.evaluate(() => document.querySelector('#movie_player')!.classList.contains('ytp-autohide'))).toBe(false);

    await page.keyboard.press('Enter');
    await expect.poll(() => sent).toEqual(['0:10 kfm 5j0']);
    await expect(page.locator(INPUT)).toHaveValue('');
    // Let go, it hides as usual.
    await page.locator(INPUT).blur();
    await expect.poll(() => page.evaluate(() => document.querySelector('#movie_player')!.classList.contains('ytp-autohide')), { timeout: 10_000 }).toBe(true);
  });

  test('F-21-AC2 the moment is taken at the first key, shown, refreshed on click, forgotten when emptied', async ({ page, open }) => {
    await watch(page, open);
    const sent = await fakeCreate(page);
    await pauseAt(page, 10);
    await showBar(page);
    await expect(page.locator(STAMP)).toHaveText('');
    await page.locator(INPUT).click();
    await page.keyboard.type('这里');
    await expect(page.locator(STAMP)).toHaveText('0:10');
    await seek(page, 25);
    await page.keyboard.type('太绝了');
    await expect(page.locator(STAMP)).toHaveText('0:10');
    await page.locator(STAMP).click();
    await expect(page.locator(STAMP)).toHaveText('0:25');
    await page.locator(INPUT).fill('');
    await page.locator(INPUT).dispatchEvent('input');
    await expect(page.locator(STAMP)).toHaveText('');
    await seek(page, 40);
    await page.locator(INPUT).pressSequentially('好');
    await expect(page.locator(STAMP)).toHaveText('0:40');
    await page.locator(SEND).click();
    await expect.poll(() => sent).toEqual(['0:40 好']);
  });

  test('F-21-AC7 at most 50 characters, an emoji counts as one, the count shown beside', async ({ page, open }) => {
    await watch(page, open);
    await showBar(page);
    await expect(page.locator(LEFT)).toHaveText('50');
    await page.locator(INPUT).click();
    await page.keyboard.insertText('好👍🏽');
    await expect(page.locator(LEFT)).toHaveText('48');
    await page.keyboard.insertText('字'.repeat(60));
    await expect(page.locator(LEFT)).toHaveText('0');
    expect(await page.locator(INPUT).inputValue()).toBe('好👍🏽' + '字'.repeat(48));
  });

  test('F-21-AC8 dimmed with the reason when signed out (no create button) or comments are off', async ({ page, open }) => {
    await editNext(page, (j) => {
      const s = JSON.stringify(j);
      if (!s.includes('commentSimpleboxRenderer')) return;
      const strip = (o: unknown): void => {
        if (!o || typeof o !== 'object') return;
        const r = o as Record<string, unknown>;
        if (r.commentSimpleboxRenderer) delete (r.commentSimpleboxRenderer as Record<string, unknown>).submitButton;
        Object.values(r).forEach(strip);
      };
      strip(j);
    });
    await watch(page, open);
    await expect(page.locator(INPUT)).toBeDisabled();
    await expect(page.locator(INPUT)).toHaveAttribute('placeholder', 'Sign in to send danmaku');
    await expect(page.locator(SAY)).toHaveAttribute('data-blocked', '');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await editNext(page, (j) => {
      const list = (j as { contents?: { twoColumnWatchNextResults?: { results?: { results?: { contents?: { itemSectionRenderer?: { sectionIdentifier?: string } }[] } } } } }).contents?.twoColumnWatchNextResults?.results?.results;
      if (list?.contents) list.contents = list.contents.filter((c) => c.itemSectionRenderer?.sectionIdentifier !== 'comment-item-section');
    });
    await page.reload();
    await waitForVideo(page, VID);
    await expect(page.locator(INPUT)).toHaveAttribute('placeholder', 'Comments are turned off; no danmaku here');
    await expect(page.locator(INPUT)).toBeDisabled();
  });

  test('F-21-AC9 a failed post keeps the text and says so; nothing is retried', async ({ page, open }) => {
    await watch(page, open);
    const sent = await fakeCreate(page, false);
    await showBar(page);
    await page.locator(INPUT).click();
    await page.keyboard.type('hello');
    await page.keyboard.press('Enter');
    await expect.poll(() => lastToast(page)).toContain('Comment failed to post.');
    await expect(page.locator(INPUT)).toHaveValue('hello');
    await page.waitForTimeout(2000);
    expect(sent).toHaveLength(1);
  });

  test('F-21-AC3 shown at once, outlined as ours, and kept in the video’s cache', { tag: '@smoke' }, async ({ page, open, ctx }) => {
    await watch(page, open);
    await fakeCreate(page);
    await pauseAt(page, 10);
    await showBar(page);
    await page.locator(INPUT).click();
    await page.keyboard.type('e2e mine');
    await page.keyboard.press('Enter');
    await expect(page.locator(INPUT)).toHaveValue('');
    await expect.poll(() => page.evaluate(() => {
      const c = document.querySelector('#movie_player .ytpp-dm-layer')?.shadowRoot?.querySelector<HTMLElement>('.card.mine:not(.measure)');
      return c && !c.hidden ? c.textContent : undefined;
    })).toContain('e2e mine');
    const entry = (await storageGet(ctx, 'local', CACHE(VID))) as { mine?: { text: string; mine: boolean; id: string; author: string }[] };
    expect(entry.mine).toEqual([expect.objectContaining({ text: '0:10 e2e mine', mine: true, id: 'UgxFAKE1', author: '@e2e-me' })]);

    // Opened again: still there, from the cache.
    await page.reload();
    await waitForVideo(page, VID);
    await pauseAt(page, 10);
    await expect.poll(() => page.evaluate(() => document.querySelector('#movie_player .ytpp-dm-layer')?.shadowRoot?.querySelector('.card.mine:not(.measure)')?.textContent ?? '')).toContain('e2e mine');
  });

  test('F-21-AC10 × drops the moment: only the text is sent, and the next one has a moment again', async ({ page, open }) => {
    await watch(page, open);
    const sent = await fakeCreate(page);
    await pauseAt(page, 10);
    await showBar(page);
    await expect(page.locator(UNSTAMP)).toBeHidden();
    await page.locator(INPUT).click();
    await page.keyboard.type('whole ');
    await expect(page.locator(UNSTAMP)).toBeVisible();
    await page.locator(UNSTAMP).click();
    await expect(page.locator(STAMP)).toBeHidden();
    await expect(page.locator(UNSTAMP)).toBeHidden();
    await expect(page.locator(INPUT)).toBeFocused();
    await page.keyboard.type('video');
    await expect(page.locator(STAMP)).toBeHidden();
    await page.keyboard.press('Enter');
    await expect.poll(() => sent).toEqual(['whole video']);
    await expect(page.locator(INPUT)).toHaveValue('');
    await page.keyboard.type('timed');
    await expect(page.locator(STAMP)).toHaveText('0:10');
  });

  test('F-21-AC11 without a moment it still shows in the player once, and is not cached', async ({ page, open, ctx }) => {
    await watch(page, open);
    await fakeCreate(page);
    await pauseAt(page, 10);
    await showBar(page);
    await page.locator(INPUT).click();
    await page.keyboard.type('e2e untimed');
    await page.locator(UNSTAMP).click();
    // Sent later than it was typed: it shows at the moment it went out.
    await seek(page, 30);
    await expect.poll(async () => Math.abs((await player(page)).time - 30) < 0.3).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.locator(INPUT)).toHaveValue('');
    const card = () => page.evaluate(() => {
      const c = document.querySelector('#movie_player .ytpp-dm-layer')?.shadowRoot?.querySelector<HTMLElement>('.card.mine:not(.measure)');
      return c && !c.hidden ? c.textContent : undefined;
    });
    await expect.poll(card).toContain('e2e untimed');
    expect(await card()).not.toContain('0:30');
    const entry = (await storageGet(ctx, 'local', CACHE(VID))) as { mine?: unknown[]; comments: unknown[] };
    expect(entry.mine ?? []).toEqual([]);
    expect(entry.comments).toEqual([]);
  });

  test('F-21-AC4 over the limit the send button dims and counts down; the text stays', async ({ page, open, ctx }) => {
    const now = Date.now();
    await storageSet(ctx, 'local', { [SENT]: [now - 20_000, now - 5_000] });
    await watch(page, open);
    const sent = await fakeCreate(page);
    await showBar(page);
    await page.locator(INPUT).click();
    await page.keyboard.type('third one');
    await expect(page.locator(SEND)).toBeDisabled();
    await expect(page.locator(SEND)).toHaveAttribute('data-wait', '');
    const first = Number(await page.locator(`${SEND} .wait`).textContent());
    expect(first).toBeGreaterThan(30);
    expect(first).toBeLessThanOrEqual(40);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1500);
    expect(sent).toEqual([]);
    await expect(page.locator(INPUT)).toHaveValue('third one');
    await expect.poll(async () => Number(await page.locator(`${SEND} .wait`).textContent())).toBeLessThan(first);

    // The older send leaves the minute: it may go.
    await storageSet(ctx, 'local', { [SENT]: [now - 5_000] });
    await expect(page.locator(SEND)).toBeEnabled();
    await page.keyboard.press('Enter');
    await expect.poll(() => sent).toEqual([expect.stringMatching(/third one$/)]);
  });

  test('F-21-AC3 with the only row taken by another card, ours shows at once and the other gives way (D-048)', async ({ page, open, ctx }) => {
    // Someone's card from 0:05 fills the one row (the default) past 0:10: three lines stay 10 s.
    // A moment of its own (not grouped with ours at 0:10), so before D-048 ours waited past 0:15 and was dropped.
    const now = Date.now();
    const text = '0:05 someone else was here first and wrote quite a long comment about this part, long enough for three lines';
    const other = { id: 'Ugxe2eOther', text, author: '@someone', likes: 5, replies: 0, ageDays: 3,
      stamps: [{ sec: 5, start: 0, len: 4 }], images: [], hasLink: false };
    await storageSet(ctx, 'local', { [CACHE(VID)]: { t: now, used: now, total: 1, heatmap: [], comments: [other], complete: true, placements: {} } });
    await watch(page, open);
    await fakeCreate(page);
    await pauseAt(page, 10.5);
    const cards = () => page.evaluate(() => [...document.querySelector('#movie_player .ytpp-dm-layer')?.shadowRoot?.querySelectorAll<HTMLElement>('.card:not(.measure)') ?? []]
      .filter((c) => !c.hidden).map((c) => c.textContent ?? ''));
    await expect.poll(cards).toEqual([expect.stringContaining('someone else was here first')]);
    await showBar(page);
    await page.locator(INPUT).click();
    await page.keyboard.type('e2e mine too');
    await page.keyboard.press('Enter');
    await expect(page.locator(INPUT)).toHaveValue('');
    await expect.poll(cards).toEqual([expect.stringContaining('e2e mine too')]);
  });

  test('F-21-AC12 Enter on nothing in particular puts the focus in the input; on YouTube\'s buttons it stays theirs', async ({ page, open, ctx }) => {
    const state = () => page.evaluate(() => {
      const v = document.querySelector('video')!;
      return { paused: v.paused, t: Math.round(v.currentTime), fs: !!document.fullscreenElement, muted: v.muted, url: location.href,
        theater: document.querySelector('ytd-watch-flexy')!.hasAttribute('theater') };
    });
    const focusOn = (sel: string | null) => page.evaluate((sel) => {
      (document.activeElement as HTMLElement | null)?.blur();
      if (sel) document.querySelector<HTMLElement>(sel)!.focus();
    }, sel);

    // Official first (D-022): without the input, Enter on the page or the player does nothing.
    await setDanmaku(ctx, true, false);
    await watch(page, open);
    await pauseAt(page, 10);
    await expect(page.locator(SAY)).toHaveCount(0);
    const before = await state();
    for (const sel of [null, '#movie_player']) {
      await focusOn(sel);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(800);
      expect(await state(), `Enter on ${sel ?? 'the page'}`).toEqual(before);
    }

    // With the input: Enter puts the focus there, nothing else happens.
    await setDanmaku(ctx, true, true);
    await expect(page.locator(SAY)).toBeVisible();
    for (const sel of [null, '#movie_player']) {
      await focusOn(sel);
      await page.keyboard.press('Enter');
      await expect(page.locator(INPUT), `Enter on ${sel ?? 'the page'}`).toBeFocused();
      expect(await state()).toEqual(before);
    }
    // Typing goes on in the input; Enter there sends as before (F-21-AC6), not refocuses.
    await page.keyboard.type('x');
    await expect(page.locator(INPUT)).toHaveValue('x');

    // On YouTube's own button, Enter is the button's.
    await focusOn('#movie_player .ytp-play-button');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await state()).paused).toBe(false);
    await expect(page.locator(INPUT)).not.toBeFocused();
  });
});
