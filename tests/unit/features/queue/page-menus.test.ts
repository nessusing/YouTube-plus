// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOOL_KEY } from '@/features/queue/core';
import { installPageMenus, setMenu } from '@/features/queue/page-menus';

const post = vi.fn();
let decision: 'take' | 'native' = 'take';
beforeAll(() => {
  installPageMenus({ takeover: () => ({ decision, label: 'x', listId: 'PLq' }), post, dropFromPanel: () => {} });
  setMenu({ labels: { clearAll: 'Clear all', removeWatched: 'Remove watched', dropToDelete: 'Release' } });
});
beforeEach(() => {
  decision = 'take';
  post.mockReset();
});

type Menu = { items: { menuServiceItemRenderer: { text: { runs: { text: string }[] }; serviceEndpoint: Record<string, unknown> } }[] };
/** Open the panel's ⋮: the shared popup, told which button opened it. */
function open(listId: string) {
  document.body.innerHTML = '<ytd-playlist-panel-renderer><button></button></ytd-playlist-panel-renderer><tp-yt-iron-dropdown><ytd-menu-popup-renderer></ytd-menu-popup-renderer></tp-yt-iron-dropdown>';
  Object.assign(document.querySelector('ytd-playlist-panel-renderer')!, { data: { playlistId: listId } });
  const popup = Object.assign(document.querySelector('ytd-menu-popup-renderer')!, { data: { items: [] } as Menu });
  const dd = Object.assign(document.querySelector('tp-yt-iron-dropdown')!, { opened: true, positionTarget: document.querySelector('button') });
  dd.dispatchEvent(new Event('opened-changed'));
  return popup;
}

describe('the official ⋮ menu of the queue panel', () => {
  it('F-06-AC1 gets Clear all and Remove watched at the bottom, only for the chosen list while taking over', () => {
    expect(open('PLq').data.items.map((i) => i.menuServiceItemRenderer.text.runs[0]!.text)).toEqual(['Clear all', 'Remove watched']);
    expect(open('PLother').data.items).toHaveLength(0);
    decision = 'native';
    expect(open('PLq').data.items).toHaveLength(0);
  });

  it('F-06-AC2 choosing one reports it once, though the old menu says so twice', () => {
    const endpoint = open('PLq').data.items[1]!.menuServiceItemRenderer.serviceEndpoint;
    expect(endpoint[TOOL_KEY]).toEqual({ op: 'watched', listId: 'PLq' });
    const fire = () => document.body.dispatchEvent(new CustomEvent('yt-action', { bubbles: true, detail: { actionName: 'yt-menu-service-item-selected-action', args: [{ serviceEndpoint: endpoint }] } }));
    fire();
    fire();
    expect(post.mock.calls).toEqual([[{ event: 'tool', op: 'watched', listId: 'PLq' }]]);
  });
});
