// Posting a danmaku as a public YouTube comment (F-21). Shapes measured
// 2026-11-28, see docs/research/2026-11-28-发评论接口实测.md. The response of a
// real post has not been seen yet, so parseCreated reads it loosely.

import { clock } from './preview';

/** Can this video take a comment from us, and with what. */
export type Composer =
  | { params: string; avatar?: string }
  | { blocked: 'signed-out' | 'comments-off' };

export class PostError extends Error {}

type J = Record<string, unknown>;
const obj = (v: unknown): J | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
function at(v: unknown, ...keys: string[]): unknown {
  let cur = v;
  for (const k of keys) cur = obj(cur)?.[k];
  return cur;
}
function find(o: unknown, key: string, out: unknown[] = []): unknown[] {
  if (o && typeof o === 'object') {
    const r = o as J;
    if (key in r) out.push(r[key]);
    for (const v of Object.values(r)) find(v, key, out);
  }
  return out;
}
const text = (t: unknown): string => str(at(t, 'simpleText')) || arr(at(t, 'runs')).map((r) => str(at(r, 'text'))).join('');

/** F-21-AC2: the comment starts with the moment, which YouTube turns into a link. */
export function composeText(sec: number, body: string): string {
  return `${clock(sec)} ${body.trim()}`;
}

/** From the first comments page (a `next` call with the comments token). */
export function parseComposer(j: unknown): Composer {
  const box = obj(find(at(j, 'onResponseReceivedEndpoints'), 'commentSimpleboxRenderer')[0]);
  if (!box) return { blocked: 'comments-off' };
  const params = str(at(box, 'submitButton', 'buttonRenderer', 'serviceEndpoint', 'createCommentEndpoint', 'createCommentParams'));
  if (!params) return { blocked: 'signed-out' };
  const avatar = str(at(arr(at(box, 'authorThumbnail', 'thumbnails'))[0], 'url'));
  return avatar ? { params, avatar } : { params };
}

/** The `comment/create_comment` response: the new comment's id when it says; throws PostError on a failure status. */
export function parseCreated(j: unknown): { id?: string } {
  const status = str(at(j, 'actionResult', 'status'));
  if (status && status !== 'STATUS_SUCCEEDED') {
    const msg = [...find(at(j, 'actionResult', 'feedback'), 'message'), ...find(at(j, 'actions'), 'responseText')].map(text).find(Boolean);
    throw new PostError(msg || status);
  }
  const id = [...find(at(j, 'frameworkUpdates'), 'commentEntityPayload').map((e) => at(e, 'properties', 'commentId')), ...find(at(j, 'actions'), 'commentRenderer').map((c) => at(c, 'commentId'))]
    .map(str)
    .find(Boolean);
  return id ? { id } : {};
}
