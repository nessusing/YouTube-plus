// Digest (F-27) on the real YouTube: the menu entry, the playlist and the
// report page. Making reports spends the test account's Notebook usage, so that
// part runs only with YTPP_E2E_NOTEBOOK=1 (audio too: YTPP_E2E_NOTEBOOK=audio).
import type { BrowserContext, Page } from '@playwright/test';
import { VIDEOS } from '../support/env';
import { expect, test } from '../support/fixtures';
import { closeMenu, homeItems, openMenu, pageTip, pickItem, related, videoIdOf } from '../support/ui';
import { lastToast, serviceWorker, storageGet, storageRemove, storageSet } from '../support/yt';

const ADD = 'Add to Digest';
const REAL = process.env.YTPP_E2E_NOTEBOOK;
const TALK = 'arj7oStGLkU'; // a 14-minute talk with captions

const item = (page: Page) => page.locator('ytd-popup-container yt-list-item-view-model, ytd-popup-container ytd-menu-service-item-renderer, ytd-popup-container [data-ytpp-digest-row]').filter({ visible: true, hasText: ADD });
const button = (page: Page) => page.locator('ytpp-digest-button');

async function useList(ctx: BrowserContext, key: string, id: string): Promise<void> {
  await storageRemove(ctx, 'local', 'digest/queue');
  await storageSet(ctx, 'sync', { [`digest/list/${key}`]: { id } });
}
async function openReports(ctx: BrowserContext): Promise<Page> {
  const page = await ctx.newPage();
  await page.goto(new URL('/reports.html', (await serviceWorker(ctx)).url()).href);
  return page;
}

const local = async (ctx: BrowserContext) => (await serviceWorker(ctx)).evaluate(() =>
  (globalThis as unknown as { chrome: { storage: { local: { get(k: null): Promise<Record<string, unknown>> } } } }).chrome.storage.local.get(null));

test.afterEach(async ({ ctx, account }) => {
  await storageRemove(ctx, 'sync', `digest/list/${account.me.key}`);
  await storageRemove(ctx, 'local', 'digest/queue');
});

test('F-27-AC2 F-27-AC3 F-27-AC4 a video\'s ⋮ menu adds it to the list, once; the top bar counts it; the page lists it with its title', { tag: '@smoke' }, async ({ page, open, ctx, account, lists }) => {
  const id = await lists.create([], 'digest');
  await useList(ctx, account.me.key, id);
  await open(`/watch?v=${VIDEOS.a}`);
  await expect(button(page)).toHaveAttribute('data-count', '0', { timeout: 15_000 });
  const videoId = await videoIdOf(await pickItem(related(page), [VIDEOS.a]));
  // By its video: the column re-renders while the page settles.
  const it = related(page).filter({ has: page.locator(`a[href*="${videoId}"]`) }).first();
  const texts = await openMenu(page, it);
  expect(texts.filter((x) => x === ADD)).toHaveLength(1);
  expect(texts.indexOf(ADD)).toBe(1);
  // Our own icon, drawn where YouTube's others are (D-058).
  const icons = item(page).locator('svg[data-ytpp-digest-icon]');
  await expect(icons).toHaveCount(1);
  expect((await icons.boundingBox())!.width).toBe(24);
  await item(page).click();
  await expect.poll(() => lastToast(page)).toBe('Added to Digest');
  await expect(button(page)).toHaveAttribute('data-count', '1');
  // Reads from another tab can lag a little.
  await expect.poll(() => lists.videos(id)).toEqual([videoId]);

  await openMenu(page, it);
  await item(page).click();
  await expect.poll(() => lastToast(page)).toBe('Already in Digest');
  await expect.poll(() => lists.videos(id)).toEqual([videoId]);

  // The top bar button opens the page.
  const [reports] = await Promise.all([ctx.waitForEvent('page'), button(page).click()]);
  await reports.waitForURL(/\/reports\.html/);
  await reports.locator('#tab-queue').click();
  await expect(reports.locator('#list .row')).toHaveCount(1);
  await expect(reports.locator('#list .row strong')).not.toHaveText(videoId);
  await expect(reports.locator('#list .thumb span')).toHaveText(/\d:\d\d/);
  await reports.locator('#pick-all').check();
  await reports.locator('#bulk-delete').click();
  await expect(reports.locator('#list .row')).toHaveCount(0);
  await expect.poll(() => lists.videos(id), { timeout: 30_000 }).toEqual([]);
  await reports.close();
});

test('F-01-AC9 F-27-AC4 the top bar button has its tooltip on the watch page too, where the recommendations scroll by themselves', async ({ page, open }) => {
  await open(`/watch?v=${VIDEOS.a}`);
  await expect(button(page)).toHaveCount(1);
  await expect.poll(() => page.locator('ytd-watch-flexy #secondary-inner > #related').evaluate((e) => e.scrollTop), { message: 'the column is moving' }).toBeGreaterThan(0);
  await button(page).hover();
  await page.waitForTimeout(800);
  expect(await pageTip(page)).toMatch(/^Digest/);
});

test('F-27-AC2 a ⋮ menu opened the moment the page shows has the entry too', async ({ page }) => {
  await page.goto(`https://www.youtube.com/watch?v=${VIDEOS.zoo}`, { waitUntil: 'domcontentloaded' });
  await expect(button(page)).toHaveCount(1);
  const more = related(page).first().getByRole('button', { name: 'More actions' });
  await more.waitFor();
  const first = page.locator('ytd-popup-container yt-list-item-view-model').filter({ visible: true }).first();
  // Too early even for YouTube, a click does nothing: click on until the first menu it opens.
  await expect(async () => {
    const at = (await more.boundingBox())!;
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expect(first).toBeVisible({ timeout: 700 });
  }).toPass({ timeout: 20_000, intervals: [0] });
  await expect(item(page)).toHaveCount(1);
});

test('F-27-AC1 F-27-AC2 on the home page too; switched off, entry and button are gone', async ({ page, open, ctx }) => {
  const settings = (await storageGet(ctx, 'sync', 'settings')) as { features: Record<string, boolean> };
  try {
    await open('/');
    const it = await pickItem(homeItems(page));
    expect(await openMenu(page, it)).toContain(ADD);
    await closeMenu(page);
    await expect(button(page)).toHaveCount(1);
    await storageSet(ctx, 'sync', { settings: { ...settings, features: { ...settings.features, digest: false } } });
    await expect(button(page)).toHaveCount(0);
    expect(await openMenu(page, it)).not.toContain(ADD);
  } finally {
    await storageSet(ctx, 'sync', { settings });
  }
});

test('F-27-AC11 F-27-AC20 the question box stays at the bottom wherever the report is scrolled; its Web switch is on and remembered', async ({ ctx }) => {
  const key = 'digest/report/e2e-long';
  const body = Array.from({ length: 60 }, (_, i) => `## Part ${i}\n- A fact.`).join('\n\n');
  await storageSet(ctx, 'local', { [key]: { id: 'e2e-long', videoId: TALK, title: 'Long', createdAt: Date.now(), stage: 'done', mode: 'chat', unread: false, chat: [], digest: { body, questions: [] } } });
  const page = await openReports(ctx);
  try {
    const input = page.locator('#ask-input');
    const pane = page.locator('#article');
    const gap = async () => {
      const a = (await pane.boundingBox())!;
      const b = (await input.boundingBox())!;
      return Math.round(a.y + a.height - b.y - b.height);
    };
    await expect(page.locator('h1')).toHaveText('Long');
    const top = await gap();
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThan(40);
    for (const part of [0.5, 1]) {
      await pane.evaluate((e, p) => { e.scrollTop = (e.scrollHeight - e.clientHeight) * p; }, part);
      expect(Math.abs((await gap()) - top)).toBeLessThanOrEqual(1);
    }
    await page.locator('#ask-tools').click();
    await expect(page.locator('#ask-web')).toBeChecked();
    await page.screenshot({ path: test.info().outputPath('web-switch.png') });
    await page.locator('#ask-web').uncheck();
    await page.reload();
    await expect(page.locator('#ask-web')).not.toBeChecked();
  } finally {
    await page.evaluate(() => localStorage.removeItem('digest-web'));
    await storageRemove(ctx, 'local', key);
    await page.close();
  }
});

test('F-27-AC6 F-27-AC7 F-27-AC13 F-27-AC14 F-27-AC18 F-27-AC20 a real report: made, off the list, asked about, deleted with its notebook', async ({ open, ctx, account, lists }) => {
  test.skip(!REAL, 'spends Notebook usage: set YTPP_E2E_NOTEBOOK=1');
  test.setTimeout(REAL === 'audio' ? 600_000 : 300_000);
  const id = await lists.create([TALK], 'digest-real');
  await useList(ctx, account.me.key, id);
  await open('/');
  const page = await openReports(ctx);
  await expect(page.locator('#quota-text')).toHaveText(/\d+% usage left/, { timeout: 20_000 });
  await page.locator('#tab-queue').click();
  await page.locator(`#pick-${TALK}`).check({ timeout: 15_000 });
  await expect(page.locator('#go')).toHaveText(/^Generate 1 · about /);
  await page.locator('#go').click();
  await expect(page.locator('#article h1')).toHaveText(/Procrastinator/, { timeout: 120_000 });
  const text = await page.locator('#report .text').innerText();
  expect(text.length).toBeGreaterThan(400);
  expect(text).not.toMatch(/\[\d+\]|\?\?/);
  await expect(page.locator('.lead b')).toHaveText(/^(The report is enough|Worth watching): /);
  await expect(page.locator('.suggest button')).toHaveCount(3);
  await expect.poll(() => lists.videos(id), { timeout: 30_000 }).toEqual([]);

  // F-27-AC18: its notebook is gone by now, and a question makes do without.
  const stored = async () => Object.entries(await local(ctx)).filter(([k]) => k.startsWith('digest/report/')).map(([, v]) => v as { notebookId?: string });
  if (REAL !== 'audio') await expect.poll(async () => (await stored()).map((r) => r.notebookId ?? 'none'), { timeout: 20_000 }).toEqual(['none']);
  await page.locator('#ask-input').fill('In one sentence: who is the Panic Monster?');
  await page.locator('#ask-send').click();
  await expect(page.locator('#ask-send')).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator('.answer')).toHaveText(/\w{4,}/);
  // F-27-AC20: not in the video, so looked up without asking first; switched off, not.
  await page.locator('#ask-input').fill('Which university did the speaker attend?');
  await page.locator('#ask-send').click();
  await expect(page.locator('#ask-send')).toBeEnabled({ timeout: 90_000 });
  await expect(page.locator('.answer').last()).toContainText('Harvard');
  await expect(page.locator('.answer').last().locator('a[href^="http"]').first()).toBeVisible();
  await expect(page.locator('#turns')).not.toContainText('a2ui');
  await page.locator('#ask-tools').click();
  await page.locator('#ask-web').uncheck();
  await page.locator('#ask-input').fill('Search the web: how many people live in New York City?');
  await page.locator('#ask-send').click();
  await expect(page.locator('#ask-send')).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator('.answer').last().locator('a')).toHaveCount(0);
  await expect(page.locator('.answer').last()).not.toContainText(/\d(\.\d+)? million/);
  await page.evaluate(() => localStorage.removeItem('digest-web'));
  await page.screenshot({ path: test.info().outputPath('report.png') });
  await test.info().attach('report', { body: await page.locator('#article').innerText(), contentType: 'text/plain' });
  await test.info().attach('answer', { body: await page.locator('#turns').innerText(), contentType: 'text/plain' });

  if (REAL === 'audio') {
    await page.getByRole('button', { name: 'Make audio' }).click();
    await page.getByRole('button', { name: /^One speaker/ }).click();
    const listen = page.getByRole('button', { name: /^Listen \d/ });
    await expect(listen).toBeVisible({ timeout: 480_000 });
    await listen.click();
    await expect(page.locator('#now-time')).toHaveText(/^0:0[2-9]/, { timeout: 15_000 });
  }

  await page.locator('#report').getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('#toast')).toContainText('deleted');
  await expect.poll(async () => {
    const all = await local(ctx);
    return [Object.keys(all).filter((k) => k.startsWith('digest/report/')).length, (all['digest/state'] as { notebooks: string[] }).notebooks.length];
  }, { timeout: 40_000 }).toEqual([0, 0]);
  await page.close();
});
