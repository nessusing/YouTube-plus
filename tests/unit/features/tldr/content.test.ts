// @vitest-environment happy-dom
// The TL;DR content script: icons on thumbnails, what it asks the service for,
// and what it does with the answers.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { saveSettings, withDefaults } from '@/core/settings';
import { startTldr } from '@/features/tldr/content';
import type { ToService, ToTab } from '@/features/tldr/messages';

const ID = 'aaaaaaaaaaa';
const sent: ToService[] = [];
let toTab: (m: ToTab) => void = () => {};

const wants = () => sent.flatMap((m) => (m.type === 'want' ? m.items.map((i) => i.videoId) : []));
const icon = () => document.querySelector<HTMLElement>('ytpp-tldr-icon');
const settings = (tldr: boolean) => {
  const s = withDefaults(undefined);
  s.features.tldr = tldr;
  return saveSettings(s);
};

beforeAll(async () => {
  fakeBrowser.reset();
  vi.spyOn(fakeBrowser.runtime, 'connect').mockImplementation((() => ({
    postMessage: (m: ToService) => sent.push(m),
    disconnect: () => {},
    onMessage: { addListener: (f: (m: ToTab) => void) => { toTab = f; } },
    onDisconnect: { addListener: () => {} },
  })) as never);
  document.body.innerHTML = `
    <yt-lockup-view-model>
      <a class="ytLockupViewModelContentImage" href="/watch?v=${ID}">
        <yt-thumbnail-view-model><badge-shape>3:33</badge-shape></yt-thumbnail-view-model>
      </a>
      <h3 title="A video">A video</h3>
    </yt-lockup-view-model>`;
  await settings(true);
  await startTldr();
});
afterAll(async () => {
  await settings(false);
  vi.restoreAllMocks();
});

describe('TL;DR on the page', () => {
  it('F-03-AC1 puts an icon on the thumbnail and asks for its summary', async () => {
    await vi.waitFor(() => expect(wants()).toEqual([ID]));
    expect(icon()).not.toBeNull();
    expect(sent.find((m) => m.type === 'foreground')).toMatchObject({ visible: true });
  });

  it('F-01-AC1 turned off: no icons; on again: it asks again, so waiting videos run', async () => {
    toTab({ type: 'state', videoId: ID, badge: { state: 'queued' } });
    await settings(false);
    await vi.waitFor(() => expect(icon()).toBeNull());
    sent.length = 0;
    await settings(true);
    await vi.waitFor(() => expect(wants()).toEqual([ID]));
    expect(icon()).not.toBeNull();
  });
});
