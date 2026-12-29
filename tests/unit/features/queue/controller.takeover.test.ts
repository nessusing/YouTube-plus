// @vitest-environment happy-dom
// QueueController: when to take over (F-05-AC4, F-05-AC1, F-05-AC15) and Add (F-05-AC6).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/core/i18n';
import { PROFILE_PREFIX, PROTOCOL_ERROR_KEY } from '@/features/queue/keys';
import { setup } from '../../../support/queue-harness';

vi.mock('@/core/notify', () => import('../../../support/toasts'));

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

const LISTS = { PLq: ['a', 'b', 'c'] };
const PLAYLIST = { mode: 'playlist' as const, listId: 'PLq', listName: 'List PLq' };

describe('deciding to take over (F-05-AC4)', () => {
  it('F-05-AC4 native mode: leaves Add to queue alone and shows no button', async () => {
    const h = await setup({ lists: LISTS, profile: { mode: 'native', listId: 'PLq' } });
    expect(h.ctl.decision).toBe('native');
    expect(h.yt.takeover.decision).toBe('native');
    expect(h.button.visible).toBe(false);
    expect(h.tools.on).toBe(true); // clear all / remove watched work in both modes (F-06)
  });

  it('F-05-AC4 F-05-AC7 playlist mode with an editable list: takes over, relabels, shows the count', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    expect(h.ctl.decision).toBe('take');
    expect(h.yt.takeover).toEqual({ decision: 'take', label: t('queue.addTo', { name: 'List PLq' }), listId: 'PLq' });
    expect(h.button).toMatchObject({ visible: true, name: 'List PLq', count: 3 });
  });

  it('F-05-AC4 no list chosen: native this time, says why once per page', async () => {
    const h = await setup({ lists: LISTS, profile: { mode: 'playlist' } });
    expect(h.ctl.decision).toBe('noList');
    expect(h.yt.takeover.decision).toBe('noList');
    h.ctl.onNativeAdd();
    h.ctl.onNativeAdd();
    expect(h.toasts.map((x) => x.text)).toEqual([t('queue.noList')]);
  });

  it('F-05-AC4 list this identity cannot edit: native, keeps the choice, says why', async () => {
    const h = await setup({ before: (yt) => yt.addList('PLx', 'Theirs', ['a'], false), profile: { mode: 'playlist', listId: 'PLx', listName: 'Theirs' } });
    expect(h.ctl.decision).toBe('notEditable');
    expect((await h.profile())?.listId).toBe('PLx');
    h.ctl.onNativeAdd();
    expect(h.toasts[0]?.text).toBe(t('queue.notEditable', { name: 'Theirs' }));
  });

  it('F-05-AC14 list deleted elsewhere: forgets it for this identity (F-05)', async () => {
    const h = await setup({ lists: {}, profile: { mode: 'playlist', listId: 'PLgone', listName: 'Old' } });
    expect(h.ctl.decision).toBe('noList');
    const p = await h.profile();
    expect(p?.listId).toBeUndefined();
    expect(p?.listName).toBeUndefined();
  });

  it('F-05-AC14 another list chosen while a deleted one is being checked: the new choice stays', async () => {
    // The check reads again for seconds (findings F16); the settings page can choose a new list meanwhile.
    const h = await setup({ lists: { PLnew: ['a'] }, profile: { mode: 'playlist', listId: 'PLgone', listName: 'Old' }, start: false });
    const p = h.ctl.refresh();
    await h.settle(500);
    await h.setProfile({ listId: 'PLnew', listName: 'New' });
    await h.settle();
    await p;
    expect((await h.profile())?.listId).toBe('PLnew');
    expect(h.toasts.map((x) => x.text)).not.toContain(t('queue.listGone', { name: 'Old' }));
  });

  it('F-05-AC15 no playlists listed at all: protocol error, back to native, reported for the settings page (F-05-AC15)', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => (yt.protocolBroken = true) });
    expect(h.ctl.decision).toBe('native');
    expect((await fakeBrowser.storage.local.get(PROTOCOL_ERROR_KEY))[PROTOCOL_ERROR_KEY]).toBeTruthy();
    expect(h.log.lines.some((l) => l.level === 'error')).toBe(true);
  });

  it('F-05-AC4 signed out: native, playlist tools off, no button', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => (yt.me = { loggedIn: false, brand: false }) });
    expect(h.ctl.decision).toBe('native');
    expect(h.tools.on).toBe(false);
    expect(h.button.visible).toBe(false);
  });

  it('F-05-AC4 queue feature turned off: native', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, start: false });
    h.feature.on = false;
    await h.ctl.refresh();
    expect(h.ctl.decision).toBe('native');
    expect(h.tools.on).toBe(false);
  });

  it('F-05-AC4 list could not be checked (read failed): does not take over, keeps the choice', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => yt.fail('editablePlaylists') });
    expect(h.ctl.decision).toBe('native');
    expect((await h.profile())?.listId).toBe('PLq');
  });

  it('F-05-AC7 takes the list title from the server when it was renamed', async () => {
    const h = await setup({ lists: LISTS, profile: { ...PLAYLIST, listName: 'Old name' } });
    expect((await h.profile())?.listName).toBe('List PLq');
    expect(h.button.name).toBe('List PLq');
  });
});

describe('identities (F-05-AC1)', () => {
  it('F-05-AC1 each identity keeps its own settings; switching reads the new one', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    expect(h.ctl.decision).toBe('take');
    h.yt.me = { loggedIn: true, key: 'other', name: 'Other', brand: true };
    await h.ctl.refresh();
    await h.settle();
    expect(h.ctl.decision).toBe('native'); // the other identity has no settings yet
    expect(h.button.visible).toBe(false);
    // The first identity's settings are untouched.
    expect((await fakeBrowser.storage.sync.get(`${PROFILE_PREFIX}me`))[`${PROFILE_PREFIX}me`]).toMatchObject({ mode: 'playlist', listId: 'PLq' });
  });

  it('F-05-AC1 after switching identity, changes to the old identity no longer apply here', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    h.yt.me = { loggedIn: true, key: 'other', brand: false };
    await h.ctl.refresh();
    await h.settle();
    await fakeBrowser.storage.sync.set({ [`${PROFILE_PREFIX}me`]: { mode: 'native', removeWatched: true } });
    await h.settle();
    expect(h.toasts).toHaveLength(0);
    expect(h.ctl.profile.mode).toBe('native'); // the other identity's default
  });
});

describe('Add (F-05-AC6)', () => {
  it('F-05-AC5 adds a new video, says so, counts it', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.truth('PLq')).toEqual(['a', 'b', 'c', 'x']);
    expect(h.toasts.at(-1)).toEqual({ text: t('queue.added', { name: 'List PLq' }), action: t('queue.view') });
    expect(h.button.count).toBe(4);
  });

  it('F-05-AC6 a video already in the list is not added again (the server would duplicate it)', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    await h.ctl.onAdd(['b']);
    await h.settle();
    expect(h.yt.truth('PLq')).toEqual(['a', 'b', 'c']);
    expect(h.yt.callsOf('editPlaylist')).toHaveLength(0);
    expect(h.toasts.at(-1)?.text).toBe(t('queue.already', { name: 'List PLq' }));
  });

  it('F-05-AC6 several at once: only the new ones are added', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    await h.ctl.onAdd(['b', 'x', 'y']);
    await h.settle();
    expect(h.yt.truth('PLq')).toEqual(['a', 'b', 'c', 'x', 'y']);
    expect(h.button.count).toBe(5);
  });

  it('F-05-AC6 nothing playing: no list is attached', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.panel).toBeUndefined();
  });

  it('F-05-AC6 watching a video outside any list: the list shows next to it, this video on top', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => yt.load('v1') });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.panel).toMatchObject({ playlistId: 'PLq', top: 'v1' });
    expect(h.yt.panel?.rows.map((r) => r.videoId)).toEqual(['a', 'b', 'c', 'x']);
    expect(h.yt.navigations).toEqual([]); // no reload
  });

  it('F-05-AC6 same in the miniplayer', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => yt.load('v1', undefined, { mini: true }) });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.panel).toMatchObject({ playlistId: 'PLq', top: 'v1' });
    expect(h.yt.navigations).toEqual([]);
  });

  it('F-05-AC6 already in the list while watching outside it: still attaches', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => yt.load('v1') });
    await h.ctl.onAdd(['a']);
    await h.settle();
    expect(h.yt.panel).toMatchObject({ playlistId: 'PLq', top: 'v1' });
  });

  it('F-05-AC6 another list playing: leaves it, the toast is all', async () => {
    const h = await setup({ lists: { ...LISTS, PLo: ['o1', 'o2'] }, profile: PLAYLIST, before: (yt) => yt.load('o1', 'PLo') });
    await h.settle();
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.panel?.playlistId).toBe('PLo');
    expect(h.yt.player.playlistId).toBe('PLo');
  });

  // Findings F8, fixed 2026-11-21.
  it('F-05-AC6 the native queue playing in the miniplayer: leaves it', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => yt.playNativeQueue(['v1', 'q1', 'q2']) });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.panel?.playlistId).toBe('TLPQabc');
    expect(h.yt.panel?.rows.map((r) => r.videoId)).toEqual(['v1', 'q1', 'q2']);
  });

  it('F-05-AC6 during an ad: does not attach', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => { yt.load('v1'); yt.player.ad = true; } });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.panel).toBeUndefined();
  });

  it('F-05-AC6 the list itself playing: the panel shows the new video', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => yt.load('a', 'PLq') });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.panel?.rows.map((r) => r.videoId)).toEqual(['a', 'b', 'c', 'x']);
  });

  it('F-05-AC6 the list puts new videos on top (its own setting): they still go after the one playing', async () => {
    const h = await setup({ lists: { PLq: ['a'] }, profile: PLAYLIST, before: (yt) => { yt.lists.get('PLq')!.newOnTop = true; yt.load('a', 'PLq'); } });
    await h.ctl.onAdd(['x', 'y']);
    await h.settle();
    expect(h.yt.truth('PLq')).toEqual(['a', 'x', 'y']);
    expect(h.yt.panel?.rows.map((r) => r.videoId)).toEqual(['a', 'x', 'y']);
    expect(h.button.count).toBe(3);
  });

  for (const playing of ['in the list', 'outside it']) {
    it(`F-05-AC6 such a list, a slow move, playing ${playing}: the panel waits for the new order`, async () => {
      const inList = playing === 'in the list';
      const h = await setup({ lists: { PLq: ['a'] }, profile: PLAYLIST, before: (yt) => { yt.lists.get('PLq')!.newOnTop = true; yt.load(inList ? 'a' : 'z', inList ? 'PLq' : undefined); } });
      const edit = h.yt.rpc.editPlaylist;
      h.yt.rpc.editPlaylist = async (id, actions) => {
        if (actions[0]!.action === 'ACTION_MOVE_VIDEO_AFTER') await new Promise((r) => setTimeout(r, 1000));
        return edit(id, actions);
      };
      const seen: string[] = [];
      const show = h.yt.showPanel.bind(h.yt);
      h.yt.showPanel = (p) => { seen.push(p.rows.map((r) => r.videoId).join()); show(p); };
      const before = h.yt.callsOf('syncList').length;
      const done = h.ctl.onAdd(['x']);
      await h.settle();
      await done;
      expect(new Set(seen)).toEqual(new Set(['a,x']));
      const [x, a] = ['x', 'a'].map((v) => h.yt.entries('PLq').find((i) => i.videoId === v)!.setVideoId);
      for (const [, expected] of h.yt.callsOf('syncList').slice(before)) expect(expected).toMatchObject({ has: ['x'], moved: [{ id: x, after: a }] });
    });
  }

  it('F-05-AC6 such a list, reads not showing the last add yet: the next one still goes last', async () => {
    const h = await setup({ lists: { PLq: ['a'] }, profile: PLAYLIST, before: (yt) => { yt.lists.get('PLq')!.newOnTop = true; } });
    const stale = await h.yt.rpc.readPlaylist('PLq');
    await h.ctl.onAdd(['x']);
    h.yt.rpc.readPlaylist = async () => stale;
    await h.ctl.onAdd(['y']);
    expect(h.yt.truth('PLq')).toEqual(['a', 'x', 'y']);
  });

  it('F-05-AC6 such a list, moving fails: the video is added all the same, only the log says so', async () => {
    const h = await setup({ lists: { PLq: ['a'] }, profile: PLAYLIST, before: (yt) => { yt.lists.get('PLq')!.newOnTop = true; } });
    const edit = h.yt.rpc.editPlaylist;
    h.yt.rpc.editPlaylist = async (id, actions) => (actions[0]!.action === 'ACTION_MOVE_VIDEO_AFTER' ? { ok: false, status: 400, error: 'no', added: [] } : edit(id, actions));
    await h.ctl.onAdd(['x']);
    expect(h.yt.truth('PLq')).toEqual(['x', 'a']);
    expect(h.toasts.at(-1)?.text).toBe(t('queue.added', { name: 'List PLq' }));
    expect(h.log.lines.some((l) => l.level === 'warn' && l.msg.includes('to the end'))).toBe(true);
  });

  it('F-05-AC6 an ordinary list: adding sends no move', async () => {
    const h = await setup({ lists: { PLq: ['a'] }, profile: PLAYLIST });
    await h.ctl.onAdd(['x']);
    expect(h.yt.callsOf('editPlaylist')).toHaveLength(1);
    expect(h.yt.truth('PLq')).toEqual(['a', 'x']);
  });

  it('F-05-AC6 no playlist manager, on the watch page: reloads inside the list and plays the list after this video', async () => {
    const h = await setup({ lists: LISTS, profile: { ...PLAYLIST, removeWatched: false }, before: (yt) => { yt.playlistManager = false; yt.load('v1'); } });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.navigations).toEqual(['/watch?v=v1&list=PLq']);
    // The player sits on index 0 and its autoplay would skip 'a': we go there ourselves.
    h.ctl.onPlayer(h.yt.playerEvent('ended', { videoId: 'v1', playlistId: 'PLq', index: 0 }));
    await h.settle();
    expect(h.yt.navigations.at(-1)).toBe('/watch?v=a&list=PLq');
    expect(h.yt.truth('PLq')).toEqual(['a', 'b', 'c', 'x']); // nothing removed with remove-after-playing off
  });

  it('F-05-AC6 no playlist manager, in the miniplayer: does not reload (it would expand)', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => { yt.playlistManager = false; yt.load('v1', undefined, { mini: true }); } });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.navigations).toEqual([]);
  });

  it('F-05-AC15 add fails: says so, no retry', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST, before: (yt) => yt.fail('editPlaylist') });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.toasts.at(-1)?.text).toBe(t('queue.addFailed'));
    expect(h.yt.callsOf('editPlaylist')).toHaveLength(1);
    expect(h.yt.truth('PLq')).toEqual(['a', 'b', 'c']);
  });

  it('F-05-AC14 list deleted meanwhile: forgets it, points to the settings', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    h.yt.deleteList('PLq');
    // It reads again before believing the list is gone (findings F16).
    const add = h.ctl.onAdd(['x']);
    await h.settle();
    await add;
    expect(h.toasts.at(-1)).toEqual({ text: t('queue.listGone', { name: 'List PLq' }), action: t('queue.toSettings'), error: true });
    expect(h.ctl.decision).toBe('noList');
    expect((await h.profile())?.listId).toBeUndefined();
    expect(h.button.visible).toBe(false);
  });

  it('F-05-AC4 not taking over: Add is ignored here', async () => {
    const h = await setup({ lists: LISTS, profile: { mode: 'native', listId: 'PLq' } });
    await h.ctl.onAdd(['x']);
    await h.settle();
    expect(h.yt.truth('PLq')).toEqual(['a', 'b', 'c']);
  });

  it('F-05-AC5 "View" opens the list page', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    await h.ctl.onAdd(['x']);
    expect(h.toasts.at(-1)?.action).toBe(t('queue.view'));
  });
});

describe('Play button (F-05)', () => {
  it('F-05-AC9 plays the list from its first entry', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    await h.ctl.play();
    await h.settle();
    expect(h.yt.navigations).toEqual(['/watch?v=a&list=PLq']);
  });

  it('F-05-AC9 the list playing in the miniplayer: carries on with the entry playing there (F-05)', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    h.yt.load('b', 'PLq', { mini: true });
    await h.ctl.play();
    await h.settle();
    expect(h.yt.navigations).toEqual(['/watch?v=b&list=PLq']);
  });

  it('F-05-AC9 already on the watch page of an entry in the list: stays put (F-05)', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    h.yt.load('b', 'PLq');
    await h.ctl.play();
    await h.settle();
    expect(h.yt.navigations).toEqual([]);
  });

  it('F-05-AC9 a video outside the list in the miniplayer: plays the list from its first entry', async () => {
    const h = await setup({ lists: LISTS, profile: PLAYLIST });
    h.yt.load('x', undefined, { mini: true });
    await h.ctl.play();
    await h.settle();
    expect(h.yt.navigations).toEqual(['/watch?v=a&list=PLq']);
  });

  it('F-05-AC9 an empty list: nothing to play, the count is 0', async () => {
    const h = await setup({ lists: { PLq: [] }, profile: PLAYLIST });
    expect(h.button.count).toBe(0);
    await h.ctl.play();
    expect(h.yt.navigations).toEqual([]);
  });
});
