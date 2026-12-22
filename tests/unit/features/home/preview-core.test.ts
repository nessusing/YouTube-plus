import { describe, expect, it } from 'vitest';
import { MAX_SOUND_TRIES, MOVED_PX, PointerHold, PreviewKeeper, SOUND_CHECK_MS, UNSEEN_MS, type PreviewPlayer } from '@/features/home/preview-core';

/** YouTube's hover-preview player, as far as the keeper sees it. */
class FakePlayer implements PreviewPlayer {
  vid: string | undefined = 'a';
  isPlaying = true;
  t = 0;
  isMuted = true;
  calls: string[] = [];
  /** The browser refuses sound: unMute pauses the video. */
  blocksSound = false;
  /** The preview is up (the mouse is over the thumbnail). */
  isShown = true;
  isBuffering = false;
  buffering() { return this.isBuffering; }
  videoId() { return this.vid; }
  shown() { return this.isShown; }
  playing() { return this.isPlaying; }
  time() { return this.t; }
  muted() { return this.isMuted; }
  seek(s: number) { this.calls.push(`seek:${s}`); this.t = s; }
  mute() { this.calls.push('mute'); this.isMuted = true; }
  unMute() {
    this.calls.push('unMute');
    this.isMuted = false;
    if (this.blocksSound) this.isPlaying = false;
  }
  play() { this.calls.push('play'); this.isPlaying = true; }
  pause() { this.calls.push('pause'); this.isPlaying = false; }
}

function keeper(muted = false, canSound = () => true, sound = () => true) {
  const store = { v: muted };
  const k = new PreviewKeeper({ userMuted: () => store.v, setUserMuted: (v) => { store.v = v; }, canSound, wantSound: sound });
  return { k, store };
}
const AFTER = SOUND_CHECK_MS + 1;

describe('PreviewKeeper (F-26)', () => {
  it('F-26-AC10 turns the sound on when a preview starts muted', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    k.tick(p, 0);
    expect(p.calls).toContain('unMute');
    expect(p.isMuted).toBe(false);
  });

  it('F-26-AC10 sound on hover switched off: the preview stays muted as YouTube plays it', () => {
    let on = false;
    const { k } = keeper(false, () => true, () => on);
    const p = new FakePlayer();
    for (let t = 0; t < 3000; t += 250) k.tick(p, t);
    expect(p.calls).toEqual([]);
    expect(p.isMuted).toBe(true);
    on = true;
    k.tick(p, 3000);
    expect(p.calls).toEqual(['unMute']);
  });

  it('F-26-AC12 sound off still picks up where it was', () => {
    const { k } = keeper(false, () => true, () => false);
    const p = new FakePlayer();
    for (let t = 0; t <= 10; t++) { p.t = t; k.tick(p, t * 1000); }
    p.vid = 'b';
    p.t = 1;
    k.tick(p, 11_000);
    p.vid = 'a';
    p.t = 0.2;
    k.tick(p, 12_000);
    expect(p.calls).toEqual(['seek:10']);
  });

  it('F-26-AC10 leaves a preview that already has sound alone', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    p.isMuted = false;
    k.tick(p, 0);
    k.tick(p, 250);
    expect(p.calls).toEqual([]);
  });

  it('F-26-AC10 the browser refuses sound (video left paused): back to muted and playing, no retry until the user clicks or types', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    p.blocksSound = true;
    k.tick(p, 0);
    expect(p.isPlaying).toBe(false);
    // YouTube itself pauses for a moment when the sound goes on: wait before judging.
    k.tick(p, 250);
    expect(p.calls).toEqual(['unMute']);
    k.tick(p, AFTER);
    expect(p.isMuted).toBe(true);
    expect(p.isPlaying).toBe(true);
    p.calls = [];
    for (let t = AFTER + 250; t < 6000; t += 250) k.tick(p, t);
    expect(p.calls).toEqual([]);
    // A click on the page lets the browser play sound.
    p.blocksSound = false;
    k.gesture();
    k.tick(p, 6000);
    expect(p.calls).toContain('unMute');
    expect(p.isMuted).toBe(false);
  });

  it('F-26-AC10 YouTube mutes the preview again as it starts (a race, not a refusal): sound is tried again and stays on', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    k.tick(p, 0);
    p.isMuted = true; // YouTube's own start-up, right after ours
    k.tick(p, 250); // tried again at once, no 1.5 s of silence
    expect(p.calls).toEqual(['unMute', 'unMute']);
    expect(p.isMuted).toBe(false);
    for (let t = AFTER + 500; t < 2 * AFTER + 500; t += 250) k.tick(p, t);
    expect(p.calls).toEqual(['unMute', 'unMute']);
  });

  it('F-26-AC10 the start-up race on every visit to the same video never adds up to a refusal', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    let t = 0;
    for (let visit = 0; visit < 5; visit++) {
      p.isMuted = true; // each preview starts muted
      k.tick(p, t);
      p.isMuted = true; // YouTube's start-up mutes it again
      k.tick(p, t + 250);
      k.tick(p, t + 250 + AFTER); // the sound held
      t += 10_000;
    }
    expect(p.calls.filter((c) => c === 'unMute').length).toBe(10);
    expect(p.isMuted).toBe(false);
  });

  it('F-26-AC10 muted again every time (YouTube\'s fallback when the browser refuses): gives up after a few tries, playing muted', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    let t = 0;
    for (let i = 0; i < 10; i++) {
      k.tick(p, t);
      p.isMuted = true;
      t += AFTER;
    }
    expect(p.calls.filter((c) => c === 'unMute').length).toBe(MAX_SOUND_TRIES);
    expect(p.isPlaying).toBe(true);
    // Another video: still not retried until a click or key press.
    p.vid = 'b';
    k.tick(p, t + 250);
    expect(p.calls.filter((c) => c === 'unMute').length).toBe(MAX_SOUND_TRIES);
  });

  it('F-26-AC10 still buffering after the sound came on is not a refusal', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    k.tick(p, 0);
    p.isPlaying = false;
    p.isBuffering = true;
    k.tick(p, AFTER);
    expect(p.calls).toEqual(['unMute']);
    p.isBuffering = false;
    p.isPlaying = true;
    p.isMuted = true; // say it went muted later: still tried again, not blocked
    k.tick(p, AFTER + 250);
    expect(p.calls).toEqual(['unMute', 'unMute']);
  });

  it('F-26-AC10 no sound tried before the page may play it (no click or key yet)', () => {
    let may = false;
    const { k } = keeper(false, () => may);
    const p = new FakePlayer();
    k.tick(p, 0);
    k.tick(p, AFTER);
    expect(p.calls).toEqual([]);
    expect(p.isPlaying).toBe(true);
    may = true;
    k.tick(p, AFTER + 250);
    expect(p.calls).toEqual(['unMute']);
  });

  it('F-26-AC10 a pause after the sound came on (mouse moved away) is not taken as a refusal', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    k.tick(p, 0);
    k.tick(p, AFTER + 500);
    p.isPlaying = false;
    p.isShown = false;
    k.tick(p, AFTER + 750);
    expect(p.calls).toEqual(['unMute']);
  });

  it('F-26-AC10 the mouse leaves before the sound check: nothing restarted, sound tried again next time', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    k.tick(p, 0);
    p.isPlaying = false;
    p.isShown = false;
    k.tick(p, AFTER);
    expect(p.calls).toEqual(['unMute']);
    // Next preview, muted again for some reason.
    p.vid = 'b';
    p.isShown = true;
    p.isPlaying = true;
    p.isMuted = true;
    k.tick(p, AFTER + 250);
    expect(p.calls).toEqual(['unMute', 'unMute']);
  });

  it('F-26-AC10 a preview YouTube left playing out of sight never gets sound, nor is it moved to where it was', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    for (let t = 0; t <= 10; t++) { p.t = t; k.tick(p, t * 1000); }
    p.calls = [];
    p.isShown = false;
    p.isMuted = true;
    p.t = 0.2;
    for (let t = 11_000; t < 14_000; t += 250) k.tick(p, t);
    k.gesture();
    k.tick(p, 14_000);
    expect(p.calls).toEqual([]);
    p.isShown = true;
    k.tick(p, 14_250);
    expect(p.calls).toContain('unMute');
  });

  it('F-26-AC10 a preview heard but not seen is paused, after a moment and again if YouTube restarts it', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    p.isMuted = false;
    p.isShown = false;
    k.stopUnseen(p, 0);
    expect(p.calls).toEqual([]);
    k.stopUnseen(p, UNSEEN_MS);
    expect(p.calls).toEqual(['pause']);
    p.isPlaying = false;
    p.isBuffering = true;
    k.stopUnseen(p, 5000);
    k.stopUnseen(p, 5000 + UNSEEN_MS);
    expect(p.calls).toEqual(['pause', 'pause']);
  });

  it('F-26-AC10 a preview on screen, a muted one, or one shown again in time is not paused', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    p.isMuted = false;
    for (let t = 0; t < 3000; t += 250) k.stopUnseen(p, t);
    p.isShown = false;
    k.stopUnseen(p, 3000);
    p.isShown = true;
    k.stopUnseen(p, 3250);
    p.isShown = false;
    k.stopUnseen(p, 3000 + UNSEEN_MS);
    p.isMuted = true;
    for (let t = 4000; t < 7000; t += 250) k.stopUnseen(p, t);
    k.stopUnseen(undefined, 7000);
    expect(p.calls).toEqual([]);
  });

  it('F-26-AC11 does nothing when no preview plays (YouTube\'s "Playback in feeds" off)', () => {
    const { k } = keeper();
    k.tick(undefined, 0);
    const p = new FakePlayer();
    p.isPlaying = false;
    p.isShown = false;
    p.vid = undefined;
    k.tick(p, 250);
    k.tick(p, 500);
    expect(p.calls).toEqual([]);
  });

  it('F-26-AC12 coming back to a video picks up where it was', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    p.isMuted = false;
    for (let t = 0; t <= 12; t++) { p.t = t; k.tick(p, t * 1000); }
    // Another video.
    p.vid = 'b';
    for (let t = 0; t <= 3; t++) { p.t = t; k.tick(p, 13_000 + t * 1000); }
    // Back to the first one: YouTube starts it over.
    p.vid = 'a';
    p.t = 0.3;
    k.tick(p, 20_000);
    expect(p.calls).toEqual(['seek:12']);
    expect(p.t).toBe(12);
  });

  it('F-26-AC12 a video seen for the first time starts where YouTube starts it', () => {
    const { k } = keeper();
    const p = new FakePlayer();
    p.isMuted = false;
    p.t = 0.2;
    k.tick(p, 0);
    p.t = 1;
    k.tick(p, 1000);
    expect(p.calls.filter((c) => c.startsWith('seek'))).toEqual([]);
  });

  it('F-26-AC12 a new keeper (page reloaded) starts from the beginning', () => {
    const a = keeper().k;
    const p = new FakePlayer();
    p.isMuted = false;
    for (let t = 0; t <= 10; t++) { p.t = t; a.tick(p, t * 1000); }
    const b = keeper().k;
    p.t = 0.3;
    b.tick(p, 20_000);
    expect(p.calls).toEqual([]);
  });

  it('F-26-AC13 muted in the preview by the user: later previews stay muted', () => {
    const { k, store } = keeper();
    const p = new FakePlayer();
    k.tick(p, 0);
    expect(p.isMuted).toBe(false);
    // The user clicks the preview's mute button.
    p.isMuted = true;
    k.userToggledMute();
    k.tick(p, 250);
    expect(store.v).toBe(true);
    p.vid = 'b';
    p.calls = [];
    for (let t = 500; t < 3000; t += 250) k.tick(p, t);
    expect(p.calls).not.toContain('unMute');
    expect(p.isMuted).toBe(true);
  });

  it('F-26-AC13 unmuted again by the user: sound comes back on later previews', () => {
    const { k, store } = keeper(true);
    const p = new FakePlayer();
    k.tick(p, 0);
    expect(p.isMuted).toBe(true);
    p.isMuted = false;
    k.userToggledMute();
    k.tick(p, 250);
    expect(store.v).toBe(false);
    p.vid = 'b';
    p.isMuted = true;
    k.tick(p, 500);
    expect(p.isMuted).toBe(false);
  });
});

describe('PointerHold (F-26, D-055)', () => {
  it('F-26-AC10 holds from where the mouse was until it has really moved', () => {
    const h = new PointerHold();
    h.move(100, 100);
    expect(h.held).toBe(false);
    h.hold();
    expect(h.held).toBe(true);
    h.move(100 + MOVED_PX - 1, 100);
    expect(h.held).toBe(true);
    h.move(100 + MOVED_PX, 100);
    expect(h.held).toBe(false);
    h.move(100, 100);
    expect(h.held).toBe(false);
  });

  it('F-26-AC10 slow movement adds up from the starting point; an unknown one starts at the first move', () => {
    const h = new PointerHold();
    h.hold();
    h.move(50, 50);
    expect(h.held).toBe(true);
    for (let i = 1; i < MOVED_PX; i++) h.move(50, 50 + i);
    expect(h.held).toBe(true);
    h.move(50, 50 + MOVED_PX);
    expect(h.held).toBe(false);
  });
});
