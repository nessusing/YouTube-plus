// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setup } from '../../../support/queue-harness';

vi.mock('@/core/notify', () => import('../../../support/toasts'));

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

describe('reads that disagree about the list', () => {
  it('F-05-AC4 the check gives up after a few rounds instead of asking for ever', async () => {
    const h = await setup({ lists: { PLq: ['a'] }, profile: { mode: 'playlist', listId: 'PLq', listName: 'List PLq' }, start: false });
    h.yt.rpc.editablePlaylists = async () => [{ id: 'WL', title: 'Watch later', privacy: 'PRIVATE' }];
    let n = 0;
    const read = vi.fn(async () => ({ exists: n++ % 2 === 1, editable: false, title: '', items: [] }));
    h.yt.rpc.readPlaylist = read;
    let done = false;
    void h.ctl.refresh().then(() => { done = true; });
    await h.settle(10 * 60_000);
    expect(done).toBe(true);
    // Missing, then there again two seconds later; three rounds of that.
    expect(read).toHaveBeenCalledTimes(6);
  });
});
