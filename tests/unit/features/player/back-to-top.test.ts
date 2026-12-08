// @vitest-environment happy-dom
// F-09: the button shows past 300 px and jumps to the top.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { backToTop } from '@/features/player/back-to-top';

let root: ShadowRoot;
const scroll = (y: number) => {
  vi.stubGlobal('scrollY', y);
  window.dispatchEvent(new Event('scroll'));
};
const shown = () => root.querySelector('button')!.classList.contains('show');

beforeEach(() => {
  history.replaceState({}, '', '/');
  const attach = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init) {
    root = attach.call(this, init);
    return root;
  });
});

describe('back to top', () => {
  it('F-09-AC1 appears after 300 px, jumps without animation, never on Shorts', () => {
    const jump = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const b = backToTop();
    b.enable();
    scroll(300);
    expect(shown()).toBe(false);
    scroll(301);
    expect(shown()).toBe(true);
    root.querySelector('button')!.click();
    expect(jump).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
    scroll(0);
    expect(shown()).toBe(false);
    history.replaceState({}, '', '/shorts/x');
    scroll(900);
    expect(shown()).toBe(false);
    b.disable();
    expect(document.querySelector('ytpp-back-to-top')).toBeNull();
    vi.unstubAllGlobals();
  });
});
