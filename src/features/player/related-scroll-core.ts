// F-24: what the recommendations' auto-scroll does on each animation frame.
// Pure, so the timing rules are unit-tested; related-scroll.ts does the DOM.

/** The scroll box as measured this frame. `loading`: YouTube has a continuation waiting. */
export interface ScrollView {
  top: number;
  height: number;
  client: number;
  loading: boolean;
}

export type Step = { kind: 'move'; top: number } | { kind: 'wait' } | { kind: 'loop' };

/** At the end with nothing more coming: wait this long, then go back to the top (F-24-AC4). */
export const END_WAIT_MS = 2500;
/** At the end with a continuation that never loads: give up after this long. */
export const LOAD_WAIT_MS = 10_000;
/** Longer gaps between frames (paused, hidden tab) count as this much. */
const MAX_DT_MS = 100;

export class ScrollPlan {
  private last: number | undefined;
  /** Where we put it, with the fraction the page rounds away. */
  private pos = 0;
  private endSince: number | undefined;
  private endHeight = 0;

  constructor(private speed: number) {}

  setSpeed(pxPerSec: number): void {
    this.speed = pxPerSec;
  }

  reset(): void {
    this.last = undefined;
    this.endSince = undefined;
    this.pos = 0;
  }

  tick(v: ScrollView, now: number): Step {
    const dt = this.last === undefined ? 0 : Math.min(now - this.last, MAX_DT_MS);
    this.last = now;
    // Moved by someone else (the user's wheel, a reset): start from there.
    if (Math.abs(v.top - this.pos) >= 1) this.pos = v.top;
    const max = v.height - v.client;
    if (v.top < max - 1) {
      this.endSince = undefined;
      this.pos = Math.min(this.pos + (this.speed * dt) / 1000, max);
      return { kind: 'move', top: this.pos };
    }
    if (this.endSince === undefined || v.height > this.endHeight) {
      this.endSince = now;
      this.endHeight = v.height;
    }
    const waited = now - this.endSince;
    if (waited > (v.loading ? LOAD_WAIT_MS : END_WAIT_MS)) {
      this.endSince = undefined;
      this.pos = 0;
      return { kind: 'loop' };
    }
    return { kind: 'wait' };
  }
}

export interface Point { x: number; y: number }
export interface Box { left: number; top: number; right: number; bottom: number }

/**
 * Is the mouse over the column (F-24-AC3)? YouTube's hover preview player sits on
 * top of a hovered thumbnail and is not inside the column, so `:hover` alone turns
 * false and the list would move under the pointer; the position is what counts.
 */
export function pointerInBox(p: Point | null, box: Box | undefined | null): boolean {
  return !!p && !!box && p.x >= box.left && p.x < box.right && p.y >= box.top && p.y < box.bottom;
}
