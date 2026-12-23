// GeminiWebProvider: results per video, and the chat deleted afterwards (F-03-AC8).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/core/i18n';
import { GeminiError, type GeminiWebClient } from '@/features/tldr/client';
import { GeminiWebProvider, PENDING_DELETES_KEY } from '@/features/tldr/provider';

const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const client = { generate: vi.fn(), deleteConversation: vi.fn(async () => {}), takeStrays: vi.fn((): string[] => []) };
const provider = new GeminiWebProvider(client as unknown as GeminiWebClient, log);
const input = (videoId: string) => ({ videoId, title: 't', titleCheck: false });
const pending = async () => (await fakeBrowser.storage.local.get(PENDING_DELETES_KEY))[PENDING_DELETES_KEY];

beforeEach(() => {
  fakeBrowser.reset();
  client.generate.mockReset();
  client.deleteConversation.mockReset().mockResolvedValue(undefined);
  client.takeStrays.mockReset().mockReturnValue([]);
});

describe('summaries', () => {
  it('F-03-AC8 the chat is deleted once the answer is in', async () => {
    client.generate.mockResolvedValue({ text: '{"status":"ok","points":["a"]}', cid: 'c_1' });
    await expect(provider.summarize(input('aaaaaaaaaaa'))).resolves.toMatchObject({ kind: 'ok' });
    expect(client.deleteConversation).toHaveBeenCalledWith('c_1');
  });

  it('F-03-AC9 a video left out of a batch answer gets an error of its own', async () => {
    client.generate.mockResolvedValue({ text: '[{"id":"aaaaaaaaaaa","status":"ok","points":["a"]}]', cid: 'c_1' });
    const out = await provider.summarizeMany([input('aaaaaaaaaaa'), input('bbbbbbbbbbb')]);
    expect(out.get('aaaaaaaaaaa')).toMatchObject({ kind: 'ok' });
    expect(out.get('bbbbbbbbbbb')).toMatchObject({ kind: 'error', error: { code: 'transient' } });
  });

  it('F-03-AC10 a failed request gives every video of the batch that error', async () => {
    client.generate.mockRejectedValue(new GeminiError({ code: 'quota' }, 'used up'));
    const out = await provider.summarizeMany([input('aaaaaaaaaaa'), input('bbbbbbbbbbb')]);
    expect([...out.values()]).toEqual([
      { kind: 'error', error: { code: 'quota' }, detail: 'used up' },
      { kind: 'error', error: { code: 'quota' }, detail: 'used up' },
    ]);
  });
});

describe('deleting failed', () => {
  const failing = () => client.deleteConversation.mockRejectedValue(new Error('offline'));

  it('F-03-AC8 remembered and tried again later', async () => {
    client.generate.mockResolvedValue({ text: 'x', cid: 'c_1' });
    failing();
    await provider.ask('p');
    expect(await pending()).toEqual(['c_1']);
    await provider.retryDeletes();
    expect(await pending()).toEqual(['c_1']);
    client.deleteConversation.mockResolvedValue(undefined);
    await provider.retryDeletes();
    expect(await pending()).toEqual([]);
  });

  it('F-03-AC8 one that fails while the retry is running is not forgotten', async () => {
    await fakeBrowser.storage.local.set({ [PENDING_DELETES_KEY]: ['c_old'] });
    client.generate.mockResolvedValue({ text: 'x', cid: 'c_new' });
    client.deleteConversation.mockImplementation(async (...a: unknown[]) => {
      if (a[0] === 'c_new') throw new Error('offline');
      await provider.ask('p'); // another request finishes meanwhile
    });
    await provider.retryDeletes();
    expect(await pending()).toEqual(['c_new']);
  });
});

describe('chats that gave no answer', () => {
  it('F-03-AC8 are deleted too, whether another try answered or not', async () => {
    client.takeStrays.mockReturnValueOnce(['c_empty']).mockReturnValueOnce(['c_lost']);
    client.generate.mockResolvedValueOnce({ text: '{"status":"ok","points":["a"]}', cid: 'c_1' }).mockRejectedValueOnce(new GeminiError({ code: 'protocol' }, 'no answer text'));
    await provider.summarize(input('aaaaaaaaaaa'));
    await expect(provider.summarize(input('aaaaaaaaaaa'))).resolves.toMatchObject({ kind: 'error', error: { code: 'protocol' } });
    expect(client.deleteConversation.mock.calls.flat()).toEqual(['c_empty', 'c_1', 'c_lost']);
  });
});

describe('answers that are not the expected JSON', () => {
  const two = [input('aaaaaaaaaaa'), input('bbbbbbbbbbb')];
  const no = { text: 'I am having a hard time fulfilling your request.' };

  it('F-03-AC15 nothing came out of a batch: each video is to be asked for alone', async () => {
    client.generate.mockResolvedValue(no);
    const out = await provider.summarizeMany(two);
    expect([...out.values()]).toEqual([{ kind: 'alone' }, { kind: 'alone' }]);
    expect(client.generate).toHaveBeenCalledTimes(1);
  });

  it('F-03-AC15 a batch with some results is not split', async () => {
    client.generate.mockResolvedValue({ text: '[{"id":"aaaaaaaaaaa","status":"ok","points":["a"]}]' });
    expect((await provider.summarizeMany(two)).get('bbbbbbbbbbb')).toMatchObject({ kind: 'error', error: { code: 'transient' } });
  });

  it('F-03-AC15 F-03-AC5 a single video: words only are a refusal, broken JSON is shown as it is', async () => {
    client.generate.mockResolvedValue(no);
    expect((await provider.summarizeMany([two[0]!])).get('aaaaaaaaaaa')).toEqual({ kind: 'unreadable', reason: t('tldr.refused') });
    client.generate.mockResolvedValue({ text: '{"status":"ok","points":["a' });
    await expect(provider.summarize(two[0]!)).resolves.toMatchObject({ kind: 'ok', data: { raw: '{"status":"ok","points":["a' } });
  });

  it('F-03-AC5 the whole answer is logged when a video has no result', async () => {
    client.generate.mockResolvedValue({ text: `[{"id":"aaaaaaaaaaa","status":"ok","points":["a"]}] ${'x'.repeat(2000)} END` });
    await provider.summarizeMany(two);
    expect(log.warn.mock.calls.flat().join(' ')).toContain('END');
    log.warn.mockClear();
    client.generate.mockResolvedValue({ text: `not json ${'y'.repeat(2000)} END2` });
    await provider.summarize(two[0]!);
    expect(log.warn.mock.calls.flat().join(' ')).toContain('END2');
  });
});
