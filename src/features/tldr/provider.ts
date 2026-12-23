// GeminiWebProvider (F-03): prompt → answer → parse → delete the chat.

import { t } from '@/core/i18n';
import type { Logger } from '@/core/log';
import { GeminiError, type GeminiWebClient } from './client';
import { nextSpacing } from './jobs';
import { buildBatchPrompt, buildPrompt, parseBatch, parseSummary } from './protocol';
import type { SummaryInput, SummaryProvider, SummaryResult } from './types';

export const PENDING_DELETES_KEY = 'tldr/pendingDeletes';

const spacing = () => new Promise<void>((r) => setTimeout(r, nextSpacing()));

export class GeminiWebProvider implements SummaryProvider {
  constructor(private client: GeminiWebClient, private log: Logger, private pause = spacing) {}

  async summarize(input: SummaryInput): Promise<SummaryResult> {
    let parsed;
    try {
      parsed = await this.client.generate(buildPrompt(input));
    } catch (e) {
      if (e instanceof GeminiError) return { kind: 'error', error: e.error, detail: e.message };
      return { kind: 'error', error: { code: 'transient' }, detail: String(e) };
    }
    if (parsed.cid) await this.deleteOrQueue(parsed.cid);
    const r = parseSummary(parsed.text ?? '', 'und');
    if (r.kind === 'ok' && r.data.raw !== undefined) this.log.warn(`answer for ${input.videoId} is not the expected JSON:\n${r.data.raw}`);
    return r;
  }

  /**
   * Several videos in one request. Returns a result for every input; a video
   * the model left out gets a transient error (click to retry).
   */
  async summarizeMany(inputs: SummaryInput[], onExtraRequest: () => Promise<void> = async () => {}): Promise<Map<string, SummaryResult>> {
    const out = new Map<string, SummaryResult>();
    if (inputs.length === 1) {
      out.set(inputs[0]!.videoId, await this.summarize(inputs[0]!));
      return out;
    }
    let parsed;
    try {
      parsed = await this.client.generate(buildBatchPrompt(inputs));
    } catch (e) {
      const r: SummaryResult = e instanceof GeminiError
        ? { kind: 'error', error: e.error, detail: e.message }
        : { kind: 'error', error: { code: 'transient' }, detail: String(e) };
      for (const i of inputs) out.set(i.videoId, r);
      return out;
    }
    if (parsed.cid) await this.deleteOrQueue(parsed.cid);
    const got = parseBatch(parsed.text ?? '', inputs.map((i) => i.videoId), 'und');
    const missing = inputs.filter((i) => !got.has(i.videoId)).map((i) => i.videoId);
    if (missing.length) this.log.warn(`batch of ${inputs.length}: no answer for ${missing.join(', ')}; the whole answer:\n${parsed.text ?? ''}`);
    if (!got.size) return this.oneByOne(inputs, onExtraRequest);
    for (const i of inputs) {
      out.set(i.videoId, got.get(i.videoId) ?? { kind: 'error', error: { code: 'transient' }, detail: 'missing from the batch answer' });
    }
    return out;
  }

  /** F-03-AC15: one refused video takes its whole batch down, so ask for each alone. */
  private async oneByOne(inputs: SummaryInput[], onRequest: () => Promise<void>): Promise<Map<string, SummaryResult>> {
    const out = new Map<string, SummaryResult>();
    let stop: SummaryResult | undefined;
    for (const i of inputs) {
      if (!stop) {
        await this.pause();
        await onRequest();
        const r = await this.summarize(i);
        if (r.kind === 'error' && r.error.code !== 'transient') stop = r;
        else {
          const refused = r.kind === 'ok' && r.data.raw !== undefined && !r.data.raw.includes('{');
          out.set(i.videoId, refused ? { kind: 'unreadable', reason: t('tldr.refused') } : r);
          continue;
        }
      }
      out.set(i.videoId, stop);
    }
    return out;
  }

  /**
   * A free-form request (danmaku placement, F-12): the answer's text. The
   * chat is deleted like a summary's. Throws GeminiError.
   */
  async ask(prompt: string): Promise<string> {
    const parsed = await this.client.generate(prompt);
    if (parsed.cid) await this.deleteOrQueue(parsed.cid);
    return parsed.text ?? '';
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
