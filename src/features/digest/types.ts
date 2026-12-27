// Digest (F-27): videos saved for later, each turned into a report (and
// audio) by Gemini Notebook.

/** chat: Notebook's chat writes it, short; report: its Reports feature, asked for detail (D-056). */
export type TextMode = 'chat' | 'report';
/** brief: one speaker, about 1–2 min; dialogue: two hosts, the short length. */
export type Voice = 'brief' | 'dialogue';

export interface DigestOptions { text: TextMode; audio: boolean; voice: Voice }

export interface VideoInfo { videoId: string; title: string; channel?: string; length?: string }

/**
 * auth: not signed in to Notebook. quota: out of usage. source: Notebook cannot
 * read this video. gone: the notebook no longer exists. The rest as in F-03.
 */
export type FailCode = 'auth' | 'quota' | 'blocked' | 'source' | 'gone' | 'protocol' | 'transient';
export interface Fail { code: FailCode; detail?: string }

export class NotebookError extends Error {
  constructor(public code: FailCode, message: string) {
    super(message);
  }
}

export interface Digest {
  /** Whether the report is enough or the video is worth watching; undefined when the text did not say. */
  enough?: boolean;
  verdict?: string;
  lead?: string;
  /** Markdown. */
  body: string;
  questions: string[];
}

export interface WebSource { title: string; url: string }
/** sources: web pages Notebook found that the answer itself does not link to (F-27-AC20). */
export interface Turn { q: string; a: string; sources?: WebSource[] }

export interface AudioInfo {
  state: 'making' | 'ready' | 'error';
  voice: Voice;
  at: number;
  artifactId?: string;
  seconds?: number;
  bytes?: number;
  error?: FailCode;
}

/** The playlist a video came from: one per YouTube channel. */
export interface ListRef { identity: string; listId: string }

export interface Report extends VideoInfo {
  id: string;
  createdAt: number;
  /** What is being done now; done: the text is there. */
  stage: 'notebook' | 'source' | 'text' | 'done';
  mode: TextMode;
  /** Audio asked for along with the text. */
  wantAudio?: Voice;
  from?: ListRef;
  /** Only while something is being made or asked: gone afterwards (F-27-AC18). */
  notebookId?: string;
  sourceId?: string;
  /** A notebook is being created: after a restart it may exist without its ID here. */
  creating?: boolean;
  /** The notebook has read the video. */
  nbReady?: boolean;
  /** Its conversation already knows the report. */
  primed?: boolean;
  /** Its Web switch, as last set (F-27-AC20). */
  web?: boolean;
  /** Kept until then for the next question. */
  idleUntil?: number;
  /** The Reports artifact being written (mode report). */
  artifactId?: string;
  digest?: Digest;
  lang?: string;
  unread: boolean;
  /** The text is being written again, in this mode. */
  redo?: TextMode;
  redoError?: FailCode;
  audio?: AudioInfo;
  chat: Turn[];
  /** Deleted, undo still possible. */
  deletedAt?: number;
}

/** The playlist as last read. */
export interface QueueSnapshot extends ListRef { items: VideoInfo[]; at: number }

export interface Quota {
  /** Percent left in the window that limits now, and when it resets (ms). */
  left: number;
  resetAt?: number;
  /** Percent of the 5-hour window each action is expected to take. */
  cost: { chat?: number; report?: number; audio?: number };
  can: { chat: boolean; report: boolean; audio: boolean };
}

export interface DigestStatus {
  signedIn: boolean;
  error?: FailCode;
  quota?: Quota;
  notebooks?: number;
}

/** Free accounts hold this many notebooks. */
export const NOTEBOOK_LIMIT = 100;
export const NOTEBOOK_WARN_AT = 90;

export const REPORT_PREFIX = 'digest/report/';
export const QUEUE_KEY = 'digest/queue';
export const STATE_KEY = 'digest/state';
/** sync: the playlist of each identity. */
export const LIST_PREFIX = 'digest/list/';

/** Videos that could not be done, and why; they stay in the queue (F-27-AC7). */
export type FailedMap = Record<string, Fail & { at: number }>;
