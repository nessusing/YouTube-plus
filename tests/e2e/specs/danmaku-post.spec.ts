// Posting a danmaku (F-21), the channel only: the page-side calls on real
// YouTube. The create-comment request never leaves the browser: it is
// answered here with a made-up response (the repo is public and the test
// account leaves traces). Real posting is a manual test on the test
// account's own channel.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { VIDEOS } from '../support/env';
import { waitForVideo } from '../support/yt';

const CREATE = '**/youtubei/v1/comment/create_comment**';

/** Call the danmaku MAIN-world API the way the content script does (bridge.ts). */
function main<T>(page: Page, method: string, ...args: unknown[]): Promise<T> {
  return page.evaluate(({ method, args }) => new Promise<T>((resolve, reject) => {
    const id = Math.floor(Math.random() * 1e9);
    const on = (e: MessageEvent) => {
      const d = e.data as { tag?: string; dir?: string; id?: number; ok?: boolean; result?: T; error?: string };
      if (d?.tag !== 'ytpp-danmaku' || d.dir !== 'toIso' || d.id !== id) return;
      window.removeEventListener('message', on);
      if (d.ok) resolve(d.result as T);
      else reject(new Error(d.error));
    };
    window.addEventListener('message', on);
    window.postMessage({ tag: 'ytpp-danmaku', dir: 'toMain', id, method, args }, location.origin);
  }), { method, args });
}

test.beforeEach(async ({ page, open }) => {
  await open(`/watch?v=${VIDEOS.zoo}`);
  await waitForVideo(page, VIDEOS.zoo);
});

test('F-21-AC1 F-21-AC2 gets the params signed in and sends the page’s create-comment body', async ({ page }) => {
  const composer = await main<{ params?: string; blocked?: string }>(page, 'composer', VIDEOS.zoo);
  expect(composer.blocked).toBeUndefined();
  expect(composer.params).toBeTruthy();

  let sent: Record<string, unknown> | undefined;
  await page.route(CREATE, async (route) => {
    sent = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ json: { actionResult: { status: 'STATUS_SUCCEEDED' }, frameworkUpdates: { entityBatchUpdate: { mutations: [{ payload: { commentEntityPayload: { properties: { commentId: 'UgxFAKE' } } } }] } } } });
  });
  const created = await main<{ id?: string }>(page, 'post', composer.params, '0:05 e2e');
  expect(created).toEqual({ id: 'UgxFAKE' });
  expect(sent).toMatchObject({ createCommentParams: composer.params, commentText: '0:05 e2e' });
  expect((sent!.context as { client?: unknown })?.client).toBeTruthy();
});

test('F-21-AC9 rejects with YouTube’s message when posting fails', async ({ page }) => {
  const composer = await main<{ params: string }>(page, 'composer', VIDEOS.zoo);
  await page.route(CREATE, (route) => route.fulfill({ json: { actionResult: { status: 'STATUS_FAILED', feedback: [{ message: { simpleText: 'Comment failed to post.' } }] } } }));
  await expect(main(page, 'post', composer.params, '0:05 e2e')).rejects.toThrow('Comment failed to post.');
  await page.unroute(CREATE);
  await page.route(CREATE, (route) => route.fulfill({ status: 500, json: { error: { message: 'Internal error' } } }));
  await expect(main(page, 'post', composer.params, '0:05 e2e')).rejects.toThrow(/500/);
});
