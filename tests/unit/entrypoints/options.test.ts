// @vitest-environment happy-dom
// The settings page, loaded once against a fake browser: what its controls
// write, and that they do not undo what happened elsewhere meanwhile.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setLang, t, type MsgKey } from '@/core/i18n';
import { getSettings, saveSettings, withDefaults } from '@/core/settings';
import { FLOAT_POS_KEY, MINI_POS_KEY, PIP_SIZE_KEY } from '@/features/player/consts';

const tick = () => new Promise((r) => setTimeout(r, 20));
const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const panel = (n: number) => document.querySelectorAll<HTMLElement>('#panels > section')[n]!;
const byText = (root: ParentNode, tag: string, text: string) => [...root.querySelectorAll<HTMLElement>(tag)].find((e) => e.textContent === text)!;
const button = (key: MsgKey, vars?: Record<string, string>) => byText(document, 'button', t(key, vars)) as HTMLButtonElement;
const change = async (input: HTMLInputElement, value: string | boolean) => {
  if (typeof value === 'boolean') input.checked = value;
  else input.value = value;
  input.dispatchEvent(new Event('change'));
  await tick();
};
const feature = (f: string) => $<HTMLInputElement>(`input[data-feature="${f}"]`);

beforeAll(async () => {
  fakeBrowser.reset();
  setLang('en');
  const s = withDefaults(undefined);
  s.lang = 'en';
  await saveSettings(s);
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((async () => undefined) as never);
  vi.spyOn(fakeBrowser.tabs, 'query').mockImplementation((async () => []) as never);
  Object.assign(fakeBrowser.storage.local, { getBytesInUse: async () => 0 });
  // No preview animation or status polling behind the tests' back.
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('setInterval', () => 0);
  vi.stubGlobal('documentPictureInPicture', {});
  const html = readFileSync('src/entrypoints/options/index.html', 'utf8');
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(html)![1]!.replace(/<script[\s\S]*?<\/script>/, '');
  await import('@/entrypoints/options/main');
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('settings page', () => {
  it('F-01-AC3 opens on General', () => {
    expect($('[role=tab][aria-selected=true]').textContent).toBe(t('opt.tab.general'));
    expect(panel(0).hidden).toBe(false);
    expect(panel(1).hidden).toBe(true);
  });

  it('F-01-AC1 a feature switch is saved on its own', async () => {
    await change(feature('danmaku'), true);
    expect((await getSettings()).features).toMatchObject({ danmaku: true, queue: true });
  });

  it('F-27-AC10 F-27-AC1 Digest later: its switch, and what a batch starts with', async () => {
    expect((await getSettings()).digest).toEqual({ text: 'chat', audio: false, voice: 'brief' });
    const pick = (name: string, value: string) => change($<HTMLInputElement>(`input[name="${name}"][value="${value}"]`), true);
    await pick('digest-text', 'report');
    await pick('digest-voice', 'dialogue');
    await change(byText(document, 'label', t('opt.digest.audio')).querySelector('input')!, true);
    expect((await getSettings()).digest).toEqual({ text: 'report', audio: true, voice: 'dialogue' });
    await change(feature('digest'), false);
    expect((await getSettings()).features.digest).toBe(false);
  });

  it('F-12-AC1 the danmaku button turned off in a tab stays off after changing something here', async () => {
    const s = await getSettings();
    s.danmaku.active = false;
    await saveSettings(s);
    await tick();
    await change(feature('queue'), false);
    const after = await getSettings();
    expect(after.features.queue).toBe(false);
    expect(after.danmaku.active).toBe(false);
  });

  it('F-07-AC3 "reset position" forgets the miniplayer, small window and pop-out places', async () => {
    await fakeBrowser.storage.local.set({ [MINI_POS_KEY]: { width: 300 }, [FLOAT_POS_KEY]: {}, [PIP_SIZE_KEY]: {}, other: 1 });
    button('opt.player.resetPos').click();
    await tick();
    expect(Object.keys(await fakeBrowser.storage.local.get(null))).toEqual(['other']);
  });

  it('F-11-AC2 a shortcut YouTube already uses is not saved; another is', async () => {
    const key = $<HTMLButtonElement>('button.key');
    const press = (code: string, k: string, shiftKey = true) => key.dispatchEvent(new KeyboardEvent('keydown', { code, key: k, shiftKey, bubbles: true }));
    key.click();
    press('KeyN', 'N');
    await tick();
    expect((await getSettings()).shortcuts.pip).toBe('Shift+I');
    press('KeyU', 'U');
    await tick();
    expect((await getSettings()).shortcuts.pip).toBe('Shift+U');
    button('opt.player.pipKeyClear').click();
    await tick();
    expect((await getSettings()).shortcuts.pip).toBe('');
  });

  it('F-24-AC2 the scroll speed is saved; out of range it goes back', async () => {
    const speed = $<HTMLInputElement>(`input[aria-label="${t('opt.watch.speed')}"]`);
    await change(speed, '50');
    expect((await getSettings()).watch.scrollSpeed).toBe(50);
    await change(speed, '9999');
    expect(speed.value).toBe('50');
    expect((await getSettings()).watch.scrollSpeed).toBe(50);
  });

  it('F-26-AC1 the home switch on its own tab and in General move together', async () => {
    const [general, own] = document.querySelectorAll<HTMLInputElement>('input[data-feature="home"]');
    await change(own!, true);
    expect(general!.checked).toBe(true);
    expect((await getSettings()).features.home).toBe(true);
  });

  it('F-02-AC4 "centre" forgets where the notices were dragged', async () => {
    await fakeBrowser.storage.local.set({ 'notify/x': 0.2 });
    button('opt.notify.center').click();
    await tick();
    expect(await fakeBrowser.storage.local.get('notify/x')).toEqual({});
  });

  it('F-01-AC5 clearing a cache asks first', async () => {
    await fakeBrowser.storage.local.set({ 'tldr/cache/orig:a': 1 });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const row = byText(document, '.row-label', t('opt.storage.tldr')).parentElement!;
    const clear = byText(row, 'button', t('opt.clear'));
    clear.click();
    await tick();
    expect(await fakeBrowser.storage.local.get('tldr/cache/orig:a')).toEqual({ 'tldr/cache/orig:a': 1 });
    confirm.mockReturnValue(true);
    clear.click();
    await tick();
    expect(await fakeBrowser.storage.local.get('tldr/cache/orig:a')).toEqual({});
  });
});
