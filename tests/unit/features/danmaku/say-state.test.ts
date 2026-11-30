import { describe, expect, it } from 'vitest';
import { BAR_SLACK, charCount, clip, fits, SAY_MAX, SayStamp } from '@/features/danmaku/say-state';

describe('SayStamp', () => {
  it('F-21-AC2 takes the moment of the first keystroke, not of sending', () => {
    const s = new SayStamp();
    expect(s.sec).toBeUndefined();
    s.input('这', 155);
    s.input('这里', 157);
    s.input('这里太绝了', 160);
    expect(s.sec).toBe(155);
  });
  it('F-21-AC2 refreshes to now on request', () => {
    const s = new SayStamp();
    s.input('hi', 10);
    s.refresh(42);
    expect(s.sec).toBe(42);
    s.input('hi!', 50);
    expect(s.sec).toBe(42);
  });
  it('F-21-AC2 starts over once the input is emptied', () => {
    const s = new SayStamp();
    s.input('hi', 10);
    s.input('', 20);
    expect(s.sec).toBeUndefined();
    s.input('again', 30);
    expect(s.sec).toBe(30);
  });
  it('F-21-AC2 spaces alone do not start the clock', () => {
    const s = new SayStamp();
    s.input('  ', 10);
    expect(s.sec).toBeUndefined();
    s.input('  a', 12);
    expect(s.sec).toBe(12);
  });
  it('F-21-AC2 clear() forgets the moment (after sending)', () => {
    const s = new SayStamp();
    s.input('hi', 10);
    s.clear();
    expect(s.sec).toBeUndefined();
  });
});

describe('SayStamp without a moment', () => {
  it('F-21-AC10 dropped: no moment, and typing on does not take one again', () => {
    const s = new SayStamp();
    s.input('hi', 10);
    s.drop();
    expect(s.sec).toBeUndefined();
    expect(s.dropped).toBe(true);
    s.input('hi there', 20);
    expect(s.sec).toBeUndefined();
    expect(s.dropped).toBe(true);
  });
  it('F-21-AC10 emptying the input brings the moment back for the next one', () => {
    const s = new SayStamp();
    s.input('hi', 10);
    s.drop();
    s.input('', 20);
    expect(s.dropped).toBe(false);
    s.input('again', 30);
    expect(s.sec).toBe(30);
  });
  it('F-21-AC10 clear() (after sending) brings it back too', () => {
    const s = new SayStamp();
    s.input('hi', 10);
    s.drop();
    s.clear();
    expect(s.dropped).toBe(false);
    s.input('next', 30);
    expect(s.sec).toBe(30);
  });
});

describe('charCount / clip', () => {
  it('F-21-AC7 counts an emoji as one character', () => {
    expect(charCount('好👍🏽')).toBe(2);
    expect(charCount('👨‍👩‍👧')).toBe(1);
    expect(charCount('abc')).toBe(3);
  });
  it(`F-21-AC7 keeps at most ${SAY_MAX} characters without splitting an emoji`, () => {
    const long = '字'.repeat(49) + '👍🏽' + '多';
    expect(clip(long)).toBe('字'.repeat(49) + '👍🏽');
    expect(charCount(clip('a'.repeat(80)))).toBe(SAY_MAX);
    expect(clip('short')).toBe('short');
  });
});

describe('fits', () => {
  it('F-21-AC5 shows the input when the left part keeps its slack', () => {
    expect(fits(1128, 195, 240, false)).toBe(true);
    expect(fits(888, 195, 240, true)).toBe(true);
  });
  it('F-21-AC5 hides it when the player is too narrow', () => {
    expect(fits(400, 195, 240, false)).toBe(false);
    expect(fits(195 + BAR_SLACK - 1, 195, 240, true)).toBe(false);
  });
  it('F-21-AC5 does not flicker: shown and hidden agree on the same bar', () => {
    // A bar 460 wide with the input hidden is 220 wide with it shown.
    expect(fits(460, 195, 240, false)).toBe(fits(220, 195, 240, true));
  });
});
