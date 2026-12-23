// @vitest-environment happy-dom
// Digest later's page script (F-27): our entry and icon in YouTube's menus.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TAG } from '@/features/digest/bridge';
import { startDigestMain } from '@/features/digest/main-world';
import { addOf } from '@/features/digest/menu';

const LABEL = 'Add to Digest later';
const queueRow = (videoId: string) => ({
  listItemViewModel: { title: { content: 'Add to queue' }, rendererContext: { commandContext: { onTap: { innertubeCommand: { addToPlaylistCommand: { listType: 'PLAYLIST_EDIT_LIST_TYPE_QUEUE', videoId } } } } } },
});
const button = (items: unknown[]) => ({ iconName: 'MORE_VERT', onTap: { innertubeCommand: { showSheetCommand: { panelLoadingStrategy: { inlineContent: { sheetViewModel: { content: { listViewModel: { listItems: items } } } } } } } } });
const press = (el: Element) => el.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));

beforeAll(async () => {
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
  document.body.innerHTML = '<yt-lockup-view-model><button-view-model><button></button></button-view-model></yt-lockup-view-model><ytd-popup-container></ytd-popup-container>';
  startDigestMain();
  window.dispatchEvent(new MessageEvent('message', { data: { tag: TAG, dir: 'toMain', id: 1, method: 'setLabel', args: [LABEL] }, source: window as never }));
});

describe('YouTube\'s menus', () => {
  it('F-27-AC2 the entry goes in when ⋮ is pressed', () => {
    const items: unknown[] = [queueRow('aaaaaaaaaaa')];
    const b = document.querySelector('button-view-model')!;
    Object.assign(b, { data: button(items) });
    press(b.querySelector('button')!);
    expect(items.map(addOf)).toEqual([undefined, 'aaaaaaaaaaa']);
    Object.assign(b, { data: undefined });
  });

  it('F-27-AC2 our icon is in our row only, also when YouTube reuses the row', async () => {
    const row = (title: string) => `<yt-list-item-view-model><div class="ytListItemViewModelImageContainer"></div><span class="ytListItemViewModelTitle">${title}</span></yt-list-item-view-model>`;
    document.querySelector('ytd-popup-container')!.innerHTML = row('Add to queue') + row(LABEL);
    const icons = () => [...document.querySelectorAll('yt-list-item-view-model')].map((r) => r.querySelectorAll('svg').length);
    await vi.waitFor(() => expect(icons()).toEqual([0, 1]));
    document.querySelectorAll('.ytListItemViewModelTitle')[1]!.textContent = 'Share';
    await vi.waitFor(() => expect(icons()).toEqual([0, 0]));
  });

  it('F-27-AC2 a menu that opened without it (⋮ pressed right after loading) gets a row that adds its video; a reused menu follows', async () => {
    const sent: { event?: string; videoId?: string }[] = [];
    window.addEventListener('message', (e) => sent.push(e.data as never));
    const box = document.querySelector('ytd-popup-container')!;
    const open = (video?: string) => {
      box.innerHTML = '<yt-sheet-view-model><yt-list-view-model><yt-list-item-view-model class="row"><div class="ytListItemViewModelImageContainer"><i></i></div><button><span class="ytListItemViewModelTitle">Add to queue</span></button></yt-list-item-view-model><yt-list-item-view-model><span class="ytListItemViewModelTitle">Share</span></yt-list-item-view-model></yt-list-view-model></yt-sheet-view-model>';
      const share = { listItemViewModel: { title: { content: 'Share' } } };
      Object.assign(box.querySelector('yt-sheet-view-model')!, { componentProps: { data: { listItems: video ? [queueRow(video), share] : [share, share] } } });
    };
    const ours = () => box.querySelector<HTMLElement>('[data-ytpp-digest-row]');
    open('ccccccccccc');
    await vi.waitFor(() => expect(ours()?.textContent).toBe(LABEL));
    expect(ours()!.previousElementSibling!.textContent).toBe('Add to queue');
    expect(ours()!.querySelectorAll('svg')).toHaveLength(1);
    ours()!.querySelector('button')!.click();
    await vi.waitFor(() => expect(sent.filter((m) => m.event === 'add')).toEqual([expect.objectContaining({ videoId: 'ccccccccccc' })]));
    // The same sheet, now about another video.
    Object.assign(box.querySelector('yt-sheet-view-model')!, { componentProps: { data: { listItems: [queueRow('ddddddddddd')] } } });
    box.querySelector('.ytListItemViewModelTitle')!.textContent = 'Add to queue ';
    await vi.waitFor(() => expect(ours()?.dataset.ytppDigestRow).toBe('ddddddddddd'));
    expect(box.querySelectorAll('[data-ytpp-digest-row]')).toHaveLength(1);
    open();
    await new Promise((r) => setTimeout(r, 20));
    expect(ours()).toBeNull();
  });
});
