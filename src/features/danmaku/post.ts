// Posting a danmaku as a public YouTube comment (F-21). Shapes measured
// 2026-11-28, see docs/research/2026-11-28-发评论接口实测.md. The response of a
// real post has not been seen yet, so parseCreated reads it loosely.

import type { Comment } from './comments';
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

/** F-21-AC2: the comment starts with the moment, which YouTube turns into a link. F-21-AC10: without one, it is just what was typed. */
export function composeText(sec: number | undefined, body: string): string {
  return sec === undefined ? body.trim() : `${clock(sec)} ${body.trim()}`;
}

/** F-21-AC3: what we show and cache for a danmaku we just posted, before YouTube has it to read back. */
export function ownComment(o: { sec: number; body: string; id?: string; author?: string; avatar?: string; now?: number }): Comment {
  const stamp = clock(o.sec);
  return {
    id: o.id ?? `mine-${o.now ?? Date.now()}`,
    text: composeText(o.sec, o.body),
    author: o.author ?? '',
    likes: 0, replies: 0, ageDays: 0,
    stamps: [{ sec: Math.max(0, Math.floor(o.sec)), start: 0, len: stamp.length }],
    images: [],
    hasLink: false,
    ...(o.avatar ? { avatar: o.avatar } : {}),
    mine: true,
  };
}

/**
 * F-21-AC11: what we show of a danmaku posted without a moment, once, at
 * `sec`. It is placed like a timestamped one, but its text carries no time.
 */
export function previewComment(o: Parameters<typeof ownComment>[0]): Comment {
  return { ...ownComment(o), text: composeText(undefined, o.body), stamps: [{ sec: Math.max(0, Math.floor(o.sec)), start: 0, len: 0 }] };
}

const MINUTE_MS = 60_000;

/** F-21-AC4: the send times still inside the last minute. */
export const recentPosts = (sent: number[], now: number): number[] => sent.filter((t) => t > now - MINUTE_MS && t <= now);

/** F-21-AC4: how long until another one may go (0: now), with at most `perMinute` a minute. */
export function postWaitMs(sent: number[], now: number, perMinute: number): number {
  const recent = recentPosts(sent, now).sort((a, b) => a - b);
  if (recent.length < Math.max(1, perMinute)) return 0;
  return recent[recent.length - Math.max(1, perMinute)]! + MINUTE_MS - now;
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

/** The `comment/create_comment` response: the new comment's id (and author) when it says; throws PostError on a failure status. */
export function parseCreated(j: unknown): { id?: string; author?: string } {
  const status = str(at(j, 'actionResult', 'status'));
  if (status && status !== 'STATUS_SUCCEEDED') {
    const msg = [...find(at(j, 'actionResult', 'feedback'), 'message'), ...find(at(j, 'actions'), 'responseText')].map(text).find(Boolean);
    throw new PostError(msg || status);
  }
  const id = [...find(at(j, 'frameworkUpdates'), 'commentEntityPayload').map((e) => at(e, 'properties', 'commentId')), ...find(at(j, 'actions'), 'commentRenderer').map((c) => at(c, 'commentId'))]
    .map(str)
    .find(Boolean);
  const author = [...find(at(j, 'frameworkUpdates'), 'commentEntityPayload').map((e) => at(e, 'author', 'displayName')), ...find(at(j, 'actions'), 'commentRenderer').map((c) => text(at(c, 'authorText')))]
    .map(str)
    .find(Boolean);
  return { ...(id ? { id } : {}), ...(author ? { author } : {}) };
}
