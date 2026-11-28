import { describe, expect, it } from 'vitest';
import { composeText, parseComposer, parseCreated, PostError } from '@/features/danmaku/post';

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
