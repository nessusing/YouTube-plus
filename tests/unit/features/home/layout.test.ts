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
