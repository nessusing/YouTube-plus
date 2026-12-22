// The service worker: what it does with each message, the toolbar icon and install.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { LOG_KEY } from '@/core/log';
import { saveSettings, withDefaults } from '@/core/settings';
import background from '@/entrypoints/background';

type Listener = (msg: unknown, sender: unknown, respond: (r: unknown) => void) => unknown;
let onMessage!: Listener;
let onClicked!: () => void;
let onInstalled!: (d: { reason: string }) => void;
/** Every icon set, kept past vitest's per-test mock reset. */
const icons: string[] = [];
const created: string[] = [];
const tick = () => new Promise((r) => setTimeout(r, 20));
const ask = (msg: object, sender: object = {}) => new Promise<unknown>((resolve) => {
  if (onMessage(msg, sender, resolve) !== true) resolve(undefined);
});

beforeAll(async () => {
  fakeBrowser.reset();
  const take = <T>(target: { addListener: unknown }, got: (f: T) => void) => {
    vi.spyOn(target as { addListener: (f: T) => void }, 'addListener').mockImplementation(got);
  };
  vi.spyOn(fakeBrowser.action, 'setIcon').mockImplementation((async (d: { path: Record<number, string> }) => { icons.push(d.path[16]!); }) as never);
  take<() => void>(fakeBrowser.action.onClicked as never, (f) => { onClicked = f; });
  take<Listener>(fakeBrowser.runtime.onMessage as never, (f) => { onMessage = f; });
  take<() => void>(fakeBrowser.runtime.onConnect as never, () => {});
  take<typeof onInstalled>(fakeBrowser.runtime.onInstalled as never, (f) => { onInstalled = f; });
  vi.spyOn(fakeBrowser.declarativeNetRequest, 'updateSessionRules').mockResolvedValue(undefined as never);
  vi.spyOn(fakeBrowser.tabs, 'create').mockImplementation((async (p: { url: string }) => { created.push(p.url); }) as never);
  vi.spyOn(fakeBrowser.runtime, 'openOptionsPage').mockImplementation(async () => { created.push('options'); });
  vi.spyOn(fakeBrowser.runtime, 'getManifest').mockReturnValue({ version: '1.2.3' } as never);
  background.main();
  await tick();
});

describe('service worker', () => {
  it('F-01-AC2 the toolbar icon follows the master switch and opens the settings', async () => {
    expect(icons.at(-1)).toBe('/icon/16.png');
    const s = withDefaults(undefined);
    s.enabled = false;
    await saveSettings(s);
    await tick();
    expect(icons.at(-1)).toBe('/icon/gray-16.png');
    s.enabled = true;
    await saveSettings(s);
    created.length = 0;
    onClicked();
    expect(created).toEqual(['options']);
  });

  it('F-01-AC3 first install opens the settings on diagnostics; an update does not', async () => {
    created.length = 0;
    onInstalled({ reason: 'update' });
    expect(created).toEqual([]);
    onInstalled({ reason: 'install' });
    expect(created[0]).toContain('/options.html#install');
  });

  it('F-01-AC4 log messages from tabs end up in storage; log-clear empties it', async () => {
    onMessage({ type: 'YouTube+/log', entries: [{ t: 1, feature: 'queue', level: 'info', msg: 'from a tab' }] }, {}, () => {});
    await vi.waitFor(async () => {
      const log = (await fakeBrowser.storage.local.get(LOG_KEY))[LOG_KEY] as { msg: string }[];
      expect(log.map((e) => e.msg)).toContain('from a tab');
    }, { timeout: 3000 });
    await ask({ type: 'YouTube+/log-clear' });
    expect((await fakeBrowser.storage.local.get(LOG_KEY))[LOG_KEY]).toEqual([]);
  });

  it('F-11-AC5 full screen puts the window full screen and back as it was', async () => {
    vi.spyOn(fakeBrowser.windows, 'get').mockResolvedValue({ state: 'maximized' } as never);
    const update = vi.spyOn(fakeBrowser.windows, 'update').mockResolvedValue({} as never);
    vi.spyOn(fakeBrowser.tabs, 'update').mockResolvedValue({} as never);
    const sender = { tab: { id: 4, windowId: 7 } };
    await ask({ type: 'YouTube+/window-fullscreen', on: true }, sender);
    await tick();
    expect(update).toHaveBeenLastCalledWith(7, { focused: true, state: 'fullscreen' });
    await ask({ type: 'YouTube+/window-fullscreen', on: false }, sender);
    await tick();
    expect(update).toHaveBeenLastCalledWith(7, { state: 'maximized' });
  });

  it('F-01-AC6 the self-check runs only the features that are on', async () => {
    vi.spyOn(fakeBrowser.tabs, 'query').mockResolvedValue([] as never);
    const s = withDefaults(undefined);
    s.features.tldr = false;
    s.features.queue = false;
    s.features.digest = false;
    await saveSettings(s);
    await tick();
    const { results } = (await ask({ type: 'YouTube+/selfcheck' })) as { results: { feature: string }[] };
    expect([...new Set(results.map((r) => r.feature))].sort()).toEqual(['core', 'player']);
  });

  it('ignores messages that are not ours', async () => {
    expect(onMessage({ type: 'other' }, {}, () => {})).toBeUndefined();
  });
});
