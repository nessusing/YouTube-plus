// Settings shared by all features (F-01). Feature-specific
// settings join this object as each feature lands. The queue's settings are
// kept per YouTube identity instead (features/queue/profiles.ts, F-05).

import type { DigestOptions } from '@/features/digest/types';
import { type DanmakuParams, DEFAULT_PARAMS, paramsWithDefaults } from '@/features/danmaku/params';

export type FeatureId = 'tldr' | 'queue' | 'player' | 'danmaku' | 'home' | 'digest';

/** UI language = YouTube's (core/youtube-lang.ts); TL;DR output is in each video's own language. */
export type Lang = 'en' | 'zh';

export function detectLang(): Lang {
  const l = typeof navigator !== 'undefined' ? navigator.language : 'en';
  return /^zh\b/i.test(l) ? 'zh' : 'en';
}
export const FEATURES: FeatureId[] = ['tldr', 'queue', 'digest', 'player', 'danmaku', 'home'];

export interface PlayerSettings {
  miniControls: boolean;
  freeDrag: boolean;
  stickyPlayer: boolean;
  backToTop: boolean;
  /** Loop button in the player (F-10); off by default. */
  loopButton: boolean;
  /** Minimize button in the miniplayer (F-07). */
  miniMinimize: boolean;
  /** Pop the miniplayer out to a Document PiP window (F-11): the button and the shortcut. */
  pip: boolean;
}

/** Keyboard shortcuts, as "Shift+I" (features/player/shortcut.ts); "" = none. */
export interface ShortcutSettings {
  /** Pop out / back in (F-11). */
  pip: string;
}

/** Caps on what we keep in storage.local (F-01-AC5). */
export interface StorageLimits {
  logMB: number;
  tldrCacheMB: number;
}

export interface TldrSettings {
  titleCheck: boolean;
  /** Google account number N in gemini.google.com/u/N (F-03 Q9) */
  account: number;
  prefetch: boolean;
  perHour: number;
  perDay: number;
  /** Videos per Gemini request (1 = one at a time). */
  batchSize: number;
}

/** Page notifications (F-02). The sideways position is per machine, in storage.local. */
export interface NotifySettings {
  position: 'bottom' | 'top';
  /** Shown at once, 1–5; the oldest goes first. */
  maxVisible: number;
  /** Seconds shown, 2–30: plain, with a button, error. */
  plainSec: number;
  actionSec: number;
  errorSec: number;
}

/**
 * How comments show (F-12): one caption-style card at a time at the top, single
 * lines flying right to left, or a panel on the player's right listing them all.
 */
export type DanmakuStyle = 'card' | 'fly' | 'panel';
export const DANMAKU_STYLES: DanmakuStyle[] = ['card', 'fly', 'panel'];

/** Comment danmaku (F-12). The feature switch is features.danmaku, off by default. */
export interface DanmakuSettings {
  /** The player button, remembered for every video like the captions button. */
  active: boolean;
  /** Where comments without timestamps go: spread locally or placed by Gemini. */
  placement: 'local' | 'ai';
  style: DanmakuStyle;
  /** Source label on each card, timings in the button's tooltip. */
  debug: boolean;
  params: DanmakuParams;
}

/** The watch page (F-24). */
export interface WatchSettings {
  /** The recommendations column scrolls itself. */
  autoScroll: boolean;
  /** Pixels per second, SCROLL_SPEED_MIN–SCROLL_SPEED_MAX. */
  scrollSpeed: number;
  /** Add the sidebar's "From <channel>" chip when YouTube has none (F-25). */
  fromChip: boolean;
}
/**
 * The compact home page (F-26). The feature switch is features.home, off by
 * default (it moves away from YouTube's own look, D-041).
 */
export interface HomeSettings {
  /** Card parts shown under the thumbnail (F-26-AC3); all off by default. */
  title: boolean;
  channel: boolean;
  /** Views and age. */
  stats: boolean;
  avatar: boolean;
  /** Videos per row: 0 = auto (about HOME_AUTO_WIDTH px each), else HOME_PER_ROW_MIN–MAX. */
  perRow: number;
  /** Pixels between cards in a row, HOME_GAP_MIN–MAX. */
  gap: number;
  /** Pixels between rows, HOME_GAP_MIN–MAX (D-043). */
  rowGap: number;
  rounded: boolean;
  hideMasthead: boolean;
  hideGuide: boolean;
  hideChips: boolean;
  /** The Shorts section; shown at twice the videos per row (F-26-AC14, D-043). */
  shorts: boolean;
  /** Hover previews turn their sound on (F-26-AC10, D-043). */
  sound: boolean;
}
export const HOME_PER_ROW_MIN = 3;
export const HOME_PER_ROW_MAX = 10;
export const HOME_GAP_MIN = 0;
export const HOME_GAP_MAX = 16;
export const SCROLL_SPEED_MIN = 5;
export const SCROLL_SPEED_MAX = 300;

export interface Settings {
  /** Master switch: when false, no feature runs. */
  enabled: boolean;
  lang: Lang;
  features: Record<FeatureId, boolean>;
  player: PlayerSettings;
  shortcuts: ShortcutSettings;
  tldr: TldrSettings;
  storage: StorageLimits;
  notify: NotifySettings;
  danmaku: DanmakuSettings;
  watch: WatchSettings;
  home: HomeSettings;
  /** Digest later (F-27): what a batch starts with. */
  digest: DigestOptions;
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  lang: 'en',
  features: { tldr: true, queue: true, player: true, danmaku: false, home: false, digest: true },
  player: { miniControls: true, freeDrag: true, stickyPlayer: true, backToTop: true, loopButton: false, miniMinimize: true, pip: true },
  shortcuts: { pip: 'Shift+I' },
  tldr: { titleCheck: true, account: 0, prefetch: true, perHour: 40, perDay: 200, batchSize: 5 },
  storage: { logMB: 2, tldrCacheMB: 5 },
  notify: { position: 'bottom', maxVisible: 3, plainSec: 4, actionSec: 6, errorSec: 8 },
  danmaku: { active: true, placement: 'local', style: 'card', debug: false, params: DEFAULT_PARAMS },
  watch: { autoScroll: true, scrollSpeed: 30, fromChip: true },
  home: {
    title: false, channel: false, stats: false, avatar: false,
    perRow: 0, gap: 4, rowGap: 4, rounded: false,
    hideMasthead: false, hideGuide: true, hideChips: true,
    shorts: false, sound: false,
  },
  digest: { text: 'chat', audio: false, voice: 'brief' },
};

/** A feature runs only when both the master switch and its own switch are on. */
export function featureOn(s: Settings, f: FeatureId): boolean {
  return s.enabled && s.features[f];
}

const KEY = 'settings';

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** Fill in defaults for anything missing, so old stored settings keep working after upgrades. */
export function withDefaults(stored: DeepPartial<Settings> | undefined): Settings {
  const s = stored ?? {};
  return {
    enabled: s.enabled !== false,
    lang: s.lang === 'en' || s.lang === 'zh' ? s.lang : detectLang(),
    features: { ...DEFAULT_SETTINGS.features, ...s.features },
    player: { ...DEFAULT_SETTINGS.player, ...s.player },
    shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ...s.shortcuts },
    tldr: { ...DEFAULT_SETTINGS.tldr, ...s.tldr },
    storage: { ...DEFAULT_SETTINGS.storage, ...s.storage },
    notify: { ...DEFAULT_SETTINGS.notify, ...s.notify },
    danmaku: {
      active: s.danmaku?.active !== false,
      placement: s.danmaku?.placement === 'ai' ? 'ai' : 'local',
      style: DANMAKU_STYLES.includes(s.danmaku?.style as DanmakuStyle) ? s.danmaku!.style as DanmakuStyle : 'card',
      debug: s.danmaku?.debug === true,
      params: paramsWithDefaults(s.danmaku?.params),
    },
    watch: {
      autoScroll: s.watch?.autoScroll !== false,
      scrollSpeed: validSpeed(s.watch?.scrollSpeed) ? s.watch!.scrollSpeed! : DEFAULT_SETTINGS.watch.scrollSpeed,
      fromChip: s.watch?.fromChip !== false,
    },
    home: homeWithDefaults(s.home),
    digest: {
      text: s.digest?.text === 'report' ? 'report' : 'chat',
      audio: s.digest?.audio === true,
      voice: s.digest?.voice === 'dialogue' ? 'dialogue' : 'brief',
    },
  };
}

function homeWithDefaults(h: DeepPartial<HomeSettings> | undefined): HomeSettings {
  const d = DEFAULT_SETTINGS.home;
  const bool = (k: keyof HomeSettings) => (typeof h?.[k] === 'boolean' ? h[k] as boolean : d[k] as boolean);
  const int = (v: unknown, ok: (n: number) => boolean, dflt: number) => (typeof v === 'number' && Number.isInteger(v) && ok(v) ? v : dflt);
  return {
    title: bool('title'), channel: bool('channel'), stats: bool('stats'), avatar: bool('avatar'),
    perRow: int(h?.perRow, (n) => n === 0 || (n >= HOME_PER_ROW_MIN && n <= HOME_PER_ROW_MAX), d.perRow),
    gap: int(h?.gap, (n) => n >= HOME_GAP_MIN && n <= HOME_GAP_MAX, d.gap),
    rowGap: int(h?.rowGap, (n) => n >= HOME_GAP_MIN && n <= HOME_GAP_MAX, d.rowGap),
    rounded: bool('rounded'),
    hideMasthead: bool('hideMasthead'), hideGuide: bool('hideGuide'), hideChips: bool('hideChips'),
    shorts: bool('shorts'), sound: bool('sound'),
  };
}

function validSpeed(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= SCROLL_SPEED_MIN && v <= SCROLL_SPEED_MAX;
}

export async function getSettings(): Promise<Settings> {
  const got = await browser.storage.sync.get(KEY);
  return withDefaults(got[KEY] as DeepPartial<Settings> | undefined);
}

export async function saveSettings(s: Settings): Promise<void> {
  await browser.storage.sync.set({ [KEY]: s });
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'sync' && KEY in changes) cb(withDefaults(changes[KEY].newValue as DeepPartial<Settings>));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
