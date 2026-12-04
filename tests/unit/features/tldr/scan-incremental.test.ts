// @vitest-environment happy-dom
// F-01-AC10, F-01-AC11 (D-046): TL;DR follows the page by what changed, not
// by scanning it all again; the player's ticking clock touches nothing; the
// hovered item is found without measuring every thumbnail.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { itemUnder, touchedItems } from '@/features/tldr/scanner';

const lockup = (id: string) => `
  <yt-lockup-view-model data-id="${id}">
    <a class="ytLockupViewModelContentImage" href="/watch?v=${id}">
      <yt-thumbnail-view-model><badge-shape>3:33</badge-shape></yt-thumbnail-view-model>
    </a>
    <h3 title="Video ${id}">Video ${id}</h3>
  </yt-lockup-view-model>`;

let records: MutationRecord[];
let mo: MutationObserver;
const flush = async () => {
  await Promise.resolve();
  records.push(...mo.takeRecords());
  const out = touchedItems(records);
  records = [];
  return { ids: out.items.map((el) => el.getAttribute('data-id')), removed: out.removed };
};

beforeEach(() => {
  document.body.innerHTML = `
    <div id="movie_player"><span class="ytp-time-current">0:00</span></div>
    <div id="grid">${lockup('aaaaaaaaaaa')}${lockup('bbbbbbbbbbb')}</div>`;
  records = [];
  mo = new MutationObserver((r) => records.push(...r));
  mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
});
afterEach(() => mo.disconnect());

describe('what a DOM change touches', () => {
  it('F-01-AC10 the player clock ticking touches no item', async () => {
    const clock = document.querySelector('.ytp-time-current')!;
    for (let s = 1; s <= 5; s++) clock.textContent = `0:0${s}`;
    expect(await flush()).toEqual({ ids: [], removed: false });
  });

  it('F-01-AC11 only the newly added items, not the ones already there', async () => {
    document.querySelector('#grid')!.insertAdjacentHTML('beforeend', lockup('ccccccccccc') + lockup('ddddddddddd'));
    expect((await flush()).ids).toEqual(['ccccccccccc', 'ddddddddddd']);
  });

  it('F-01-AC11 an item pointed at another video (recycled) and content filled in later', async () => {
    document.querySelector('[data-id="aaaaaaaaaaa"] a')!.setAttribute('href', '/watch?v=eeeeeeeeeee');
    document.querySelector('[data-id="bbbbbbbbbbb"] yt-thumbnail-view-model')!.append(document.createElement('span'));
    expect((await flush()).ids.sort()).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  });

  it('F-01-AC11 our own icon going in touches nothing; a removal is reported', async () => {
    document.querySelector('[data-id="aaaaaaaaaaa"] yt-thumbnail-view-model')!.append(document.createElement('ytpp-tldr-icon'));
    expect(await flush()).toEqual({ ids: [], removed: false });
    document.querySelector('[data-id="bbbbbbbbbbb"]')!.remove();
    expect(await flush()).toEqual({ ids: [], removed: true });
  });

  it('F-01-AC11 nested items count once, the innermost', async () => {
    document.querySelector('#grid')!.insertAdjacentHTML('beforeend', `<ytd-rich-grid-media data-id="outer">${lockup('fffffffffff')}</ytd-rich-grid-media>`);
    expect((await flush()).ids).toEqual(['fffffffffff']);
  });
});

describe('the item under the pointer', () => {
  const has = (el: Element) => el.tagName === 'YT-LOCKUP-VIEW-MODEL';

  it('F-01-AC11 over an item: that one, measuring nothing', () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    const title = document.querySelector('[data-id="bbbbbbbbbbb"] h3')!;
    expect(itemUnder(title, 0, 0, has)?.getAttribute('data-id')).toBe('bbbbbbbbbbb');
    expect(rect).not.toHaveBeenCalled();
    rect.mockRestore();
  });

  it('F-01-AC11 over the hover preview: the item beneath it at that point; elsewhere none', () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="video-preview"><div class="inner"></div></div><div id="other"></div>');
    const beneath = document.querySelector('[data-id="aaaaaaaaaaa"] badge-shape')!;
    const at = vi.fn(() => [document.querySelector('#video-preview .inner')!, beneath]);
    (document as unknown as { elementsFromPoint: typeof at }).elementsFromPoint = at;
    expect(itemUnder(document.querySelector('#video-preview .inner'), 10, 20, has)?.getAttribute('data-id')).toBe('aaaaaaaaaaa');
    expect(at).toHaveBeenCalledWith(10, 20);
    expect(itemUnder(document.querySelector('#other'), 10, 20, has)).toBeUndefined();
    expect(at).toHaveBeenCalledTimes(1);
  });
});
