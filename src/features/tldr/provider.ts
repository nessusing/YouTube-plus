// GeminiWebProvider (F-03): prompt → answer → parse → delete the chat.

import { t } from '@/core/i18n';
import type { Logger } from '@/core/log';
import { GeminiError, type GeminiWebClient } from './client';
import { buildBatchPrompt, buildPrompt, parseBatch, parseSummary } from './protocol';
import type { BatchResult, SummaryInput, SummaryProvider, SummaryResult } from './types';

export const PENDING_DELETES_KEY = 'tldr/pendingDeletes';

export class GeminiWebProvider implements SummaryProvider {
  constructor(private client: GeminiWebClient, private log: Logger) {}

  async summarize(input: SummaryInput): Promise<SummaryResult> {
    let answer;
    try {
      answer = await this.generate(buildPrompt(input));
    } catch (e) {
      return failure(e);
    }
    const r = parseSummary(answer, 'und');
    if (r.kind !== 'ok' || r.data.raw === undefined) return r;
    this.log.warn(`answer for ${input.videoId} is not the expected JSON:\n${r.data.raw}`);
    // F-03-AC15: words only, not even an attempt at JSON, are Gemini declining.
    return r.data.raw.includes('{') ? r : { kind: 'unreadable', reason: t('tldr.refused') };
  }

  /**
   * Several videos in one request. Returns a result for every input: a video
   * the model left out gets a transient error (click to retry); when nothing
   * came out at all, each is to be asked for alone (F-03-AC15).
   */
  async summarizeMany(inputs: SummaryInput[]): Promise<Map<string, BatchResult>> {
    if (inputs.length === 1) return new Map([[inputs[0]!.videoId, await this.summarize(inputs[0]!)]]);
    let answer;
    try {
      answer = await this.generate(buildBatchPrompt(inputs));
    } catch (e) {
      const r = failure(e);
      return new Map(inputs.map((i) => [i.videoId, r]));
    }
    const got = parseBatch(answer, inputs.map((i) => i.videoId), 'und');
    const missing = inputs.filter((i) => !got.has(i.videoId)).map((i) => i.videoId);
    if (missing.length) this.log.warn(`batch of ${inputs.length}: no answer for ${missing.join(', ')}; the whole answer:\n${answer}`);
    const none: BatchResult = got.size ? { kind: 'error', error: { code: 'transient' }, detail: 'missing from the batch answer' } : { kind: 'alone' };
    return new Map(inputs.map((i) => [i.videoId, got.get(i.videoId) ?? none]));
  }

  /**
   * A free-form request (danmaku placement, F-12): the answer's text. The
   * chat is deleted like a summary's. Throws GeminiError.
   */
  ask(prompt: string): Promise<string> {
    return this.generate(prompt);
  }

  /** The answer's text; every chat it took is deleted, answered or not (F-03-AC8). */
  private async generate(prompt: string): Promise<string> {
    let cid: string | undefined;
    try {
      const parsed = await this.client.generate(prompt);
      cid = parsed.cid;
      return parsed.text ?? '';
    } finally {
      for (const id of new Set([...this.client.takeStrays(), ...(cid ? [cid] : [])])) await this.deleteOrQueue(id);
    }
  }

  private async deleteOrQueue(cid: string): Promise<void> {
    try {
      await this.client.deleteConversation(cid);
    } catch (e) {
      this.log.warn(`could not delete conversation, will retry: ${String(e)}`);
      const got = (await browser.storage.local.get(PENDING_DELETES_KEY))[PENDING_DELETES_KEY] as string[] | undefined;
      await browser.storage.local.set({ [PENDING_DELETES_KEY]: [...(got ?? []), cid] });
    }
  }

  /** Retry failed deletes (F-03-AC8); called when the queue is idle. */
  async retryDeletes(): Promise<void> {
    const got = ((await browser.storage.local.get(PENDING_DELETES_KEY))[PENDING_DELETES_KEY] as string[] | undefined) ?? [];
    if (!got.length) return;
    const done = new Set<string>();
    for (const cid of got) {
      try {
        await this.client.deleteConversation(cid);
        done.add(cid);
      } catch {
        // stays on the list
      }
    }
    if (!done.size) return;
    // Read again: a delete that failed meanwhile has added itself.
    const now = ((await browser.storage.local.get(PENDING_DELETES_KEY))[PENDING_DELETES_KEY] as string[] | undefined) ?? [];
    await browser.storage.local.set({ [PENDING_DELETES_KEY]: now.filter((c) => !done.has(c)) });
    this.log.info(`deleted ${done.size} leftover conversation(s)`);
  }
}

function failure(e: unknown): SummaryResult {
  if (e instanceof GeminiError) return { kind: 'error', error: e.error, detail: e.message };
  return { kind: 'error', error: { code: 'transient' }, detail: String(e) };
}
