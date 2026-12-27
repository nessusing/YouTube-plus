// Digest: messages between the YouTube tabs, the report page and the
// service worker, which alone writes the reports (F-27).

import type { DigestOptions, DigestStatus, ListRef, QueueSnapshot, TextMode, VideoInfo, Voice } from './types';

export type DigestOp =
  | { op: 'open' }
  /** `fresh`: look at the sign-in again, not at what was found minutes ago. */
  | { op: 'status'; fresh?: boolean }
  | { op: 'start'; videos: VideoInfo[]; from?: ListRef; options: DigestOptions }
  /** Read the playlist again through a YouTube tab; answers whether there was one. */
  | { op: 'refresh' }
  | { op: 'dequeue'; videoIds: string[]; from: ListRef }
  /** From a YouTube tab: the playlist as it is; `added`: just put in. */
  | { op: 'snapshot'; snapshot: QueueSnapshot; added?: string[] }
  /** From a YouTube tab: which videos wait to be taken off this identity's list. */
  | { op: 'hello'; identity: string }
  | { op: 'removed'; from: ListRef; videoIds: string[] }
  | { op: 'redo'; id: string; mode: TextMode }
  | { op: 'audio'; id: string; voice: Voice }
  | { op: 'unread'; id: string; unread: boolean }
  | { op: 'delete'; id: string }
  | { op: 'undo'; id: string };

export type DigestMessage = { type: 'YouTube+/digest' } & DigestOp;

export interface DigestReplies {
  status: DigestStatus;
  refresh: { tab: boolean; ok: boolean };
  hello: { remove: { listId: string; videoIds: string[] }[] };
}

export const sendDigest = <K extends DigestOp['op']>(m: Extract<DigestOp, { op: K }>) =>
  browser.runtime.sendMessage({ type: 'YouTube+/digest', ...m } as DigestMessage) as Promise<K extends keyof DigestReplies ? DigestReplies[K] : void>;

/** Service worker → a YouTube tab. */
export type DigestTabOp = { op: 'read' } | { op: 'remove'; from: ListRef; videoIds: string[] };
export type DigestTabRequest = { type: 'YouTube+/digest-tab' } & DigestTabOp;
export const isDigestTabRequest = (m: unknown): m is DigestTabRequest => (m as { type?: unknown } | null)?.type === 'YouTube+/digest-tab';

/** A follow-up question (F-27-AC13): the answer comes back in pieces. */
export const ASK_PORT = 'YouTube+/digest-ask';
export interface AskRequest { id: string; q: string; web: boolean }
export type AskReply = { text: string } | { done: true } | { error: string };
