// @vitest-environment happy-dom
// The settings page as the service worker opens it after a new install (#install).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setLang, t } from '@/core/i18n';
import { saveSettings, withDefaults } from '@/core/settings';

const asked: string[] = [];

beforeAll(async () => {
  fakeBrowser.reset();
  setLang('en');
  const s = withDefaults(undefined);
  s.lang = 'en';
  s.features.tldr = false;
  await saveSettings(s);
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((async (m: { type: string }) => {
    asked.push(m.type);
    return m.type === 'YouTube+/selfcheck' ? { results: [{ feature: 'core', name: 'Storage', status: 'pass' }] } : undefined;
  }) as never);
  vi.spyOn(fakeBrowser.tabs, 'query').mockImplementation((async () => []) as never);
  Object.assign(fakeBrowser.storage.local, { getBytesInUse: async () => 0 });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('setInterval', () => 0);
  vi.stubGlobal('documentPictureInPicture', {});
  const html = readFileSync('src/entrypoints/options/index.html', 'utf8');
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(html)![1]!.replace(/<script[\s\S]*?<\/script>/, '');
  location.hash = '#install';
  await import('@/entrypoints/options/main');
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('F-01-AC3 opened after an install: Diagnostics, with the self-check run once', async () => {
  expect(document.querySelector('[role=tab][aria-selected=true]')!.textContent).toBe(t('opt.tab.diag'));
  await vi.waitFor(() => expect(document.querySelector('ul.checks .chip.pass')).not.toBeNull());
  expect(asked.filter((type) => type === 'YouTube+/selfcheck')).toHaveLength(1);
  expect(location.hash).toBe('');
});
