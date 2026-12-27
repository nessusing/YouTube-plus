import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotebookClient } from '@/features/digest/client';
import { frame, NOTEBOOK, SOURCE, sourceRow } from './helpers';

const HOME = '"SNlM0e":"at-1","cfb2h":"bl-1","FdrFJe":"sid-1"';
type Call = { url: string; init?: RequestInit };
let calls: Call[];
let answer: (c: Call) => Response | Promise<Response>;

beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const c = { url: String(url), init };
    calls.push(c);
    return init?.method === 'POST' ? answer(c) : new Response(HOME);
  }));
});
afterEach(() => vi.unstubAllGlobals());

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code: string }) => e.code);
const chunks = (...parts: string[]) => new Response(new ReadableStream({
  start(c) {
    for (const p of parts) c.enqueue(new TextEncoder().encode(p));
    c.close();
  },
}));

describe('NotebookClient', () => {
  it('F-27-AC6 creates a notebook as the chosen account; the home page is read once for several calls', async () => {
    answer = () => new Response(frame('CCqFvf', ['t', null, NOTEBOOK]));
    const c = new NotebookClient(() => 2);
    expect(await c.createNotebook('A talk')).toBe(NOTEBOOK);
    await c.createNotebook('Another');
    expect(calls.filter((x) => x.init?.method !== 'POST')).toHaveLength(1);
    const q = new URL(calls.at(-1)!.url).searchParams;
    expect([q.get('authuser'), q.get('bl'), q.get('f.sid'), q.get('rpcids')]).toEqual(['2', 'bl-1', 'sid-1', 'CCqFvf']);
  });

  it('F-27-AC16 no token, or a redirect to the sign-in page: not signed in; offline is not that', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>')));
    expect(await code(new NotebookClient(() => 0).tokens())).toBe('auth');
    vi.stubGlobal('fetch', vi.fn(async (_u: string, i?: RequestInit) => {
      if (i?.redirect === 'manual') return { type: 'opaqueredirect' };
      throw new TypeError('Failed to fetch');
    }));
    expect(await code(new NotebookClient(() => 0).tokens())).toBe('auth');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await code(new NotebookClient(() => 0).tokens())).toBe('transient');
  });

  it('F-27-AC6 expired tokens are read again and the refused call sent once more', async () => {
    let n = 0;
    answer = () => (n++ ? new Response(frame('CCqFvf', ['t', null, NOTEBOOK])) : new Response('', { status: 400 }));
    expect(await new NotebookClient(() => 0).createNotebook('x')).toBe(NOTEBOOK);
    n = -5;
    answer = () => new Response('', { status: 401 });
    expect(await code(new NotebookClient(() => 0).createNotebook('x'))).toBe('auth');
  });

  it('F-27-AC21 a reply that does not say whether it was submitted is told apart from a refusal', async () => {
    const make = () => new NotebookClient(() => 0).makeAudio(NOTEBOOK, SOURCE, 'brief', 'en').then(() => 'ok', (e: { code: string; unsure: boolean }) => [e.code, e.unsure]);
    answer = () => { throw new TypeError('Failed to fetch'); };
    expect(await make()).toEqual(['transient', true]);
    answer = () => new Response('', { status: 502 });
    expect(await make()).toEqual(['transient', true]);
    answer = () => new Response('cut off');
    expect(await make()).toEqual(['protocol', true]);
    answer = () => new Response(frame('R7cb6c', []));
    expect(await make()).toEqual(['protocol', true]);
    answer = () => new Response('', { status: 429 });
    expect(await make()).toEqual(['blocked', false]);
    answer = () => new Response(`${JSON.stringify([['wrb.fr', 'R7cb6c', null, null, null, [8]]])}\n`);
    expect(await make()).toEqual(['quota', false]);
  });

  it('F-27-AC7 a video Notebook refuses is told apart from running out of usage', async () => {
    const c = new NotebookClient(() => 0);
    answer = () => new Response(frame('izAoDd', undefined, 3));
    expect(await code(c.addVideo(NOTEBOOK, 'aaaaaaaaaaa'))).toBe('source');
    answer = () => new Response(frame('izAoDd', undefined, 8));
    expect(await code(c.addVideo(NOTEBOOK, 'aaaaaaaaaaa'))).toBe('quota');
    answer = () => new Response(frame('izAoDd', [[sourceRow()]]));
    expect((await c.addVideo(NOTEBOOK, 'aaaaaaaaaaa')).id).toBe(SOURCE);
  });

  it('F-27-AC13 the answer arrives in pieces, cut anywhere', async () => {
    const all = ['Trams', 'Trams are', 'Trams are back.'].map((t) => frame(null, [[t]])).join('');
    answer = () => chunks(all.slice(0, 40), all.slice(40, 170), all.slice(170));
    const seen: string[] = [];
    expect(await new NotebookClient(() => 0).chat(NOTEBOOK, SOURCE, 'q', (t) => seen.push(t))).toBe('Trams are back.');
    expect(seen).toEqual(['Trams', 'Trams are', 'Trams are back.']);
  });

  it('F-27-AC13 a chat that only fails says why', async () => {
    answer = () => chunks(frame(null, undefined, 8));
    expect(await code(new NotebookClient(() => 0).chat(NOTEBOOK, SOURCE, 'q'))).toBe('quota');
  });

  it('F-27-AC20 the Web switch is set on the notebook: 1 on, 2 off', async () => {
    answer = () => new Response(frame('wT2zQ', []));
    const c = new NotebookClient(() => 0);
    const states: unknown[] = [];
    for (const on of [false, true]) {
      await c.setWeb(NOTEBOOK, on);
      const [[[id, params]]] = JSON.parse((calls.at(-1)!.init!.body as URLSearchParams).get('f.req')!);
      const [[name, ...state]] = JSON.parse(params);
      expect(id).toBe('wT2zQ');
      expect(name).toMatch(new RegExp(`^notebooks/${NOTEBOOK}/toolsetPreferences/[0-9a-f-]{36}$`));
      states.push(state);
    }
    expect(states).toEqual([[2, 1], [1, 2]]);
  });

  it('F-27-AC14 a notebook already gone counts as deleted', async () => {
    const c = new NotebookClient(() => 0);
    answer = () => new Response(frame('WWINqb', undefined, 5));
    expect(await code(c.removeNotebook(NOTEBOOK))).toBe('ok');
    answer = () => new Response(frame('WWINqb', undefined, 13));
    expect(await code(c.removeNotebook(NOTEBOOK))).toBe('transient');
  });
});
