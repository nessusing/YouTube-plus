import { describe, expect, it } from 'vitest';
import {
  chunk, clearNotice, decideTakeover, DEFAULT_PROFILE, isQueueCommand, countWith, isLoopWrap, isWatchedHere, leftCountsAsWatched, listSignature, panelSnapshot, meetsExpect, mergeExpect, moveToRemove, nextAfter, nextAfterRemoved, nextHasList, nextRows, notInList, panelView, parseEdit, parseQueueAction, queueView, planClear,
  playlistPage, playlistTitle, profileWithDefaults, removedPlaying, TOOL_KEY, toolOf, withTools, type ListItem, type TakeoverInput,
} from '@/features/queue/core';

// Recorded 2026-11-20 on real lists, pruned to the structure.
import bigFirst from './fixtures/browse-big-first.json';
import bigMore from './fixtures/browse-big-more.json';
import bigRecommended from './fixtures/browse-big-recommended.json';
import smallFirst from './fixtures/browse-small-first.json';
import smallRecommended from './fixtures/browse-small-recommended.json';
// Recorded 2026-11-21: the header since YouTube dropped playlistHeaderRenderer.
import header from './fixtures/browse-header.json';

const L = (v: string, s: string, percent?: number): ListItem => ({ videoId: v, setVideoId: s, percent });

// Shapes recorded in the browser on 2026-11-20 (F-05-AC5).
const queueCommand = {
  addToPlaylistCommand: {
    openMiniplayer: true,
    videoId: 'dQw4w9WgXcQ',
    listType: 'PLAYLIST_EDIT_LIST_TYPE_QUEUE',
    onCreateListCommand: {
      commandMetadata: { webCommandMetadata: { sendPost: true, apiUrl: '/youtubei/v1/playlist/create' } },
      createPlaylistServiceEndpoint: { videoIds: ['dQw4w9WgXcQ'], params: 'CAQ%3D' },
    },
    videoIds: ['dQw4w9WgXcQ'],
  },
};
const newMenuItem = {
  title: { content: 'Add to queue' },
  leadingImage: { sources: [{ clientResource: { imageName: 'ADD_TO_QUEUE_TAIL' } }] },
  rendererContext: {
    commandContext: {
      onTap: {
        innertubeCommand: {
          clickTrackingParams: 'x',
          signalServiceEndpoint: { signal: 'CLIENT_SIGNAL', actions: [{ clickTrackingParams: 'y', ...queueCommand }] },
        },
      },
    },
  },
};
const oldMenuItem = {
  text: { runs: [{ text: 'Add to queue' }] },
  icon: { iconType: 'ADD_TO_QUEUE_TAIL' },
  serviceEndpoint: { signalServiceEndpoint: { signal: 'CLIENT_SIGNAL', actions: [queueCommand] } },
};

describe('parseQueueAction', () => {
  it('F-05-AC5 reads the recorded Add to queue action', () => {
    expect(parseQueueAction({ actionName: 'yt-add-to-playlist-command', args: [queueCommand, {}] }))
      .toEqual({ kind: 'queue', videoIds: ['dQw4w9WgXcQ'] });
  });
  it('F-05-AC5 F-05-AC6 falls back to videoId and dedupes', () => {
    const c = { addToPlaylistCommand: { listType: 'PLAYLIST_EDIT_LIST_TYPE_QUEUE', videoId: 'a', videoIds: ['b', 'b'] } };
    expect(parseQueueAction({ actionName: 'yt-add-to-playlist-command', args: [c] })).toEqual({ kind: 'queue', videoIds: ['b'] });
    const d = { addToPlaylistCommand: { listType: 'PLAYLIST_EDIT_LIST_TYPE_QUEUE', videoId: 'a' } };
    expect(parseQueueAction({ actionName: 'yt-add-to-playlist-command', args: [d] })).toEqual({ kind: 'queue', videoIds: ['a'] });
  });
  it('F-05-AC5 leaves other actions and other lists alone', () => {
    expect(parseQueueAction({ actionName: 'yt-open-popup-action', args: [] }).kind).toBe('other');
    expect(parseQueueAction({ actionName: 'yt-add-to-playlist-command', args: [{ addToPlaylistCommand: { listType: 'X', videoId: 'a' } }] }).kind).toBe('other');
    expect(parseQueueAction(null).kind).toBe('other');
  });
  it('F-05-AC15 flags an Add to queue without videos as malformed', () => {
    expect(parseQueueAction({ actionName: 'yt-add-to-playlist-command', args: [{ addToPlaylistCommand: { listType: 'PLAYLIST_EDIT_LIST_TYPE_QUEUE' } }] }).kind)
      .toBe('malformed');
  });
});

describe('isQueueCommand', () => {
  it('F-05-AC5 finds the command in both menu shapes (F-05-AC7)', () => {
    expect(isQueueCommand(newMenuItem.rendererContext.commandContext.onTap.innertubeCommand)).toBe(true);
    expect(isQueueCommand(oldMenuItem.serviceEndpoint)).toBe(true);
  });
  it('F-05-AC5 ignores other menu items', () => {
    expect(isQueueCommand({ signalServiceEndpoint: { actions: [{ addToPlaylistCommand: { listType: 'PLAYLIST_EDIT_LIST_TYPE_WATCH_LATER' } }] } })).toBe(false);
    expect(isQueueCommand(undefined)).toBe(false);
  });
});

describe('profileWithDefaults', () => {
  it('F-05-AC1 defaults to the native queue with remove-after-playing on', () => {
    expect(profileWithDefaults(undefined)).toEqual(DEFAULT_PROFILE);
  });
  it('F-05-AC1 keeps a chosen list; drops a bad one', () => {
    expect(profileWithDefaults({ mode: 'playlist', listId: 'PLabc', listName: 'Mine', removeWatched: false }))
      .toEqual({ mode: 'playlist', listId: 'PLabc', listName: 'Mine', removeWatched: false });
    expect(profileWithDefaults({ mode: 'playlist', listId: '' })).toEqual({ mode: 'playlist', removeWatched: true });
  });
});

describe('decideTakeover (F-05-AC4)', () => {
  const base: TakeoverInput = {
    featureOn: true, profile: { mode: 'playlist', listId: 'PL1', removeWatched: true }, loggedIn: true, editable: true, protocolError: false,
  };
  it('F-05-AC4 takes over only when everything holds', () => {
    expect(decideTakeover(base)).toBe('take');
    expect(decideTakeover({ ...base, featureOn: false })).toBe('native');
    expect(decideTakeover({ ...base, profile: { ...base.profile, mode: 'native' } })).toBe('native');
    expect(decideTakeover({ ...base, loggedIn: false })).toBe('native');
    expect(decideTakeover({ ...base, protocolError: true })).toBe('native');
  });
  it('F-05-AC4 explains a missing or read-only list', () => {
    expect(decideTakeover({ ...base, profile: { mode: 'playlist', removeWatched: true } })).toBe('noList');
    expect(decideTakeover({ ...base, editable: false })).toBe('notEditable');
  });
  it('F-05-AC4 stays native while the check is still running', () => {
    expect(decideTakeover({ ...base, editable: undefined })).toBe('native');
  });
});

describe('notInList (F-05-AC6)', () => {
  const items = [{ videoId: 'a', setVideoId: '1' }, { videoId: 'b', setVideoId: '2' }];
  it('F-05-AC6 drops videos already in the list, keeps order', () => {
    expect(notInList(items, ['c', 'a', 'd'])).toEqual(['c', 'd']);
    expect(notInList(items, ['b'])).toEqual([]);
    expect(notInList([], ['a'])).toEqual(['a']);
  });
});

describe('queueView (F-05-AC6)', () => {
  const nav = (v: string, i: number) => ({ watchEndpoint: { videoId: v, playlistId: 'PL1', index: i } });
  const next = {
    contents: { twoColumnWatchNextResults: {
      playlist: { playlist: { playlistId: 'PL1', totalVideos: 2, currentIndex: 0, contents: [
        { playlistPanelVideoRenderer: { videoId: 'a', selected: true, navigationEndpoint: nav('a', 0) } },
        { playlistPanelVideoRenderer: { videoId: 'b', selected: false, navigationEndpoint: nav('b', 1) } },
      ] } },
      autoplay: { autoplay: { sets: [{ mode: 'NORMAL', autoplayVideo: nav('b', 1), nextButtonVideo: nav('b', 1) }], modifiedSets: [{}] } },
    } },
  };
  const now = { videoId: 'x', title: 'X', author: 'Me', duration: 125 };

  it('F-05-AC6 puts the playing video on top and points autoplay at the first entry', () => {
    const v = queueView(next, now)!;
    const rows = (v.list.contents as { playlistPanelVideoRenderer: Record<string, unknown> }[]).map((c) => c.playlistPanelVideoRenderer);
    expect(rows.map((r) => r.videoId)).toEqual(['x', 'a', 'b']);
    expect(rows.map((r) => r.selected)).toEqual([true, false, false]);
    expect(rows[0]!.lengthText).toEqual({ simpleText: '2:05' });
    expect(v.list.currentIndex).toBe(0);
    expect(v.list.totalVideos).toBe(3);
    expect(v.autoplay.sets).toEqual([{ mode: 'NORMAL', autoplayVideo: nav('a', 0), nextButtonVideo: nav('a', 0) }]);
    expect(v.autoplay.modifiedSets).toBeUndefined();
  });

  it('F-05-AC6 does not touch the response', () => {
    queueView(next, now);
    expect(next.contents.twoColumnWatchNextResults.playlist.playlist.contents[0]!.playlistPanelVideoRenderer.selected).toBe(true);
  });

  it('F-05-AC15 gives up on an unexpected shape or an empty list', () => {
    expect(queueView({}, now)).toBeUndefined();
    expect(queueView({ contents: { twoColumnWatchNextResults: { playlist: { playlist: { contents: [] } }, autoplay: { autoplay: { sets: [] } } } } }, now)).toBeUndefined();
  });
});

describe('keeping the UI in step (F-05-AC13)', () => {
  const row = (v: string, s: string) => ({ playlistPanelVideoRenderer: { videoId: v, playlistSetVideoId: s, navigationEndpoint: { watchEndpoint: { videoId: v } } } });
  const next = (rows: unknown[]) => ({
    contents: { twoColumnWatchNextResults: {
      playlist: { playlist: { playlistId: 'PL1', totalVideos: rows.length, contents: rows } },
      autoplay: { autoplay: { sets: [{ autoplayVideo: { watchEndpoint: { videoId: 'srv' } } }] } },
    } },
  });

  it('F-05-AC13 reads the page\'s and our edit_playlist bodies', () => {
    expect(parseEdit({ context: {}, playlistId: 'PL1', actions: [
      { action: 'ACTION_ADD_VIDEO', addedVideoId: 'a' },
      { setVideoId: 'S1', action: 'ACTION_REMOVE_VIDEO' },
      { action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID', removedVideoId: 'b' },
      { action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId: 'S2' },
    ] })).toEqual({ playlistId: 'PL1', has: ['a'], gone: ['S1'], goneVideos: ['b'] });
    expect(parseEdit({ playlistId: 'PL1' })).toBeUndefined();
    expect(parseEdit('nope')).toBeUndefined();
  });

  it('F-05-AC13 knows when reads have caught up', () => {
    const items = [L('a', 'S1'), L('b', 'S2')];
    expect(meetsExpect(items, undefined)).toBe(true);
    expect(meetsExpect(items, { has: ['a'], gone: ['S9'], goneVideos: ['z'] })).toBe(true);
    expect(meetsExpect(items, { has: ['c'] })).toBe(false);
    expect(meetsExpect(items, { gone: ['S2'] })).toBe(false);
    expect(meetsExpect(items, { goneVideos: ['b'] })).toBe(false);
  });

  it('F-05-AC13 merges a burst of edits; the last word on a video wins', () => {
    expect(mergeExpect({ has: ['a'] }, { has: ['b'], gone: ['S1'] })).toEqual({ has: ['a', 'b'], gone: ['S1'], goneVideos: [] });
    expect(mergeExpect({ has: ['a'] }, { goneVideos: ['a'] })).toEqual({ has: [], gone: [], goneVideos: ['a'] });
    expect(mergeExpect({ goneVideos: ['a'] }, { has: ['a'] })).toEqual({ has: ['a'], gone: [], goneVideos: [] });
  });

  it('F-05-AC13 counts the latest snapshot with known edits on top', () => {
    const snap = { rows: [L('a', 'S1'), L('b', 'S2'), L('c', 'S3')], total: 3, at: 0 };
    expect(countWith(undefined, undefined)).toBeUndefined();
    expect(countWith(snap, undefined)).toBe(3);
    // A read that has not caught up with a removal, or an add.
    expect(countWith(snap, { gone: ['S2'] })).toBe(2);
    expect(countWith(snap, { goneVideos: ['c'], has: ['d'] })).toBe(3);
    // Already caught up: nothing counted twice.
    expect(countWith({ ...snap, rows: [L('a', 'S1')], total: 1 }, { gone: ['S2'], has: ['a'] })).toBe(1);
    // A window of a longer list.
    expect(countWith({ rows: [L('a', 'S1')], total: 250, at: 0 }, { gone: ['S1'] })).toBe(249);
  });

  it('F-05-AC13 reads what the page put in the panel, leaving out our local top row', () => {
    const data = { playlistId: 'PL1', totalVideos: 3, contents: [
      { playlistPanelVideoRenderer: { videoId: 'x' } },
      { playlistPanelVideoRenderer: { videoId: 'a', playlistSetVideoId: 'S1' } },
      { playlistPanelVideoRenderer: { videoId: 'b', playlistSetVideoId: 'S2' } },
    ] };
    expect(panelSnapshot(data, 5)).toEqual({ playlistId: 'PL1', snap: { rows: [L('a', 'S1'), L('b', 'S2')].map(({ videoId, setVideoId }) => ({ videoId, setVideoId })), total: 2, at: 5 } });
    expect(panelSnapshot({}, 0)).toBeUndefined();
  });

  it('F-05-AC13 fingerprints the order', () => {
    expect(listSignature([L('a', 'S1'), L('b', 'S2')])).not.toBe(listSignature([L('b', 'S2'), L('a', 'S1')]));
  });

  it('F-05-AC13 reads the list out of next', () => {
    expect(nextRows(next([row('a', 'S1'), row('b', 'S2')]))).toEqual([L('a', 'S1'), L('b', 'S2')].map(({ videoId, setVideoId }) => ({ videoId, setVideoId })));
    expect(nextRows({})).toEqual([]);
  });

  it('F-05-AC13 keeps the server view when the video playing is in the list', () => {
    const n = next([row('a', 'S1'), row('b', 'S2')]);
    const v = panelView(n, { videoId: 'b', title: '', author: '', duration: 0 }, false)!;
    expect((v.list.contents as unknown[]).length).toBe(2);
    expect(v.autoplay!.sets).toEqual([{ autoplayVideo: { watchEndpoint: { videoId: 'srv' } } }]);
  });

  it('F-05-AC13 puts a video from outside the list on top when attaching', () => {
    const v = panelView(next([row('a', 'S1')]), { videoId: 'x', title: 'X', author: '', duration: 0 }, true)!;
    expect((v.list.contents as { playlistPanelVideoRenderer: { videoId: string } }[]).map((c) => c.playlistPanelVideoRenderer.videoId)).toEqual(['x', 'a']);
  });

  it('F-05-AC12 does not bring back the entry just watched and removed (F-05)', () => {
    const v = panelView(next([row('a', 'S1'), row('b', 'S2')]), { videoId: 'c', title: 'C', author: '', duration: 0 }, false)!;
    expect((v.list.contents as { playlistPanelVideoRenderer: { videoId: string } }[]).map((c) => c.playlistPanelVideoRenderer.videoId)).toEqual(['a', 'b']);
    expect(v.autoplay).toBeUndefined();
  });
});

describe('nextAfter (F-05)', () => {
  const items = [L('a', 's1'), L('b', 's2'), L('c', 's3')];
  it('F-05-AC11 returns the watched entry and the one after it', () => {
    expect(nextAfter(items, 'b', 1)).toEqual({ watched: items[1], next: items[2] });
  });
  it('F-05-AC11 has no next after the last one', () => {
    expect(nextAfter(items, 'c', 2)).toEqual({ watched: items[2], next: undefined });
  });
  it('F-05-AC11 picks the duplicate nearest the player index', () => {
    const dup = [L('a', 's1'), L('b', 's2'), L('a', 's3'), L('d', 's4')];
    expect(nextAfter(dup, 'a', 2)).toEqual({ watched: dup[2], next: dup[3] });
    expect(nextAfter(dup, 'a')).toEqual({ watched: dup[0], next: dup[1] });
  });
  it('F-05-AC11 carries on from the old place when the entry was removed elsewhere', () => {
    const now = [L('a', 's1'), L('c', 's3')];
    expect(nextAfter(now, 'b', 1)).toEqual({ next: now[1] });
    expect(nextAfter([], 'b', 0)).toEqual({ next: undefined });
  });
});

describe('watched', () => {
  it('F-05-AC10 counts ended or under 10 s left as watched', () => {
    expect(isWatchedHere(100, 100, true)).toBe(true);
    expect(isWatchedHere(95, 100, false)).toBe(true);
    expect(isWatchedHere(80, 100, false)).toBe(false);
    expect(isWatchedHere(0, 0, false)).toBe(false);
  });
  it('F-05-AC11 chunks by 100', () => {
    expect(chunk(Array.from({ length: 250 }, (_, i) => i)).map((c) => c.length)).toEqual([100, 100, 50]);
  });
});

describe('clear all / remove watched (F-06)', () => {
  const items = [L('a', 'l1', 95), L('b', 'l2', 10), L('c', 'l3', 100), L('d', 'l4')];
  it('F-06-AC2 picks all or only watched (≥ 90 %)', () => {
    expect(planClear(items, 'all').map((i) => i.setVideoId)).toEqual(['l1', 'l2', 'l3', 'l4']);
    expect(planClear(items, 'watched').map((i) => i.setVideoId)).toEqual(['l1', 'l3']);
  });
  it('F-06-AC2 says what happened', () => {
    expect(clearNotice(0, 0)).toEqual({ key: 'queue.nothing', n: 0, m: 0 });
    expect(clearNotice(3, 0)).toEqual({ key: 'queue.deleted', n: 3, m: 0 });
    expect(clearNotice(150, 50)).toEqual({ key: 'queue.deletedPartly', n: 100, m: 50 });
    expect(clearNotice(2, 2)).toEqual({ key: 'queue.failed', n: 0, m: 2 });
  });
  it('F-06-AC1 reads our menu command, and nothing else', () => {
    expect(toolOf({ [TOOL_KEY]: { op: 'watched', listId: 'PL1' } })).toEqual({ op: 'watched', listId: 'PL1' });
    expect(toolOf({ [TOOL_KEY]: { op: 'other', listId: 'PL1' } })).toBeUndefined();
    expect(toolOf({ watchEndpoint: { videoId: 'v' } })).toBeUndefined();
    expect(toolOf(undefined)).toBeUndefined();
  });
  it('F-06-AC1 puts our items at the bottom once, or takes them out', () => {
    const ours = (x: string) => x.startsWith('our');
    expect(withTools(['shuffle', 'our1', 'delete'], ['our1', 'our2'], ours)).toEqual(['shuffle', 'delete', 'our1', 'our2']);
    expect(withTools(['shuffle', 'our1', 'our2'], [], ours)).toEqual(['shuffle']);
  });
});

describe('drag out to delete (F-06)', () => {
  const move = { playlistId: 'PL1', context: { x: 1 }, actions: [{ action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId: 'S2', movedSetVideoIdPredecessor: 'S1' }] };
  it('F-06-AC4 turns the reorder of the dropped entry into its removal, keeping the rest of the request', () => {
    expect(moveToRemove(move, 'PL1', 'S2')).toEqual({ playlistId: 'PL1', context: { x: 1 }, actions: [{ action: 'ACTION_REMOVE_VIDEO', setVideoId: 'S2' }] });
  });
  it('F-06-AC4 leaves other requests alone', () => {
    expect(moveToRemove(move, 'PL1', 'S9')).toBeUndefined();
    expect(moveToRemove(move, 'PL2', 'S2')).toBeUndefined();
    expect(moveToRemove({ playlistId: 'PL1', actions: [{ action: 'ACTION_REMOVE_VIDEO', setVideoId: 'S2' }] }, 'PL1', 'S2')).toBeUndefined();
    expect(moveToRemove('nope', 'PL1', 'S2')).toBeUndefined();
  });
});

describe('nextHasList', () => {
  it('F-05-AC13 an empty list: `next` leaves the list out (measured 2026-11-21)', () => {
    expect(nextHasList({ contents: { twoColumnWatchNextResults: { results: {}, autoplay: {} } } })).toBe(false);
    expect(nextHasList({ contents: { twoColumnWatchNextResults: { playlist: { playlist: { contents: [] } } } } })).toBe(true);
    expect(nextHasList(undefined)).toBe(false);
  });
});

describe('the entry playing removed (F-06)', () => {
  const before = [L('a', 'l1'), L('b', 'l2'), L('c', 'l3'), L('d', 'l4')];
  it('F-06-AC3 remembers the entries up to the one playing, if it was removed', () => {
    expect(removedPlaying(before, ['l1', 'l3'], { videoId: 'c' })).toEqual(['l1', 'l2', 'l3']);
    expect(removedPlaying(before, ['l1'], { videoId: 'c' })).toBeUndefined();
    expect(removedPlaying(before, ['l1'], { videoId: 'x' })).toBeUndefined();
  });
  it('F-06-AC3 picks the duplicate nearest the player index', () => {
    const dup = [L('a', 'l1'), L('b', 'l2'), L('a', 'l3')];
    expect(removedPlaying(dup, ['l3'], { videoId: 'a', index: 2 })).toEqual(['l1', 'l2', 'l3']);
    expect(removedPlaying(dup, ['l3'], { videoId: 'a', index: 0 })).toBeUndefined();
  });
  it('F-06-AC3 next: the first entry after it that is left, or one added since', () => {
    expect(nextAfterRemoved([L('b', 'l2'), L('d', 'l4')], ['l1', 'l2', 'l3'])?.setVideoId).toBe('l4');
    expect(nextAfterRemoved([L('b', 'l2')], ['l1', 'l2', 'l3'])).toBeUndefined();
    expect(nextAfterRemoved([L('e', 'n1')], ['l1', 'l2', 'l3', 'l4'])?.setVideoId).toBe('n1');
  });
});

describe('playlistPage (findings F7)', () => {
  it('F-06-AC2 a short list: its own entries, and no next page (the recommendations under it are not the list)', () => {
    const p = playlistPage(smallFirst);
    expect(p.items.map((i) => i.videoId)).toEqual(['dQw4w9WgXcQ', '9bZkp7q19f0']);
    expect(p.items.every((i) => i.setVideoId)).toBe(true);
    expect(p.token).toBeUndefined();
  });

  it('F-06-AC2 over 100 entries: the first 100, and the token of the list\'s own next page', () => {
    const p = playlistPage(bigFirst);
    expect(p.items).toHaveLength(100);
    expect(p.token).toBe('TOKEN3');
  });

  it('F-06-AC2 the list\'s next page: the remaining entries, nothing more to load', () => {
    const p = playlistPage(bigMore);
    expect(p.items).toHaveLength(5);
    expect(p.token).toBeUndefined();
  });

  it('F-06-AC2 the recommendations, if ever fed in, give no entries', () => {
    expect(playlistPage(smallRecommended).items).toEqual([]);
    expect(playlistPage(bigRecommended).items).toEqual([]);
  });

  it('F-06-AC2 105 entries in all, each once', () => {
    const all = [...playlistPage(bigFirst).items, ...playlistPage(bigMore).items];
    expect(new Set(all.map((i) => i.setVideoId)).size).toBe(105);
  });
});

describe('playlistTitle', () => {
  it('F-05-AC7 reads the title from the 2026-11 header and metadata', () => {
    expect(playlistTitle(header)).toBe('YouTube+ e2e list');
    expect(playlistTitle({ header: header.header })).toBe('YouTube+ e2e list');
  });
  it('F-05-AC7 still reads the old playlistHeaderRenderer', () => {
    expect(playlistTitle({ header: { playlistHeaderRenderer: { title: { simpleText: 'Old' } } } })).toBe('Old');
    expect(playlistTitle({ header: { playlistHeaderRenderer: { title: { runs: [{ text: 'A' }, { text: 'B' }] } } } })).toBe('AB');
  });
  it('F-05-AC14 none: a list that is gone', () => {
    expect(playlistTitle({ alerts: [{ alertRenderer: { type: 'ERROR' } }] })).toBeUndefined();
  });
});

describe('loop (F-10)', () => {
  it('F-10-AC4 a wrap is a jump from the last moments back to the first', () => {
    expect(isLoopWrap(99.8, 0.1, 100)).toBe(true);
    expect(isLoopWrap(98.6, 1.4, 100)).toBe(true);
    // Dragged back to the start from earlier on.
    expect(isLoopWrap(80, 0.2, 100)).toBe(false);
    // Moving on normally / a jump into the middle.
    expect(isLoopWrap(0.1, 0.3, 100)).toBe(false);
    expect(isLoopWrap(99.8, 50, 100)).toBe(false);
    expect(isLoopWrap(0, 0, 0)).toBe(false);
  });

  const at = (o: Partial<Parameters<typeof leftCountsAsWatched>[0]>) =>
    leftCountsAsWatched({ currentTime: 50, duration: 100, playlistId: 'PLq', ...o });

  it('F-10-AC4 looped, then another video of the same list: watched', () => {
    expect(at({ loop: true, looped: true, toPlaylistId: 'PLq' })).toBe(true);
    // Loop turned off again before moving on: still looped once.
    expect(at({ loop: false, looped: true, toPlaylistId: 'PLq' })).toBe(true);
  });

  it('F-10-AC4 looped, then somewhere else or the tab closed: not watched', () => {
    expect(at({ loop: true, looped: true, toPlaylistId: 'PLo' })).toBe(false);
    expect(at({ loop: true, looped: true, toPlaylistId: undefined })).toBe(false);
    expect(at({ loop: true, looped: true, playlistId: undefined, toPlaylistId: undefined })).toBe(false);
  });

  it('F-10-AC4 loop on: never watched by the 10 s rule', () => {
    expect(at({ loop: true, currentTime: 95, toPlaylistId: 'PLq' })).toBe(false);
  });

  it('F-10-AC4 loop off: the 10 s rule as before', () => {
    expect(at({ currentTime: 95 })).toBe(true);
    expect(at({ currentTime: 50, toPlaylistId: 'PLq' })).toBe(false);
  });
});

describe('entries moved (F-05-AC13)', () => {
  const items = (...s: string[]) => s.map((x) => ({ videoId: x, setVideoId: `S${x}` }));
  const move = (id: string, after: string) => parseEdit({ playlistId: 'PL', actions: [{ action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId: id, movedSetVideoIdPredecessor: after }] });

  it('F-05-AC13 a read still showing the old order does not count as caught up', () => {
    const e = mergeExpect({ has: ['x'] }, move('Sx', 'Sa'));
    expect(meetsExpect(items('x', 'a'), e)).toBe(false);
    expect(meetsExpect(items('a', 'x'), e)).toBe(true);
    expect(meetsExpect(items('x'), e)).toBe(true); // the other one was removed since
  });

  it('F-05-AC13 moved twice: the last place counts', () => {
    expect(mergeExpect(move('Sx', 'Sa'), move('Sx', 'Sb')).moved).toEqual([{ id: 'Sx', after: 'Sb' }]);
  });
});
