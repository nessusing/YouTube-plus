// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/core/settings';
import { HOME_ATTR, HOME_GUIDE_ATTR, HOME_HOVER_ATTR, HOME_SOUND_ATTR, HOVER_TAG, PER_ROW_VAR } from '@/features/home/home-core';
import { homeLayout } from '@/features/home/layout';

const html = document.documentElement;
const s = { ...DEFAULT_SETTINGS.home, title: false, hideGuide: true, sound: true };
const over = (el: Element) => el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
const overlay = () => document.querySelector<HTMLElement>(HOVER_TAG);
const menuClick = vi.fn();
let layout: ReturnType<typeof homeLayout>;

beforeEach(() => {
  history.replaceState({}, '', '/');
  document.body.innerHTML = `
    <ytd-browse page-subtype="home"><ytd-rich-grid-renderer><ytd-rich-item-renderer>
      <yt-thumbnail-view-model></yt-thumbnail-view-model>
      <span class="ytLockupMetadataViewModelTitle"> A title </span>
      <div class="ytLockupMetadataViewModelMenuButton"><button aria-label="More"></button></div>
    </ytd-rich-item-renderer></ytd-rich-grid-renderer></ytd-browse>
    <div id="video-preview"></div><p id="out"></p>`;
  menuClick.mockReset();
  document.querySelector('.ytLockupMetadataViewModelMenuButton button')!.addEventListener('click', menuClick);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 320, 180));
  layout = homeLayout();
});
afterEach(() => {
  layout.apply(undefined);
  vi.restoreAllMocks();
});

const card = () => document.querySelector('ytd-rich-item-renderer')!;

describe('home layout', () => {
  it('F-26-AC4 hovering a card shows its title and ⋮, and keeps them over the preview', () => {
    layout.apply(s);
    over(card());
    expect(card().hasAttribute(HOME_HOVER_ATTR)).toBe(true);
    expect(overlay()!.hidden).toBe(false);
    expect(overlay()!.querySelector('.title')!.textContent).toBe('A title');
    over(document.getElementById('video-preview')!);
    expect(card().hasAttribute(HOME_HOVER_ATTR)).toBe(true);
    const btn = overlay()!.querySelector('button')!;
    expect(btn.getAttribute('aria-label')).toBe('More');
    btn.click();
    expect(menuClick).toHaveBeenCalledTimes(1);
    over(document.getElementById('out')!);
    expect(card().hasAttribute(HOME_HOVER_ATTR)).toBe(false);
    expect(overlay()!.hidden).toBe(true);
  });

  it('F-26-AC4 with titles on, no overlay; the switch applies under the mouse', () => {
    layout.apply({ ...s, title: true });
    over(card());
    expect(overlay()).toBeNull();
    layout.apply(s);
    expect(overlay()!.hidden).toBe(false);
  });

  it('F-26-AC2 turning it off leaves YouTube as it was', () => {
    layout.apply(s);
    over(card());
    expect(html.hasAttribute(HOME_ATTR)).toBe(true);
    expect(html.hasAttribute(HOME_GUIDE_ATTR)).toBe(true);
    expect(html.hasAttribute(HOME_SOUND_ATTR)).toBe(true);
    expect(html.style.getPropertyValue(PER_ROW_VAR)).not.toBe('');
    layout.apply(undefined);
    expect(html.hasAttribute(HOME_ATTR)).toBe(false);
    expect(html.hasAttribute(HOME_GUIDE_ATTR)).toBe(false);
    expect(html.hasAttribute(HOME_SOUND_ATTR)).toBe(false);
    expect(html.style.getPropertyValue(PER_ROW_VAR)).toBe('');
    expect(document.getElementById('ytpp-home')).toBeNull();
    expect(overlay()).toBeNull();
    over(card());
    expect(card().hasAttribute(HOME_HOVER_ATTR)).toBe(false);
  });
});

describe('rows before a section', () => {
  const tag = (n: string) => document.createElement(n);
  const frame = () => new Promise((r) => setTimeout(r, 50));
  const orders = () => [...document.querySelectorAll<HTMLElement>('#contents > *')].map((c) => c.style.order);

  it('F-26-AC9 videos are pulled up in front of a section, newly loaded ones too, and put back when off', async () => {
    const contents = tag('div');
    contents.id = 'contents';
    contents.append(tag('ytd-rich-item-renderer'), tag('ytd-rich-section-renderer'), tag('ytd-rich-item-renderer'), tag('ytd-continuation-item-renderer'));
    document.querySelector('ytd-rich-grid-renderer')!.replaceChildren(contents);
    layout.apply({ ...s, perRow: 3 });
    await frame();
    expect(orders()).toEqual(['0', '2', '1', '3']);
    contents.lastElementChild!.before(tag('ytd-rich-item-renderer'));
    await frame();
    expect(orders()).toEqual(['0', '3', '1', '2', '4']);
    layout.apply(undefined);
    expect(orders()).toEqual(['', '', '', '', '']);
  });

  it('F-26-AC1 turned off on another page: the home page kept behind it is put back too', async () => {
    const contents = tag('div');
    contents.id = 'contents';
    contents.append(tag('ytd-rich-item-renderer'), tag('ytd-rich-section-renderer'), tag('ytd-rich-item-renderer'));
    document.querySelector('ytd-rich-grid-renderer')!.replaceChildren(contents);
    layout.apply({ ...s, perRow: 3 });
    await frame();
    expect(orders()).toEqual(['0', '2', '1']);
    document.querySelector('ytd-browse')!.setAttribute('hidden', '');
    history.replaceState({}, '', '/watch?v=x');
    document.dispatchEvent(new Event('yt-navigate-finish'));
    await frame();
    layout.apply(undefined);
    expect(orders()).toEqual(['', '', '']);
  });
});
