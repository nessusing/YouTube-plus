import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '@/core/i18n';
import { digestChecks } from '@/features/digest/checks';
import { NotebookError } from '@/features/digest/types';

const client = (over = {}) => ({ tokens: vi.fn(async () => ({ at: '', bl: '', sid: '' })), countNotebooks: vi.fn(async () => 7), quota: vi.fn(async () => undefined), ...over });
const run = async (c: ReturnType<typeof client>) => {
  const out = [];
  for (const k of digestChecks(c)) out.push(await k.run());
  return out;
};

describe('Digest later self-checks', () => {
  beforeEach(() => setLang('en'));

  it('F-27-AC17 signed in and usage readable; no meter is only a warning', async () => {
    const quota = vi.fn(async () => ({ left: 86.2, cost: {}, can: { chat: true, report: true, audio: true } }));
    expect(await run(client({ quota }))).toEqual([{ status: 'pass', detail: '7 notebooks' }, { status: 'pass', detail: '86% usage left' }]);
    expect((await run(client()))[1]!.status).toBe('warn');
  });

  it('F-27-AC17 signed out: says so and skips the rest', async () => {
    const tokens = vi.fn(async () => { throw new NotebookError('auth', 'x'); });
    expect(await run(client({ tokens }))).toEqual([{ status: 'fail', detail: 'Not signed in to Gemini Notebook' }, expect.objectContaining({ status: 'skip' })]);
  });
});
