// The danmaku input's state (F-21), without the DOM: when its moment is
// taken, how many characters are left, whether it fits in the control bar.

/** F-21-AC7: at most this many characters (what a person counts: an emoji is one). */
export const SAY_MAX = 50;

const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const graphemes = (s: string): string[] => [...seg.segment(s)].map((g) => g.segment);

/** Characters as a person counts them. */
export const charCount = (s: string): number => graphemes(s).length;

/** The first `max` characters of `s`. */
export function clip(s: string, max = SAY_MAX): string {
  const g = graphemes(s);
  return g.length > max ? g.slice(0, max).join('') : s;
}

/**
 * F-21-AC2: the moment a danmaku belongs to. Taken at the first keystroke
 * (typing takes a while; the moment is what made you start), refreshed on
 * request, forgotten when the input is emptied.
 */
export class SayStamp {
  /** Seconds into the video; undefined while the input is empty. */
  sec: number | undefined;
  /** F-21-AC10: the user removed it; what is typed goes out without a moment. */
  dropped = false;

  /** After each edit, with the input's new value and the video's time now. */
  input(value: string, now: number): void {
    if (!value.trim()) this.clear();
    else if (!this.dropped) this.sec ??= now;
  }

  refresh(now: number): void {
    this.sec = now;
  }

  drop(): void {
    this.sec = undefined;
    this.dropped = true;
  }

  clear(): void {
    this.sec = undefined;
    this.dropped = false;
  }
}

/** Space the left part of the control bar keeps free for itself. */
export const BAR_SLACK = 24;

/**
 * F-21-AC5: does the input fit in the control bar? `leftWidth` is the left
 * controls' width as laid out now, `leftUsed` what their buttons and time
 * take, `boxWidth` the input's width and `shown` whether it is in the bar now
 * (then it already took its room from the left part).
 */
export function fits(leftWidth: number, leftUsed: number, boxWidth: number, shown: boolean): boolean {
  const free = leftWidth - leftUsed - (shown ? 0 : boxWidth);
  return free >= BAR_SLACK;
}
