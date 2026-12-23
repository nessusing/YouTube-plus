// The queue tab of the settings page (F-05-AC8, F-05): it works
// through the YouTube tab used last, and what it saves takes effect there.
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { LIST_PREFIX, VIDEOS } from '../support/env';
import { playButton, rpc, serviceWorker, storageGet, storageSet, waitForVideo } from '../support/yt';

async function openSettings(ctx: BrowserContext, yt: Page): Promise<Page> {
  // The settings page picks the YouTube tab used last.
  await yt.bringToFront();
  const extId = new URL((await serviceWorker(ctx)).url()).host;
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options.html`);
  await opts.getByRole('tab', { name: 'Queue' }).click();
  await expect(opts.locator('section:visible')).toContainText('Settings for: ', { timeout: 15_000 });
  return opts;
}

const listSelect = (opts: Page) => opts.locator('section:visible select.list-select');

test('F-05-AC1 F-05-AC2 F-05-AC8 choose a playlist: saved for this identity, and the open tab switches at once', { tag: '@smoke' }, async ({ page, open, lists, ctx, account }) => {
  const id = await lists.create([VIDEOS.a, VIDEOS.b], 'pick');
  const title = (await lists.read(id)).title;
  await open(`/watch?v=${VIDEOS.c}`);
  await waitForVideo(page, VIDEOS.c);
  expect(await playButton(page).count()).toBeUndefined();
  const opts = await openSettings(ctx, page);
  try {
    await opts.getByText('Use a playlist (recommended)').click();
    await expect(listSelect(opts)).toBeEnabled();
    await expect(listSelect(opts).locator(`option[value="${id}"]`)).toHaveCount(1, { timeout: 30_000 });
    await expect(listSelect(opts).locator(`option[value="${id}"]`)).toHaveText(`${title} · Private`);
    await listSelect(opts).selectOption(id);
    await expect.poll(() => storageGet(ctx, 'sync', `queue/profile/${account.me.key}`)).toMatchObject({ mode: 'playlist', listId: id, listName: title, removeWatched: true });
    const remove = opts.getByRole('switch', { name: 'Remove from the playlist after playing' });
    await remove.uncheck({ force: true });
    await expect.poll(() => storageGet(ctx, 'sync', `queue/profile/${account.me.key}`)).toMatchObject({ removeWatched: false });
  } finally {
    await opts.close();
  }
  // F-05-AC8: the tab already open follows the new mode.
  await expect.poll(() => playButton(page).count(), { timeout: 20_000 }).toBe(2);
  expect(await playButton(page).name()).toBe(title);
});

test('F-05-AC2 New…: creates a private playlist with the name given and chooses it', async ({ page, open, lists, ctx, account }) => {
  await open('/');
  const opts = await openSettings(ctx, page);
  const name = `${LIST_PREFIX} ${new Date().toISOString()} created-in-settings`;
  try {
    await opts.getByText('Use a playlist (recommended)').click();
    await expect(listSelect(opts).locator('option[value="__new__"]')).toHaveCount(1, { timeout: 30_000 });
    await listSelect(opts).selectOption('__new__');
    const field = opts.getByRole('textbox', { name: 'Name of the new playlist' });
    await expect(field).toHaveValue('YouTube +');
    await field.fill(name);
    await opts.getByRole('button', { name: 'Create' }).click();
    await expect(opts.locator('section:visible')).toContainText(`Created the private playlist "${name}" and chose it`, { timeout: 30_000 });
    const profile = (await storageGet(ctx, 'sync', `queue/profile/${account.me.key}`)) as { listId?: string; listName?: string };
    expect(profile.listName).toBe(name);
    await lists.adopt(profile.listId!, name);
    // Ours, editable and private, as the extension's own check sees it (an empty list's page has no isEditable).
    const mine = (await rpc<{ id: string; privacy: string }[]>(account.helper, 'editablePlaylists')).find((l) => l.id === profile.listId);
    expect(mine?.privacy).toBe('PRIVATE');
    await expect(listSelect(opts)).toHaveValue(profile.listId!);
  } finally {
    await opts.close();
  }
});

test('F-01-AC3 the settings page opens on General, whichever tab was open last (F-01-AC3)', { tag: '@smoke' }, async ({ ctx }) => {
  const extId = new URL((await serviceWorker(ctx)).url()).host;
  const general = (p: Page) => p.getByRole('tab', { name: 'General' });
  const opts = await ctx.newPage();
  try {
    await opts.goto(`chrome-extension://${extId}/options.html`);
    await expect(general(opts)).toHaveAttribute('aria-selected', 'true');
    await opts.getByRole('tab', { name: 'Queue' }).click();
    await opts.reload();
    await expect(general(opts)).toHaveAttribute('aria-selected', 'true');
  } finally {
    await opts.close();
  }
  // An explicit #<tab> still wins.
  const byHash = await ctx.newPage();
  try {
    await byHash.goto(`chrome-extension://${extId}/options.html#queue`);
    await expect(byHash.getByRole('tab', { name: 'Queue' })).toHaveAttribute('aria-selected', 'true');
  } finally {
    await byHash.close();
  }
});

test('F-05-AC3 self-check: the page, the chosen list editable, the interception installed', { tag: '@smoke' }, async ({ page, open, lists, setProfile, ctx }) => {
  const id = await lists.create([VIDEOS.a], 'selfcheck');
  await setProfile({ mode: 'playlist', listId: id, listName: 'x', removeWatched: true });
  await open('/');
  // TL;DR off for the run: its check makes a real summary on the account.
  const before = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as { features?: Record<string, boolean> };
  await storageSet(ctx, 'sync', { settings: { ...before, features: { ...before.features, tldr: false } } });
  const extId = new URL((await serviceWorker(ctx)).url()).host;
  const opts = await ctx.newPage();
  try {
    await opts.goto(`chrome-extension://${extId}/options.html`);
    await page.bringToFront();
    const { results } = await opts.evaluate(() => (globalThis as unknown as { chrome: { runtime: { sendMessage(m: unknown): Promise<{ results: { feature: string; name: string; status: string; detail?: string }[] }> } } })
      .chrome.runtime.sendMessage({ type: 'YouTube+/selfcheck' }));
    const queue = results.filter((r) => r.feature === 'queue');
    expect(queue.map((r) => [r.name, r.status]), JSON.stringify(queue)).toEqual([
      ['Page objects and auth', 'pass'],
      ['The chosen playlist exists and is editable', 'pass'],
      ['Add to queue interception installed', 'pass'],
    ]);
    expect(results.some((r) => r.feature === 'tldr')).toBe(false);
  } finally {
    await opts.close();
    const now = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as { features?: Record<string, boolean> };
    await storageSet(ctx, 'sync', { settings: { ...now, features: { ...now.features, tldr: before.features?.tldr ?? true } } });
  }
});
