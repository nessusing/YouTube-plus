// Messages between content scripts / options page and the service worker.

import type { DigestMessage } from '@/features/digest/messages';
import type { LogEntry } from './log';
import type { CheckResult } from './selfcheck';

export type Message =
  | { type: 'YouTube+/log'; entries: LogEntry[] }
  | { type: 'YouTube+/log-clear' }
  | { type: 'YouTube+/selfcheck' }
  | { type: 'YouTube+/open-options'; hash?: string }
  /** F-11 full screen: the sender's tab to the front and its window full screen (as F11), or back as it was. */
  | { type: 'YouTube+/window-fullscreen'; on: boolean }
  | { type: 'YouTube+/tldr-status' }
  | { type: 'YouTube+/tldr-resume' }
  | { type: 'YouTube+/tldr-signin' }
  | { type: 'YouTube+/tldr-recheck' }
  /** Danmaku AI placement (F-12): one prompt through the TL;DR queue; answers an AskResult. */
  | { type: 'YouTube+/dm-ask'; videoId: string; prompt: string }
  | DigestMessage;

export type SelfCheckResponse = { results: CheckResult[] };

export function isMessage(m: unknown): m is Message {
  return typeof m === 'object' && m !== null && typeof (m as { type?: unknown }).type === 'string'
    && (m as { type: string }).type.startsWith('YouTube+/');
}
