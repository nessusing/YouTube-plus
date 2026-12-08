// @vitest-environment happy-dom
// QueueController when things overlap: two adds at once, and a read of the old
// list answering after another list was chosen.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setup, type Harness } from '../../../support/queue-harness';

vi.mock('@/core/notify', () => import('../../../support/toasts'));

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

const PLAYLIST = { mode: 'playlist' as const, listId: 'PLa', listName: 'List PLa' };

const two = () => setup({ lists: { PLa: ['a', 'b', 'c'], PLb: ['x'] }, profile: PLAYLIST });

async function comeBack(h: Harness) {
  await h.settle(10_000);
  h.setVisible(false);
  h.setVisible(true);
}

describe('adding', () => {
  it('F-05-AC6 the same video added twice in a row (two clicks) is in the list once', async () => {
    const h = await setup({ lists: { PLa: ['a'] }, profile: PLAYLIST });
    const both = Promise.all([h.ctl.onAdd(['n']), h.ctl.onAdd(['n'])]);
    await h.settle();
    await both;
    expect(h.yt.truth('PLa')).toEqual(['a', 'n']);
    expect(h.toasts.map((t) => t.text)).toEqual(['Added to List PLa', 'Already in List PLa']);
  });

  it('F-05-AC6 an add that fails does not stop the next one', async () => {
    const h = await setup({ lists: { PLa: ['a'] }, profile: PLAYLIST });
    h.yt.fail('readPlaylist');
    const both = Promise.all([h.ctl.onAdd(['n']), h.ctl.onAdd(['m'])]);
    await h.settle();
    await both;
    expect(h.yt.truth('PLa')).toEqual(['a', 'm']);
  });
});

describe('another list chosen while the old one is being read', () => {
  it('F-05-AC13 a late answer about the old list does not become the new list\'s count', async () => {
    const h = await two();
    const release = h.yt.hold('readPlaylist');
    await comeBack(h);
    await h.setProfile({ listId: 'PLb', listName: 'List PLb' });
    await h.settle();
    expect(h.button.count).toBe(1);
    release();
    await h.settle();
    expect(h.button.name).toBe('List PLb');
    expect(h.button.count).toBe(1);
  });

});
