// @vitest-environment happy-dom
// F-01-AC9: our stand-in for YouTube's page tooltip (core/tooltip.ts) in a fake page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tooltip } from '@/core/tooltip';

const shown = () => {
  const host = document.querySelector<HTMLElement>('ytpp-tooltip');
  return host?.isConnected ? host.shadowRoot!.querySelector('div')!.textContent : undefined;
};
const fire = (el: Element | Window, type: string, init?: EventInit) => el.dispatchEvent(new Event(type, init));
let button: HTMLButtonElement;
let text: string;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div title="inherited"><button></button></div>';
  button = document.querySelector('button')!;
  text = 'Back to top';
  tooltip(button, () => text);
});
afterEach(() => {
  fire(button, 'pointerleave');
  vi.useRealTimers();
});

describe('page tooltip', () => {
  it('F-01-AC9 shows on hover and goes when the pointer leaves', () => {
    expect(shown()).toBeUndefined();
    fire(button, 'pointerenter');
    expect(shown()).toBe('Back to top');
    fire(button, 'pointerleave');
    expect(shown()).toBeUndefined();
  });

  it('F-01-AC9 keeps the browser from showing a native one, its own or an ancestor\'s', () => {
    expect(button.getAttribute('title')).toBe('');
  });

  it('F-01-AC9 goes on a press, on scrolling and on Escape', () => {
    for (const hide of [() => fire(button, 'pointerdown'), () => fire(window, 'scroll'), () => fire(window, 'wheel'),
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))]) {
      fire(button, 'pointerenter');
      expect(shown()).toBe('Back to top');
      hide();
      expect(shown()).toBeUndefined();
    }
  });

  it('F-01-AC9 follows its text while shown, and goes with the element', () => {
    fire(button, 'pointerenter');
    text = 'Play queue';
    vi.advanceTimersByTime(300);
    expect(shown()).toBe('Play queue');
    button.remove();
    vi.advanceTimersByTime(300);
    expect(shown()).toBeUndefined();
  });

  it('F-01-AC9 no text, no tooltip; one tooltip at a time', () => {
    text = '';
    fire(button, 'pointerenter');
    expect(shown()).toBeUndefined();
    const other = document.body.appendChild(document.createElement('span'));
    tooltip(other, () => 'Other');
    text = 'First';
    fire(button, 'pointerenter');
    fire(other, 'pointerenter');
    expect(shown()).toBe('Other');
    expect(document.querySelectorAll('ytpp-tooltip')).toHaveLength(1);
    fire(button, 'pointerleave'); // a late leave of the first does not close the second
    expect(shown()).toBe('Other');
    fire(other, 'pointerleave');
  });
});
