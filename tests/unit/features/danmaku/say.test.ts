// @vitest-environment happy-dom
// F-21: the input in the control bar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '@/core/i18n';
import { danmakuSay, type DanmakuSay, type SayDeps } from '@/features/danmaku/say';

let now = 0;
let wait = 0;
const deps = {
  now: () => now,
  send: vi.fn<SayDeps['send']>(),
  wake: vi.fn(),
  waitMs: () => wait,
};
let say: DanmakuSay;

const box = () => document.querySelector<HTMLElement>('.ytpp-dm-say');
const input = () => box()!.querySelector('input')!;
const q = <T extends HTMLElement = HTMLButtonElement>(s: string) => box()!.querySelector<T>(s)!;
const type = (v: string) => {
  input().value = v;
  input().dispatchEvent(new Event('input'));
};
const key = (target: EventTarget, k: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true }));
const tick = () => new Promise((r) => setTimeout(r, 10));

beforeEach(() => {
  setLang('en');
  now = 155;
  wait = 0;
  deps.send.mockReset().mockResolvedValue(undefined);
  deps.wake.mockReset();
  document.body.innerHTML = `
    <div id="movie_player"><div class="ytp-chrome-controls">
      <div class="ytp-left-controls"></div>
      <div class="ytp-right-controls"><button class="ytpp-dm-btn"></button><button class="ytp-subtitles-button"></button></div>
    </div></div>`;
  // A wide control bar: there is room.
  Object.defineProperty(document.querySelector('.ytp-left-controls')!, 'clientWidth', { configurable: true, value: 600 });
  // Laid out, so Enter elsewhere may move the focus here.
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  say = danmakuSay(deps);
  say.enable();
  say.setShown(true);
});
afterEach(() => {
  say.disable();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('where it is', () => {
  it('F-21-AC5 right after the danmaku button, only while danmaku is on', () => {
    expect(document.querySelector('.ytpp-dm-btn')!.nextElementSibling).toBe(box());
    say.setShown(false);
    expect(box()).toBeNull();
  });
});

describe('the moment it belongs to', () => {
  it('F-21-AC2 taken at the first keystroke, refreshed by a click, forgotten when emptied', () => {
    type('a');
    now = 200;
    type('ab');
    expect(q('.stamp').textContent).toBe('2:35');
    q('.stamp').click();
    expect(q('.stamp').textContent).toBe('3:20');
    type('');
    now = 61;
    type('c');
    expect(q('.stamp').textContent).toBe('1:01');
  });

  it('F-21-AC1 F-21-AC2 Enter sends it with that moment and clears the input', async () => {
    type('  great  ');
    now = 300;
    key(input(), 'Enter');
    await tick();
    expect(deps.send).toHaveBeenCalledWith(155, 'great');
    expect(input().value).toBe('');
  });

  it('F-21-AC10 × removes the moment; it goes without one, the next one has it again', async () => {
    type('hi');
    q('.unstamp').click();
    type('hi there');
    expect(q<HTMLElement>('.pill').hidden).toBe(true);
    q('.send').click();
    await tick();
    expect(deps.send).toHaveBeenCalledWith(undefined, 'hi there');
    type('again');
    expect(q<HTMLElement>('.pill').hidden).toBe(false);
  });
});

describe('typing', () => {
  it('F-21-AC6 the page never sees keys typed here', () => {
    const page = vi.fn();
    document.addEventListener('keydown', page, true);
    for (const k of ['k', 'f', ' ', '5']) key(input(), k);
    document.removeEventListener('keydown', page, true);
    expect(page).not.toHaveBeenCalled();
  });

  it('F-21-AC6 the control bar is kept while there is text, and let go once empty', () => {
    vi.useFakeTimers();
    type('x');
    vi.advanceTimersByTime(3000);
    expect(deps.wake.mock.calls.length).toBeGreaterThanOrEqual(3);
    type('');
    deps.wake.mockClear();
    vi.advanceTimersByTime(3000);
    expect(deps.wake).not.toHaveBeenCalled();
  });

  it('F-21-AC7 at most 50 characters, an emoji counting as one, with how many are left', () => {
    type('👨‍👩‍👧'.repeat(60));
    expect(input().value).toBe('👨‍👩‍👧'.repeat(50));
    expect(q<HTMLElement>('.left').textContent).toBe('0');
  });

  it('F-21-AC12 Enter on the page puts the focus here', () => {
    key(document.body, 'Enter');
    expect(document.activeElement).toBe(input());
  });
});

describe('when it cannot go', () => {
  it('F-21-AC4 over the limit: the button counts down, the text stays, Enter sends nothing', async () => {
    vi.useFakeTimers();
    wait = 3000;
    type('later');
    expect(q('.send').disabled).toBe(true);
    expect(q<HTMLElement>('.wait').textContent).toBe('3');
    key(input(), 'Enter');
    expect(deps.send).not.toHaveBeenCalled();
    wait = 0;
    await vi.advanceTimersByTimeAsync(1000);
    expect(q('.send').disabled).toBe(false);
    expect(input().value).toBe('later');
  });

  it('F-21-AC8 blocked: dimmed, says why, nothing is sent', () => {
    say.setBlocked('Comments are turned off');
    expect(input().disabled).toBe(true);
    expect(input().placeholder).toBe('Comments are turned off');
    q('.send').click();
    expect(deps.send).not.toHaveBeenCalled();
    say.setBlocked(undefined);
    expect(input().placeholder).toBe(t('dm.say.placeholder'));
  });

  it('F-21-AC9 a failed one stays in the input and is not retried', async () => {
    deps.send.mockRejectedValue(new Error('no'));
    type('keep me');
    q('.send').click();
    await tick();
    expect(input().value).toBe('keep me');
    expect(deps.send).toHaveBeenCalledTimes(1);
  });

  it('F-21-AC2 another video starts over', () => {
    type('for the last video');
    say.reset();
    expect(input().value).toBe('');
    expect(q<HTMLElement>('.pill').hidden).toBe(true);
  });
});
