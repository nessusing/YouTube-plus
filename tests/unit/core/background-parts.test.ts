// The service worker's helpers: the batched log, page checks, the core checks
// and reading YouTube's language.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { coreChecks } from '@/core/core-checks';
import { setLang, t } from '@/core/i18n';
import { LOG_KEY, type LogEntry } from '@/core/log';
import { LogStore } from '@/core/log-store';
import { pageCheck, recentYouTubeTab, servePageChecks } from '@/core/page-checks';
import { getSettings } from '@/core/settings';
import { syncLangFromYouTube } from '@/core/youtube-lang';

const entry = (msg: string): LogEntry => ({ t: 1, feature: 'core', level: 'info', msg });
const stored = async () => ((await fakeBrowser.storage.local.get(LOG_KEY))[LOG_KEY] as LogEntry[] | undefined)?.map((e) => e.msg);
const tabs = (list: object[]) => vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue(list as never);

beforeEach(() => {
  fakeBrowser.reset();
  setLang('en');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the log in storage', () => {
  it('F-01-AC4 entries are written together a second later, in order', async () => {
    vi.useFakeTimers();
    const store = new LogStore(async () => 10_000);
    store.add([entry('a')]);
    store.add([entry('b')]);
    expect(await stored()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await stored()).toEqual(['a', 'b']);
  });

  it('F-01-AC4 F-01-AC5 trimming applies a lowered cap; clearing empties it, pending entries too', async () => {
    let cap = 10_000;
    const store = new LogStore(async () => cap);
    store.add([entry('old'), entry('new')]);
    await store.flush();
    cap = 80;
    await store.trim();
    expect(await stored()).toEqual(['new']);
    store.add([entry('pending')]);
    await store.clear();
    await store.flush();
    expect(await stored()).toEqual([]);
  });

  it('F-01-AC4 a failed write does not stop later ones', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = new LogStore(async () => 10_000);
    vi.spyOn(fakeBrowser.storage.local, 'set').mockRejectedValueOnce(new Error('full'));
    store.add([entry('lost')]);
    await store.flush();
    store.add([entry('kept')]);
    await store.flush();
    expect(await stored()).toEqual(['kept']);
  });
});

describe('page checks', () => {
  const check = () => pageCheck('queue', 'check.storage').run();

  it('F-01-AC6 go to the YouTube tab used last', async () => {
    tabs([{ id: 1, active: false, lastAccessed: 5 }, { id: 2, active: true, lastAccessed: 1 }, { id: 3, active: false, lastAccessed: 9 }]);
    expect((await recentYouTubeTab())?.id).toBe(2);
    tabs([{ id: 1, active: false, lastAccessed: 5 }, { id: 3, active: false, lastAccessed: 9 }]);
    expect((await recentYouTubeTab())?.id).toBe(3);
  });

  it('F-01-AC6 no tab: skipped; no script or no answer: failed, saying why', async () => {
    tabs([]);
    expect(await check()).toEqual({ status: 'skip', detail: t('check.needYtTab') });
    tabs([{ id: 1 }]);
    const send = vi.spyOn(fakeBrowser.tabs, 'sendMessage').mockResolvedValueOnce(undefined as never);
    expect(await check()).toEqual({ status: 'fail', detail: t('check.noAnswer') });
    send.mockRejectedValueOnce(new Error('no receiver'));
    expect(await check()).toEqual({ status: 'fail', detail: t('check.noScript') });
    send.mockResolvedValueOnce({ status: 'warn', detail: 'x' } as never);
    expect(await check()).toEqual({ status: 'warn', detail: 'x' });
  });

  it('F-01-AC6 the content script answers only its own feature\'s checks; a throwing one fails', async () => {
    let listener!: (m: unknown, s: unknown, respond: (r: unknown) => void) => unknown;
    vi.spyOn(fakeBrowser.runtime.onMessage, 'addListener').mockImplementation(((f: typeof listener) => { listener = f; }) as never);
    servePageChecks('queue', { 'check.storage': () => { throw new Error('boom'); } });
    const respond = vi.fn();
    expect(listener({ type: 'YouTube+/page-check', feature: 'player', name: 'check.storage' }, {}, respond)).toBeUndefined();
    expect(listener({ type: 'YouTube+/page-check', feature: 'queue', name: 'check.ytTab' }, {}, respond)).toBeUndefined();
    expect(listener({ type: 'YouTube+/page-check', feature: 'queue', name: 'check.storage' }, {}, respond)).toBe(true);
    await vi.waitFor(() => expect(respond).toHaveBeenCalledWith({ status: 'fail', detail: 'Error: boom' }));
  });
});

describe('core checks', () => {
  const run = (name: string) => coreChecks.find((c) => c.name === name)!.run();

  it('F-01-AC6 storage is written and read back, leaving nothing behind', async () => {
    expect(await run('check.storage')).toEqual({ status: 'pass' });
    expect(await fakeBrowser.storage.local.get(null)).toEqual({});
  });

  it('F-01-AC6 an open YouTube tab: pass with the count; none: skipped', async () => {
    tabs([{}, {}]);
    expect(await run('check.ytTab')).toMatchObject({ status: 'pass' });
    tabs([]);
    expect(await run('check.ytTab')).toMatchObject({ status: 'skip' });
  });
});

describe('YouTube\'s language', () => {
  const page = (lang: string, cookie = '') => vi.stubGlobal('document', { documentElement: { lang }, cookie });

  it('F-04-AC3 the page\'s language is stored; without one, the PREF cookie\'s', async () => {
    page('zh-CN');
    await syncLangFromYouTube();
    expect((await getSettings()).lang).toBe('zh');
    page('', 'PREF=hl=en');
    await syncLangFromYouTube();
    expect((await getSettings()).lang).toBe('en');
  });

  it('F-04-AC3 nothing is written when it is the same, or unknown', async () => {
    page('en');
    await syncLangFromYouTube();
    const set = vi.spyOn(fakeBrowser.storage.sync, 'set');
    await syncLangFromYouTube();
    page('');
    await syncLangFromYouTube();
    expect(set).not.toHaveBeenCalled();
  });
});
