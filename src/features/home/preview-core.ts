// F-26-AC10–AC13: what we do to YouTube's own hover-preview player on the
// home page. Pure: home-main.ts feeds it the player every tick.
// - Sound on when a preview starts muted, if the "sound on hover" setting is
//   on (D-043), unless the user muted a preview in this tab (AC13) or the
//   browser will not play sound (AC10).
// - Each video's position is remembered in memory, so coming back to a video
//   picks up there; a reload forgets (AC12). YouTube itself starts over.
// - Nothing happens while no preview plays, so with YouTube's "Playback in
//   feeds" off nothing is ever started (AC11).

/** YouTube's preview player, as far as we use it. */
export interface PreviewPlayer {
  videoId(): string | undefined;
  /** The preview is up (the mouse is on the thumbnail). */
  shown(): boolean;
  playing(): boolean;
  /** Waiting for data: not stopped. */
  buffering(): boolean;
  time(): number;
  muted(): boolean;
  seek(s: number): void;
  mute(): void;
  unMute(): void;
  play(): void;
  pause(): void;
}

export interface PreviewStore {
  /** The user muted a preview in this tab (AC13). */
  userMuted(): boolean;
  setUserMuted(v: boolean): void;
  /** The browser may play sound now (the user clicked or typed on the page). */
  canSound?: () => boolean;
  /** The "sound on hover" setting (D-043); off: YouTube's own muted preview. */
  wantSound?: () => boolean;
}

/**
 * YouTube pauses for a moment when the sound goes on, even when the browser
 * allows it: judge whether the browser refused only after this long.
 */
export const SOUND_CHECK_MS = 1500;
/**
 * YouTube sometimes mutes a preview again as it starts, right after we turned
 * the sound on; it also mutes it when the browser refuses sound. Muted again
 * this many times in a row on one video: taken as a refusal.
 */
export const MAX_SOUND_TRIES = 3;
export const UNSEEN_MS = 500;
/** YouTube starts a preview over: the time is under this… */
const RESTART_S = 2;
/** …and we had it this much further along. */
const RESUME_GAP_S = 2;

export const MOVED_PX = 5;

export class PointerHold {
  held = false;
  private last: { x: number; y: number } | undefined;
  private from: { x: number; y: number } | undefined;

  hold(): void {
    this.held = true;
    this.from = this.last;
  }

  move(x: number, y: number): void {
    this.last = { x, y };
    if (!this.held) return;
    this.from ??= this.last;
    if (Math.hypot(x - this.from.x, y - this.from.y) >= MOVED_PX) this.held = false;
  }
}

export class PreviewKeeper {
  private pos = new Map<string, number>();
  /** When we last turned the sound on, waiting to see if it held. */
  private soundAt: number | undefined;
  /** The browser refused sound; try again after a click or key press. */
  private blocked = false;
  private toggled = false;
  /** Times the sound went off again on this video. */
  private tries = 0;
  private vid: string | undefined;
  private unseenSince: number | undefined;

  constructor(private store: PreviewStore) {}

  /** The user clicked the preview's mute button (AC13); read on the next tick. */
  userToggledMute(): void {
    this.toggled = true;
  }

  /** A click or key press on the page: the browser may allow sound now. */
  gesture(): void {
    this.blocked = false;
    this.tries = 0;
  }

  stopUnseen(p: PreviewPlayer | undefined, now: number): void {
    const heardUnseen = !!p && (p.playing() || p.buffering()) && !p.muted() && !p.shown(); // D-054
    if (!heardUnseen) {
      this.unseenSince = undefined;
      return;
    }
    this.unseenSince ??= now;
    if (now - this.unseenSince < UNSEEN_MS) return;
    this.unseenSince = undefined;
    p.pause();
  }

  tick(p: PreviewPlayer | undefined, now: number): void {
    const vid = p?.videoId();
    if (!p || !vid) return;
    if (vid !== this.vid) {
      this.vid = vid;
      this.tries = 0;
    }
    if (this.toggled) {
      this.toggled = false;
      this.soundAt = undefined;
      this.store.setUserMuted(p.muted());
    }
    if (this.soundAt !== undefined) {
      // Muted again while playing: YouTube's start-up, or its fallback for a
      // refusal; tried again at once, taken as a refusal after a few times.
      if (p.playing() && p.muted()) {
        this.soundAt = undefined;
        if (++this.tries >= MAX_SOUND_TRIES) this.blocked = true;
      } else if (now - this.soundAt >= SOUND_CHECK_MS) {
        this.soundAt = undefined;
        // Still stuck paused while up, after YouTube's own short pause: refused.
        if (!p.playing() && !p.buffering() && p.shown()) {
          this.blocked = true;
          if (!p.muted()) p.mute();
          p.play();
        } else if (!p.muted()) this.tries = 0; // the sound held
      }
    }
    if (!p.playing() || !p.shown()) return; // D-054

    const t = p.time();
    const was = this.pos.get(vid);
    if (was !== undefined && t < RESTART_S && was - t > RESUME_GAP_S) p.seek(was);
    else this.pos.set(vid, t);

    if (this.soundAt === undefined && (this.store.wantSound?.() ?? true) && p.muted() && !this.blocked && !this.store.userMuted() && (this.store.canSound?.() ?? true)) {
      p.unMute();
      this.soundAt = now;
    }
  }
}
