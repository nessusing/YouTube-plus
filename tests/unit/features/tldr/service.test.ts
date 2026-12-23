// TL;DR service (background) with a fake browser and a stubbed Gemini client:
// what each tab's icons are told.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { withDefaults } from '@/core/settings';
import { GeminiError } from '@/features/tldr/client';
import { TldrService } from '@/features/tldr/service';

const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

/** A tab's port: what it was sent, and a way to send to the service. */
function port() {
  const out: { videoId: string; badge: { state: string } }[] = [];
  let onMsg: (m: unknown) => void = () => {};
  const p = {
    name: 'tldr',
    onMessage: { addListener: (f: (m: unknown) => void) => { onMsg = f; } },
    onDisconnect: { addListener: () => {} },
    postMessage: (m: never) => out.push(m),
  };
  return { p, out, send: (m: unknown) => onMsg(m), last: (id: string) => out.filter((m) => m.videoId === id).at(-1)?.badge.state };
}

function service() {
  const s = withDefaults(undefined);
  s.tldr.prefetch = false;
  const svc = new TldrService(() => s, log);
  const summarize = vi.spyOn(svc.provider, 'summarizeMany').mockResolvedValue(new Map());
  const tab = port();
  svc.attach(tab.p as never);
  return { svc, tab, summarize, s };
}

const want = (id: string) => ({ type: 'want', items: [{ videoId: id, title: 'x', visible: true }] });
const auth = () => new GeminiError({ code: 'auth' }, 'no SAPISID');

describe('TL;DR service', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.useRealTimers());

  it('F-03-AC11 a cached summary is shown at once, without queueing', async () => {
    const now = Date.now();
    await fakeBrowser.storage.local.set({ 'tldr/cache/orig:jNQXAC9IVRw': { kind: 'ok', t: now, used: now, data: { lang: 'en', points: ['p1'] } } });
    const { tab } = service();
    tab.send(want('jNQXAC9IVRw'));
    await vi.waitFor(() => expect(tab.last('jNQXAC9IVRw')).toBe('ready'));
  });

  it('F-03-AC14 F-03-AC12 a check that does not get through says so, and does not count as signed in', async () => {
    const { svc } = service();
    const tokens = vi.spyOn(svc.client, 'tokens').mockRejectedValue(auth());
    await svc.probe();
    expect(await svc.status()).toMatchObject({ gemini: 'signedOut', unreached: false });
    tokens.mockRejectedValue(new TypeError('Failed to fetch'));
    await svc.probe();
    expect(await svc.status()).toMatchObject({ gemini: 'signedOut', unreached: true });
  });

  it('F-03-AC12 signed out: icons say "sign in", nothing is sent to Gemini, even on a click', async () => {
    const { svc, tab, summarize } = service();
    vi.spyOn(svc.client, 'tokens').mockRejectedValue(auth());
    await svc.probe();
    tab.send(want('aaaaaaaaaaa'));
    await vi.waitFor(() => expect(tab.last('aaaaaaaaaaa')).toBe('signin'));
    tab.send({ type: 'click', item: { videoId: 'aaaaaaaaaaa', title: 'x' } });
    await vi.waitFor(() => expect(tab.out.length).toBeGreaterThanOrEqual(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(tab.last('aaaaaaaaaaa')).toBe('signin');
    expect(summarize).not.toHaveBeenCalled();
  });

  it('F-03-AC12 a Gemini or Google page loading checks again; signed in, the waiting icons start', async () => {
    const { svc, tab } = service();
    const tokens = vi.spyOn(svc.client, 'tokens').mockRejectedValue(auth());
    await svc.probe();
    tab.send(want('aaaaaaaaaaa'));
    await vi.waitFor(() => expect(tab.last('aaaaaaaaaaa')).toBe('signin'));
    tokens.mockResolvedValue({ at: 'a', bl: 'b', sid: 's', key: 'k' });
    svc.onGeminiPage();
    await vi.waitFor(() => expect(tab.last('aaaaaaaaaaa')).toBe('queued'));
  });

  it('F-03-AC12 still signed out: checked again every 10 minutes while something waits', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { svc, tab } = service();
    const tokens = vi.spyOn(svc.client, 'tokens').mockRejectedValue(auth());
    await svc.probe();
    tab.send(want('aaaaaaaaaaa'));
    await vi.advanceTimersByTimeAsync(0);
    const calls = tokens.mock.calls.length;
    await vi.advanceTimersByTimeAsync(9 * 60 * 1000);
    expect(tokens.mock.calls.length).toBe(calls);
    await vi.advanceTimersByTimeAsync(60 * 1000 + 10);
    expect(tokens.mock.calls.length).toBe(calls + 1);
    await vi.advanceTimersByTimeAsync(20 * 60 * 1000 + 10);
    expect(tokens.mock.calls.length).toBe(calls + 3);
  });

  it('F-03-AC10 a danmaku request hits the quota: the waiting icons say "paused" too', async () => {
    const { svc, tab } = service();
    vi.spyOn(svc.provider, 'ask').mockRejectedValue(new GeminiError({ code: 'quota' }, 'used up'));
    vi.spyOn(svc.provider, 'retryDeletes').mockResolvedValue();
    // Prefetch is off: the wanted video waits in the queue.
    tab.send(want('aaaaaaaaaaa'));
    await vi.waitFor(() => expect(tab.last('aaaaaaaaaaa')).toBe('queued'));
    await expect(svc.ask('p')).resolves.toMatchObject({ ok: false, code: 'quota' });
    await vi.waitFor(() => expect(tab.last('aaaaaaaaaaa')).toBe('paused'));
  });

  const ID = 'aaaaaaaaaaa';
  const click = (id = ID) => ({ type: 'click', item: { videoId: id, title: 'x' } });
  const result = (r: object, ...ids: string[]) => new Map((ids.length ? ids : [ID]).map((id) => [id, r])) as never;
  const stopped = (code: string) => result({ kind: 'error', error: { code } });
  const DONE = { kind: 'unreadable', reason: 'r' };
  const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const MIN = 60 * 1000;
  const clock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

  it('F-03-AC10 a clicked video stopped by a block runs by itself afterwards', async () => {
    clock();
    const { tab, summarize } = service();
    summarize.mockResolvedValueOnce(stopped('blocked')).mockResolvedValue(result(DONE));
    tab.send(click());
    await later(10);
    expect(tab.last(ID)).toBe('paused');
    await later(31 * MIN);
    expect(summarize).toHaveBeenCalledTimes(2);
    expect(tab.last(ID)).toBe('unreadable');
  });

  it('F-03-AC10 stopped by the quota: runs by itself once resumed', async () => {
    clock();
    const { svc, tab, summarize } = service();
    summarize.mockResolvedValueOnce(stopped('quota')).mockResolvedValue(result(DONE));
    tab.send(click());
    await later(60 * MIN);
    expect(summarize).toHaveBeenCalledTimes(1);
    await svc.resume();
    await later(10);
    expect(tab.last(ID)).toBe('unreadable');
  });

  it('F-03-AC10 stopped by a missing sign-in: runs by itself once signed in', async () => {
    clock();
    const { svc, tab, summarize } = service();
    vi.spyOn(svc.client, 'tokens').mockResolvedValue({ at: 'a', bl: 'b', sid: 's' });
    summarize.mockResolvedValueOnce(stopped('auth')).mockResolvedValue(result(DONE));
    tab.send(click());
    await later(10);
    expect(tab.last(ID)).toBe('signin');
    svc.onGeminiPage();
    await later(10);
    expect(tab.last(ID)).toBe('unreadable');
  });

  it.each(['quota', 'blocked', 'auth'])('F-03-AC10 stopped (%s), and the service worker slept meanwhile: still runs by itself, once', async (code) => {
    clock();
    const before = service();
    before.summarize.mockResolvedValue(stopped(code));
    before.tab.send(click());
    await later(10);
    vi.clearAllTimers(); // it sleeps

    const { svc, tab, summarize } = service();
    vi.spyOn(svc.client, 'tokens').mockResolvedValue({ at: 'a', bl: 'b', sid: 's' });
    summarize.mockResolvedValue(result(DONE));
    tab.send(want(ID));
    await later(10);
    expect(tab.last(ID)).toBe(code === 'auth' ? 'signin' : 'paused');
    expect(summarize).not.toHaveBeenCalled();
    if (code === 'quota') await svc.resume();
    await later(31 * MIN);
    expect(tab.last(ID)).toBe('unreadable');

    // Nothing is left to run for the next worker.
    const after = service();
    await fakeBrowser.storage.local.remove(`tldr/cache/orig:${ID}`);
    after.tab.send(want(ID));
    await later(60 * MIN);
    expect(after.summarize).not.toHaveBeenCalled();
  });

  it('F-03-AC10 the worker dying while a stopped click runs does not make it run again', async () => {
    clock();
    const first = service();
    first.summarize.mockResolvedValueOnce(stopped('quota')).mockReturnValue(new Promise(() => {}));
    first.tab.send(click());
    await later(10);
    await first.svc.resume();
    await later(10);
    expect(first.summarize).toHaveBeenCalledTimes(2);
    vi.clearAllTimers();
    const { tab, summarize } = service();
    tab.send(want(ID));
    await later(60 * MIN);
    expect(summarize).not.toHaveBeenCalled();
  });

  it('F-03-AC10 a click from more than a day ago is forgotten', async () => {
    clock();
    const before = service();
    before.summarize.mockResolvedValue(stopped('quota'));
    before.tab.send(click());
    await later(10);
    vi.clearAllTimers();
    vi.setSystemTime(Date.now() + 25 * 60 * MIN);
    const { svc, tab, summarize } = service();
    tab.send(want(ID));
    await later(10);
    await svc.resume();
    await later(MIN);
    expect(summarize).not.toHaveBeenCalled();
  });

  it('F-03-AC10 the page says signed in but Gemini still refuses: one more try, then an error', async () => {
    clock();
    const { svc, tab, summarize } = service();
    vi.spyOn(svc.client, 'tokens').mockResolvedValue({ at: 'a', bl: 'b', sid: 's' });
    summarize.mockImplementation(async () => stopped('auth'));
    tab.send(click());
    await later(24 * 60 * MIN);
    expect(summarize).toHaveBeenCalledTimes(2);
    expect(tab.last(ID)).toBe('error');
  });

  it('F-03-AC15 F-03-AC9 a batch that came to nothing: each alone, counted, and a click goes first', async () => {
    clock();
    const { svc, tab, summarize } = service();
    const [A, B, C] = [ID, 'bbbbbbbbbbb', 'ccccccccccc'];
    const asked: string[][] = [];
    summarize.mockImplementation(async (inputs) => {
      const ids = inputs.map((i) => i.videoId);
      asked.push(ids);
      return result(ids.length > 1 ? { kind: 'alone' } : DONE, ...ids);
    });
    tab.send(click(A));
    tab.send(click(B));
    await later(10);
    expect(asked).toEqual([[A, B]]);
    expect([tab.last(A), tab.last(B)]).toEqual(['queued', 'queued']);
    // Spaced like any other request, one at a time.
    await later(4000);
    expect(asked).toHaveLength(1);
    await later(6100);
    expect(asked.slice(1)).toEqual([[A]]);
    expect(tab.last(A)).toBe('unreadable');
    // A newly clicked one does not wait for the rest of the batch.
    tab.send(click(C));
    await later(10);
    await later(20_000);
    expect(asked.slice(2).map((x) => x.length)).toEqual([1, 1]);
    expect((await svc.status()).counters.dayCount).toBe(4);
  });

  it('F-03-AC15 asked alone, prefetched videos keep to the caps', async () => {
    clock();
    const { tab, summarize, s } = service();
    Object.assign(s.tldr, { prefetch: true, perHour: 2 });
    summarize.mockImplementation(async (inputs) => result(inputs.length > 1 ? { kind: 'alone' } : DONE, ...inputs.map((i) => i.videoId)));
    tab.send({ type: 'foreground', visible: true });
    tab.send({ type: 'want', items: [ID, 'bbbbbbbbbbb', 'ccccccccccc'].map((videoId) => ({ videoId, title: 'x', visible: true })) });
    await later(50 * MIN);
    expect(summarize.mock.calls.map(([i]) => i.length)).toEqual([3, 1]);
    await later(30 * MIN);
    expect(summarize.mock.calls.map(([i]) => i.length)).toEqual([3, 1, 1, 1]);
  });
});
