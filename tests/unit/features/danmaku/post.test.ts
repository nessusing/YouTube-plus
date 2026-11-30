import { describe, expect, it } from 'vitest';
import { composeText, ownComment, previewComment, parseComposer, parseCreated, PostError, postWaitMs, recentPosts } from '@/features/danmaku/post';

/** A first comments page whose header has the simplebox as measured 2026-11-28 (research/2026-11-28-发评论接口实测.md). */
function firstPage(box: 'signed-in' | 'signed-out' | 'none') {
  const simplebox =
    box === 'signed-in'
      ? {
          submitButton: { buttonRenderer: { serviceEndpoint: { commandMetadata: { webCommandMetadata: { sendPost: true, apiUrl: '/youtubei/v1/comment/create_comment' } }, createCommentEndpoint: { createCommentParams: 'PARAMS%3D%3D' } } } },
          authorThumbnail: { thumbnails: [{ url: 'https://example.invalid/s48.jpg', width: 48 }, { url: 'https://example.invalid/s88.jpg', width: 88 }] },
        }
      : { prepareAccountEndpoint: { signInEndpoint: {} }, authorThumbnail: { thumbnails: [{ url: 'https://example.invalid/default.jpg' }] } };
  const header = { commentsHeaderRenderer: { countText: { runs: [{ text: '12' }] }, ...(box === 'none' ? {} : { createRenderer: { commentSimpleboxRenderer: simplebox } }) } };
  return { onResponseReceivedEndpoints: [{ reloadContinuationItemsCommand: { continuationItems: [header] } }] };
}

describe('composeText', () => {
  it.each([
    [155, '这里太绝了', '2:35 这里太绝了'],
    [5.9, 'hi', '0:05 hi'],
    [3723, 'long one', '1:02:03 long one'],
    [0, '  trimmed  ', '0:00 trimmed'],
  ])('F-21-AC2 %d s + %j → %j', (sec, text, out) => expect(composeText(sec, text)).toBe(out));
});

describe('parseComposer', () => {
  it('F-21-AC1 takes the create-comment params and own avatar from a signed-in first page', () => {
    expect(parseComposer(firstPage('signed-in'))).toEqual({ params: 'PARAMS%3D%3D', avatar: 'https://example.invalid/s48.jpg' });
  });
  it('F-21-AC8 is signed-out when the simplebox only offers to sign in', () => {
    expect(parseComposer(firstPage('signed-out'))).toEqual({ blocked: 'signed-out' });
  });
  it('F-21-AC8 is comments-off when there is no simplebox at all', () => {
    expect(parseComposer(firstPage('none'))).toEqual({ blocked: 'comments-off' });
    expect(parseComposer({})).toEqual({ blocked: 'comments-off' });
  });
});

describe('parseCreated', () => {
  it('F-21-AC1 reads the new comment id when the response has its entity', () => {
    const j = { actionResult: { status: 'STATUS_SUCCEEDED' }, frameworkUpdates: { entityBatchUpdate: { mutations: [{ payload: { commentEntityPayload: { properties: { commentId: 'Ugx123' } } } }] } } };
    expect(parseCreated(j)).toEqual({ id: 'Ugx123' });
  });
  it('F-21-AC1 also reads it from an old-style createCommentAction', () => {
    const j = { actions: [{ createCommentAction: { contents: { commentThreadRenderer: { comment: { commentRenderer: { commentId: 'Ugx456' } } } } } }] };
    expect(parseCreated(j)).toEqual({ id: 'Ugx456' });
  });
  it('F-21-AC1 succeeds without an id when the response says nothing either way', () => {
    expect(parseCreated({ responseContext: {} })).toEqual({});
  });
  it('F-21-AC9 throws a PostError with YouTube’s message when the status is not a success', () => {
    const j = { actionResult: { status: 'STATUS_FAILED', feedback: [{ message: { runs: [{ text: 'Comment failed to post.' }] } }] } };
    expect(() => parseCreated(j)).toThrow(PostError);
    expect(() => parseCreated(j)).toThrow('Comment failed to post.');
  });
  it('F-21-AC9 throws a PostError on an error message response', () => {
    const j = { actions: [{ addToToastAction: { item: { notificationActionRenderer: { responseText: { simpleText: 'Something went wrong' } } } } }], actionResult: { status: 'STATUS_FAILED' } };
    expect(() => parseCreated(j)).toThrow('Something went wrong');
  });
});

describe('ownComment', () => {
  it('F-21-AC3 is our own, timestamped at the moment, with what YouTube told us', () => {
    const c = ownComment({ sec: 155.7, body: ' 这里太绝了 ', id: 'Ugx1', author: '@me', avatar: 'https://example.invalid/a.jpg' });
    expect(c).toMatchObject({ id: 'Ugx1', text: '2:35 这里太绝了', author: '@me', avatar: 'https://example.invalid/a.jpg', mine: true, likes: 0, hasLink: false });
    expect(c.stamps).toEqual([{ sec: 155, start: 0, len: 4 }]);
  });
  it('F-21-AC3 gets an id of its own when YouTube gave none', () => {
    expect(ownComment({ sec: 5, body: 'hi', now: 42 }).id).toBe('mine-42');
  });
});

describe('without a timestamp', () => {
  it('F-21-AC10 posts only what was typed', () => expect(composeText(undefined, ' 好看 ')).toBe('好看'));
  it('F-21-AC11 the preview is our own, at the moment it went out, its text without a time', () => {
    const c = previewComment({ sec: 155.7, body: ' 好看 ', id: 'Ugx2' });
    expect(c).toMatchObject({ id: 'Ugx2', text: '好看', mine: true });
    expect(c.stamps).toEqual([{ sec: 155, start: 0, len: 0 }]);
  });
});

describe('postWaitMs', () => {
  const NOW = 1_000_000;
  it('F-21-AC4 lets two a minute through by default', () => {
    expect(postWaitMs([], NOW, 2)).toBe(0);
    expect(postWaitMs([NOW - 10_000], NOW, 2)).toBe(0);
  });
  it('F-21-AC4 a third waits until the older one is a minute old', () => {
    expect(postWaitMs([NOW - 10_000, NOW - 40_000], NOW, 2)).toBe(20_000);
    expect(postWaitMs([NOW - 10_000, NOW - 40_000, NOW - 90_000], NOW, 2)).toBe(20_000);
  });
  it('F-21-AC4 follows the setting', () => {
    expect(postWaitMs([NOW - 10_000, NOW - 40_000], NOW, 3)).toBe(0);
    expect(postWaitMs([NOW - 10_000], NOW, 1)).toBe(50_000);
  });
  it('F-21-AC4 forgets sends older than a minute', () => {
    expect(recentPosts([NOW - 61_000, NOW - 5_000], NOW)).toEqual([NOW - 5_000]);
  });
});
