// @vitest-environment happy-dom
// F-12-AC15 and friends: one video's session against a fake page and cache.
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '@/core/log';
import { DEFAULT_SETTINGS, type Settings } from '@/core/settings';
import type { CacheEntry, DanmakuCache } from '@/features/danmaku/cache';
import type { MainRpc } from '@/features/danmaku/rpc';
import { Session } from '@/features/danmaku/session';
import { comment } from './helpers';

const info = { videoId: 'vid', title: 'A video', duration: 60, live: false };
const cs = Array.from({ length: 30 }, (_, k) => comment(`comment number ${k} is long enough`, { id: `c${k}`, likes: 30 - k }));

function setup(entry?: CacheEntry) {
  let settings: Settings = structuredClone(DEFAULT_SETTINGS);
  const saved: CacheEntry[] = [];
  const rpc = {
    watch: vi.fn(async () => ({ token: 't', heatmap: [] })),
    page: vi.fn(async () => ({ comments: cs, total: 30 })),
  } as unknown as MainRpc;
  const cache = { get: async () => entry, set: async (_: string, e: CacheEntry) => void saved.push(e) } as unknown as DanmakuCache;
  const session = new Session(info, { rpc, cache, log: createLogger('danmaku'), settings: () => settings, ask: vi.fn(), changed: () => {} });
  return { session, saved, rpc, set: (mut: (s: Settings) => void) => { settings = structuredClone(settings); mut(settings); session.settingsChanged(); } };
}

describe('F-12-AC15 what the cache keeps', () => {
  it('F-12-AC15 saves the title and length with the comments', async () => {
    const { session, saved } = setup();
    await session.run();
    expect(saved.at(-1)).toMatchObject({ title: 'A video', duration: 60, complete: true });
  });

  it('F-12-AC15 F-12-AC19 an entry from before gets them when the video is opened, still as old', async () => {
    const t = Date.now() - 3_600_000;
    const { session, saved, rpc } = setup({ t, used: t, total: 30, heatmap: [], comments: cs, complete: true });
    await session.run();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ t, title: 'A video', duration: 60 });
    expect(rpc.page).not.toHaveBeenCalled();
  });

  it('F-12-AC15 an entry that has them is not saved again', async () => {
    const t = Date.now();
    const { session, saved } = setup({ t, used: t, total: 30, heatmap: [], comments: cs, complete: true, title: 'A video', duration: 60 });
    await session.run();
    expect(saved).toEqual([]);
  });
});

describe('F-12-AC10 settings while playing', () => {
  it('F-12-AC10 F-12-AC13 rows apply at once; switching style lays the video out for that style', async () => {
    const { session, set } = setup();
    await session.run();
    const one = session.slots.length;
    set((s) => { s.danmaku.params.display.cardRows = 4; });
    expect(session.slots.length).toBeGreaterThan(one);
    set((s) => { s.danmaku.style = 'fly'; });
    expect(session.slots.every((x) => x.fly)).toBe(true);
    set((s) => { s.danmaku.style = 'card'; });
    expect(session.slots.some((x) => x.fly)).toBe(false);
  });
});

describe('F-21-AC3 our own danmaku', () => {
  const mine = comment('0:30 mine', { id: 'mine-1', mine: true });

  it('F-21-AC3 goes on the timeline at once and into the cache, apart from the fetched ones', async () => {
    const { session, saved } = setup();
    await session.run();
    await session.addMine(mine);
    expect(session.slots.some((s) => s.items.some((c) => c.id === 'mine-1'))).toBe(true);
    const e = saved.at(-1)!;
    expect(e.mine).toEqual([mine]);
    expect(e.comments.some((c) => c.mine)).toBe(false);
  });

  it('F-21-AC3 shows on a video with no comments yet', async () => {
    const { session, rpc } = setup();
    (rpc.page as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ comments: [], total: 0 });
    await session.run();
    expect(session.phase).toBe('none');
    await session.addMine(mine);
    expect(session.phase).toBe('ready');
    expect(session.slots.some((s) => s.items.some((c) => c.id === 'mine-1'))).toBe(true);
  });

  it('F-21-AC3 is still there from the cache, and after the comments are fetched again', async () => {
    const t = Date.now();
    const fresh = setup({ t, used: t, total: 30, heatmap: [], comments: cs, complete: true, title: 'A video', duration: 60, mine: [mine] });
    await fresh.session.run();
    expect(fresh.session.slots.some((s) => s.items.some((c) => c.id === 'mine-1'))).toBe(true);

    const old = Date.now() - 30 * 86_400_000;
    const stale = setup({ t: old, used: old, total: 30, heatmap: [], comments: cs, complete: true, mine: [mine] });
    // YouTube reads it back as an ordinary comment with the same text: shown once, as ours.
    (stale.rpc.page as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ comments: [...cs, comment('0:30 mine', { id: 'UgxReal' })], total: 31 });
    await stale.session.run();
    expect(stale.rpc.page).toHaveBeenCalled();
    const shown = stale.session.comments.filter((c) => c.text === '0:30 mine');
    expect(shown.map((c) => c.id)).toEqual(['mine-1']);
    expect(stale.saved.at(-1)!.mine).toEqual([mine]);
  });
});

describe('F-21-AC11 the preview of one without a timestamp', () => {
  const preview = comment('no time', { id: 'mine-2', mine: true, stamps: [{ sec: 30, start: 0, len: 0 }] });
  const on = (s: Session) => s.slots.filter((x) => x.items.some((c) => c.id === 'mine-2'));

  it('F-21-AC11 goes on the timeline at its moment, and is not cached', async () => {
    const { session, saved } = setup();
    await session.run();
    const before = saved.length;
    session.addPreview(preview);
    expect(on(session).map((s) => s.moment)).toEqual([30]);
    expect(saved).toHaveLength(before);
    // A later save (new settings, more Gemini results) leaves it out too.
    await session.addMine(comment('0:10 stamped', { id: 'mine-1', mine: true }));
    const e = saved.at(-1)!;
    expect(e.mine?.map((c) => c.id)).toEqual(['mine-1']);
    expect(e.comments.some((c) => c.id === 'mine-2')).toBe(false);
  });

  it('F-21-AC11 shows on a video with no comments yet', async () => {
    const { session, rpc } = setup();
    (rpc.page as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ comments: [], total: 0 });
    await session.run();
    session.addPreview(preview);
    expect(session.phase).toBe('ready');
    expect(on(session)).toHaveLength(1);
  });
});

describe('F-21-AC3 F-21-AC11 what was just posted shows, even with every row taken (D-048)', () => {
  /** The player at `t`, paused or not. */
  function at(t: number, paused: boolean) {
    history.replaceState(null, '', '/watch?v=vid');
    document.body.innerHTML = '<div id="movie_player"><video></video></div>';
    const v = document.querySelector('video')!;
    Object.defineProperty(v, 'currentTime', { value: t, configurable: true });
    Object.defineProperty(v, 'paused', { value: paused, configurable: true });
  }
  const showing = (s: Session, t: number) => s.slots.filter((x) => x.start <= t && t < x.start + x.durs.reduce((a, b) => a + b, 0));
  /** A moment a fetched comment's card is on screen. */
  const busy = (s: Session) => {
    const x = s.slots.find((x) => x.durs[0]! > 1.4 && !x.items.some((c) => c.mine))!;
    if (!x) throw new Error(JSON.stringify(s.slots.map((y) => [y.start, y.durs])));
    return x.start + 1;
  };

  it('F-21-AC3 typed a while ago and sent while another card is up: it shows now, the other one gives way', async () => {
    const { session } = setup();
    at(0, true);
    await session.run();
    const t = busy(session);
    at(t, false);
    const other = showing(session, t)[0]!;
    // Typing started 6 s before it went out.
    await session.addMine(comment(`0:${String(Math.floor(t - 6)).padStart(2, '0')} mine`, { id: 'mine-1', mine: true }));
    const shown = session.slots.find((x) => x.items.some((c) => c.id === 'mine-1') && x.pinned)!;
    expect(shown.start).toBeCloseTo(t + 0.25);
    expect(other.start + other.durs.reduce((a, b) => a + b)).toBeCloseTo(t + 0.25);
    // Laid out again (settings, more comments): it stays.
    session.settingsChanged();
    expect(session.slots).toContain(shown);
  });

  it('F-21-AC11 paused, one sent without a moment shows at once', async () => {
    const { session } = setup();
    at(0, true);
    await session.run();
    const t = busy(session);
    at(t, true);
    session.addPreview(comment('no time', { id: 'mine-2', mine: true, stamps: [{ sec: Math.floor(t), start: 0, len: 0 }] }));
    expect(showing(session, t).map((x) => x.items[0]!.id)).toEqual(['mine-2']);
  });

  it('F-21-AC3 flying: it goes in a lane at once', async () => {
    const { session, set } = setup();
    set((s) => { s.danmaku.style = 'fly'; s.danmaku.params.display.flyRows = 1; });
    at(0, true);
    await session.run();
    const t = busy(session);
    at(t, false);
    await session.addMine(comment('0:05 mine', { id: 'mine-1', mine: true }));
    const shown = session.slots.find((x) => x.items.some((c) => c.id === 'mine-1') && x.pinned)!;
    expect(shown.fly).toBeDefined();
    expect(shown.start).toBeGreaterThanOrEqual(t);
  });
});

describe('F-12-AC3 leaving the video stops what is not sent yet', () => {
  async function leaveAfter(asks: number) {
    vi.useFakeTimers();
    const settings: Settings = structuredClone(DEFAULT_SETTINGS);
    settings.danmaku.placement = 'ai';
    const rpc = {
      watch: async () => ({ token: 't', heatmap: [] }),
      page: async () => ({ comments: cs, total: 30 }),
    } as unknown as MainRpc;
    const cache = { get: async () => undefined, set: async () => {} } as unknown as DanmakuCache;
    // An answer that cannot be read: the batch is due again.
    const ask = vi.fn(async () => {
      if (ask.mock.calls.length >= asks) session.stop();
      return { ok: true as const, text: 'no json here', ms: 1 };
    });
    const session = new Session(info, { rpc, cache, log: createLogger('danmaku'), settings: () => settings, ask, changed: () => {} });
    void session.run();
    await vi.advanceTimersByTimeAsync(120_000);
    vi.useRealTimers();
    return ask.mock.calls.length;
  }

  it('F-12-AC3 left while the first answer was out: the retry is not sent', async () => {
    expect(await leaveAfter(1)).toBe(1);
  });

  it('F-12-AC3 left during the retry: the halves are not sent', async () => {
    expect(await leaveAfter(2)).toBe(2);
  });
});
