// Comment danmaku on the watch page (F-12): the player button, the layer
// over the player and one Session per video. Nothing runs while the feature
// is off; while the button is off nothing is fetched and Gemini is not asked.

import { initLang, t, type MsgKey } from '@/core/i18n';
import { createLogger } from '@/core/log';
import { notify } from '@/core/notify';
import { servePageChecks } from '@/core/page-checks';
import { featureOn, getSettings, onSettingsChanged, saveSettings, type Settings } from '@/core/settings';
import type { AskResult } from '@/features/tldr/service';
import type { VideoInfo } from './bridge';
import { danmakuButton, type ButtonLook } from './button';
import { DanmakuCache } from './cache';
import { CHECK_VIDEO_ID, DANMAKU_PAGE_CHECKS } from './consts';
import { CommentFeed } from './feed';
import { overlay as makeOverlay } from './overlay';
import { composeText, type Composer, ownComment, postWaitMs, previewComment, recentPosts } from './post';
import { connectMain } from './rpc';
import { danmakuSay } from './say';
import { Session } from './session';

/** storage.local: when danmaku were posted, the last minute's (F-21-AC4). */
const SENT_KEY = 'danmaku/sent';

const sec = (ms?: number) => (ms === undefined ? '–' : (ms / 1000).toFixed(1));

/** What the button's tooltip says (first line = its label). */
function tipOf(s: Settings, session: Session | undefined, feed: CommentFeed | undefined, unsupported: MsgKey | undefined): string {
  const on = s.danmaku.active;
  const lines = [t(on ? 'dm.tip.on' : 'dm.tip.off')];
  if (!on) return lines.join('\n');
  if (unsupported) return [...lines, t(unsupported)].join('\n');
  if (feed) {
    if (feed.error) lines.push(t('dm.tip.error', { e: feed.error }));
    else if (feed.done && !feed.comments.length) lines.push(t('dm.tip.none'));
    else lines.push(t('dm.tip.panel', { n: feed.comments.length, total: feed.total ?? '…' }));
    return lines.join('\n');
  }
  if (!session) return lines.join('\n');
  if (session.phase === 'none') lines.push(t('dm.tip.none'));
  else if (session.phase === 'error') lines.push(t('dm.tip.error', { e: session.error }));
  else if (session.phase === 'fetching' && !session.slots.length) lines.push(t('dm.tip.fetching', { n: session.comments.length }));
  else {
    const m = session.mode();
    lines.push(t('dm.tip.ready', { n: session.comments.length, k: session.slots.length, mode: t(`dm.mode.${m.mode}` as MsgKey) }));
    if (!session.complete) lines.push(t('dm.tip.fetching', { n: session.comments.length }));
    if (session.aiPending) lines.push(t('dm.tip.placing', { n: session.aiPending }));
    if (m.fallback) lines.push(t(`dm.tip.fallback.${s.danmaku.params.ai.fallback}` as MsgKey, { why: t(`dm.why.${m.fallback}` as MsgKey) }));
  }
  if (s.danmaku.debug) {
    const tm = session.timing;
    lines.push(t('dm.tip.timing', {
      f: tm.cached ? t('dm.tip.cached') : sec(tm.fetchMs), p: tm.pages, a: sec(tm.firstAiMs), b: sec(tm.aiMs),
      x: tm.batches.map((b) => sec(b)).join(' / ') || '–',
    }));
  }
  return lines.join('\n');
}

export async function startDanmaku(): Promise<void> {
  const log = createLogger('danmaku');
  let settings = await getSettings();
  const rpc = connectMain();
  const cache = new DanmakuCache(() => settings.danmaku.params.cache.mb * 1024 * 1024);
  const layer = makeOverlay();
  let session: Session | undefined;
  /** Style 'panel': the comments panel's feed instead of a session (no danmaku, no Gemini). */
  let feed: CommentFeed | undefined;
  /** Why the current video gets nothing (live). */
  let unsupported: MsgKey | undefined;
  /** The video being followed, with or without a session (a live one has none). */
  let following: string | undefined;
  let enabled = false;
  /** Bumped on every navigation, so a slow lookup for the last video gives up. */
  let gen = 0;
  /** F-21: can the current video take our danmaku (fetched once per video, as the input appears). */
  let composer: Promise<Composer> | undefined;
  /** The video `composer` is for. */
  let composerVideo = '';
  /** F-21-AC4: when danmaku went out, from every tab (storage.local). */
  let sent: number[] = [];
  const loadSent = (v: unknown) => { sent = Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : []; };
  loadSent((await browser.storage.local.get(SENT_KEY).catch(() => ({})) as Record<string, unknown>)[SENT_KEY]);
  browser.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !(SENT_KEY in ch)) return;
    loadSent(ch[SENT_KEY]!.newValue);
    say.refresh();
  });

  const render = () => {
    const look: ButtonLook = {
      on: settings.danmaku.active,
      busy: feed ? feed.loading : !!session && ((session.phase === 'fetching') || !session.complete || session.aiPending > 0),
      dim: !!unsupported || session?.phase === 'none' || (!!feed?.done && !feed.comments.length),
      tip: tipOf(settings, session, feed, unsupported),
    };
    button.set(look);
    say.setShown(enabled && settings.danmaku.active && location.pathname === '/watch');
  };
  const button = danmakuButton(() => {
    void getSettings().then((s) => {
      s.danmaku.active = !s.danmaku.active;
      return saveSettings(s);
    }).catch((e) => log.error('saving the button state failed', e));
  });
  const blockedText = (c: Composer): string | undefined => ('blocked' in c ? t(c.blocked === 'signed-out' ? 'dm.say.signedOut' : 'dm.say.commentsOff') : undefined);
  const videoTime = () => document.querySelector<HTMLVideoElement>('#movie_player video')?.currentTime ?? 0;
  const say = danmakuSay({
    now: videoTime,
    wake: () => void rpc.wake().catch(() => {}),
    waitMs: () => postWaitMs(sent, Date.now(), settings.danmaku.params.post.perMinute),
    async send(sec, body) {
      const videoId = composerVideo;
      let c: Composer;
      let r: { id?: string; author?: string };
      try {
        c = await (composer ?? Promise.reject(new Error('no video')));
        if ('blocked' in c) throw new Error(blockedText(c));
        r = await rpc.post(c.params, composeText(sec, body));
      } catch (e) {
        // F-21-AC9: say so; the text stays in the input, nothing is retried.
        const msg = e instanceof Error ? e.message : String(e);
        log.warn(`posting a danmaku failed: ${msg}`);
        notify(t('dm.say.failed', { e: msg }), { error: true });
        throw e;
      }
      // Posted: count it, then show and keep it (F-21-AC3); a failure from here on is not "not sent".
      const now = Date.now();
      sent = [...recentPosts(sent, now), now];
      say.refresh();
      void browser.storage.local.set({ [SENT_KEY]: sent }).catch(() => {});
      const own = { body, ...r, avatar: 'avatar' in c ? c.avatar : undefined, now };
      const s = session;
      log.info(`${videoId}: posted a danmaku ${sec === undefined ? 'without a time' : `at ${Math.floor(sec)} s`}${r.id ? ` (${r.id})` : ''}`);
      if (sec === undefined) {
        // F-21-AC11: a preview at the moment it went out, if the video is still on.
        if (s?.videoId === videoId) s.addPreview(previewComment({ ...own, sec: videoTime() }));
        return;
      }
      const mine = ownComment({ ...own, sec });
      const keep = s?.videoId === videoId ? s.addMine(mine) : cache.addMine(videoId, mine);
      await keep.catch((e) => log.warn(`${videoId}: keeping our danmaku failed: ${String(e)}`));
    },
  });
  await initLang(render);

  const ask = (videoId: string, prompt: string) => browser.runtime.sendMessage({ type: 'YouTube+/dm-ask', videoId, prompt }) as Promise<AskResult>;
  const deps = {
    rpc, cache, log, ask,
    settings: () => settings,
    changed: (s: Session) => {
      if (s !== session) return;
      layer.setSlots(s.videoId, s.slots);
      render();
    },
  };

  const stopSession = () => {
    session?.stop();
    session = undefined;
    feed?.stop();
    feed = undefined;
    unsupported = undefined;
    following = undefined;
    layer.setSlots('', []);
    layer.setFeed(undefined);
    composer = undefined;
    say.reset();
    say.setBlocked(undefined);
  };

  /** The player's video once it is the one in the URL (the page may still be switching). */
  const videoInfo = async (videoId: string, my: number): Promise<VideoInfo | undefined> => {
    for (let i = 0; i < 40 && my === gen; i++) {
      const v = await rpc.video().catch(() => undefined);
      if (v?.videoId === videoId && v.duration > 0) return v;
      await new Promise((r) => setTimeout(r, 250));
    }
    return undefined;
  };

  /** Follow the watch page's video. Elsewhere (miniplayer) the session carries on. */
  const sync = async () => {
    if (!enabled || !settings.danmaku.active || location.pathname !== '/watch') return;
    const v = new URLSearchParams(location.search).get('v');
    if (!v || following === v) return;
    stopSession();
    following = v;
    const my = ++gen;
    render();
    const info = await videoInfo(v, my);
    if (my !== gen || !enabled || !settings.danmaku.active) return;
    if (!info) {
      following = undefined;
      log.warn(`${v}: the player did not report this video`);
      return;
    }
    if (info.live) {
      unsupported = 'dm.tip.live';
      say.setBlocked(t('dm.tip.live'));
      render();
      return;
    }
    const c = rpc.composer(v);
    composer = c;
    composerVideo = v;
    c.then((r) => {
      if (composer === c) say.setBlocked(blockedText(r));
    }, (e) => log.warn(`${v}: could not tell whether we can comment: ${e instanceof Error ? e.message : e}`));
    if (settings.danmaku.style === 'panel') {
      const f: CommentFeed = new CommentFeed(v, rpc, () => {
        if (f !== feed) return;
        layer.feedChanged();
        render();
      });
      feed = f;
      layer.setFeed(f); // the panel loads the first page
      render();
      return;
    }
    session = new Session(info, deps);
    render();
    session.run().catch((e) => log.error(`${v}: failed`, e));
  };
  const onNavigate = () => void sync();

  const apply = (next: Settings) => {
    const prev = settings;
    settings = next;
    const want = featureOn(next, 'danmaku');
    if (want && !enabled) {
      enabled = true;
      button.enable();
      say.enable();
      layer.enable();
      document.addEventListener('yt-navigate-finish', onNavigate);
    } else if (!want && enabled) {
      enabled = false;
      gen++;
      stopSession();
      document.removeEventListener('yt-navigate-finish', onNavigate);
      button.disable();
      say.disable();
      layer.disable();
      return;
    }
    if (!enabled) return;
    layer.setDisplay(next.danmaku.params.display, next.danmaku.debug, next.danmaku.style);
    const panelNow = next.danmaku.style === 'panel';
    if (!next.danmaku.active || panelNow !== (prev.danmaku.style === 'panel')) {
      // Off, or between the panel (a feed) and the danmaku styles (a session): start over.
      gen++;
      stopSession();
    } else if (session && (prev.danmaku.placement !== next.danmaku.placement || prev.danmaku.style !== next.danmaku.style
      || JSON.stringify(prev.danmaku.params) !== JSON.stringify(next.danmaku.params))) {
      session.settingsChanged();
    }
    render();
    void sync();
  };

  servePageChecks('danmaku', {
    [DANMAKU_PAGE_CHECKS[0]]: async () => {
      const w = await rpc.watch(CHECK_VIDEO_ID);
      if (!w.token) return { status: 'fail', detail: t('check.dm.noToken') };
      const page = await rpc.page(w.token, CHECK_VIDEO_ID);
      if (!page.comments.length) return { status: 'fail', detail: t('check.dm.noComments') };
      return { status: 'pass', detail: t('check.dm.got', { n: page.comments.length }) };
    },
  });

  apply(settings);
  onSettingsChanged(apply);
  log.debug(`started on ${location.pathname}`);
}
