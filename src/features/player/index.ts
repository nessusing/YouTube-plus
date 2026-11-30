// Player feature (design part 4): wires the sub-features to settings.

import { initLang, t } from '@/core/i18n';
import type { Toggleable } from '@/core/dom';
import { createLogger } from '@/core/log';
import { servePageChecks } from '@/core/page-checks';
import { pipSupported, queryPlayerDom } from '@/core/pip-doc';
import { featureOn, getSettings, onSettingsChanged, type PlayerSettings, type Settings } from '@/core/settings';
import { backToTop } from './back-to-top';
import { loopButton } from './loop-button';
import { miniControls } from './mini-controls';
import { miniDrag } from './mini-drag';
import { miniMinimize } from './mini-minimize';
import { floatPlayer } from './float';
import { pip as pipPart } from './pip';
import { relatedScroll } from './related-scroll';
import { SEL } from './selectors';
import { notify } from '@/core/notify';
import { FROM_ALL_ATTR, FROM_FAILED_EVENT, FROM_LABEL_ATTR } from './consts';

import { PLAYER_PAGE_CHECKS } from './consts';

export async function startPlayer(): Promise<void> {
  // The back-to-top label is baked in when the button is built: rebuild it.
  await initLang(() => {
    if (document.documentElement.hasAttribute(FROM_LABEL_ATTR)) {
      document.documentElement.setAttribute(FROM_LABEL_ATTR, t('related.from'));
      document.documentElement.setAttribute(FROM_ALL_ATTR, t('related.all'));
    }
    loop.relabel();
    minimize.relabel();
    float.relabel();
    pip.relabel();
    if (!on.has('backToTop')) return;
    parts.backToTop.disable();
    parts.backToTop.enable();
  });
  const log = createLogger('player');
  const loop = loopButton();
  const minimize = miniMinimize(log);
  const float = floatPlayer(log);
  const pip = pipPart(log);
  const parts: Record<keyof PlayerSettings, Toggleable> = {
    miniControls: miniControls(),
    freeDrag: miniDrag(log),
    // Setting key kept from the sticky player it replaced (F-08).
    stickyPlayer: float,
    backToTop: backToTop(),
    loopButton: loop,
    miniMinimize: minimize,
    pip,
  };
  const on = new Set<keyof PlayerSettings>();
  // F-24: its own settings group (watch), so not one of the boolean parts.
  const related = relatedScroll(log);
  let relatedOn = false;

  const apply = (s: Settings) => {
    pip.setShortcut(s.shortcuts.pip);
    // F-25: the page side adds the "From <channel>" chip while these are set.
    const html = document.documentElement;
    if (featureOn(s, 'player') && s.watch.fromChip) {
      html.setAttribute(FROM_LABEL_ATTR, t('related.from'));
      html.setAttribute(FROM_ALL_ATTR, t('related.all'));
    } else {
      html.removeAttribute(FROM_LABEL_ATTR);
      html.removeAttribute(FROM_ALL_ATTR);
    }
    related.setSpeed(s.watch.scrollSpeed);
    const wantRelated = featureOn(s, 'player') && s.watch.autoScroll;
    try {
      if (wantRelated && !relatedOn) related.enable();
      else if (!wantRelated && relatedOn) related.disable();
      relatedOn = wantRelated;
    } catch (e) {
      log.error(`relatedScroll ${wantRelated ? 'enable' : 'disable'} failed`, e);
    }
    for (const k of Object.keys(parts) as (keyof PlayerSettings)[]) {
      const want = featureOn(s, 'player') && s.player[k];
      try {
        if (want && !on.has(k)) {
          parts[k].enable();
          on.add(k);
        } else if (!want && on.has(k)) {
          parts[k].disable();
          on.delete(k);
        }
      } catch (e) {
        log.error(`${k} ${want ? 'enable' : 'disable'} failed`, e);
      }
    }
  };

  servePageChecks('player', {
    [PLAYER_PAGE_CHECKS[0]]: () => {
      const missing = [SEL.moviePlayer, SEL.chromeBottom].filter((s) => !queryPlayerDom(s));
      return missing.length ? { status: 'fail', detail: t('check.player.barMissing', { x: missing.join(', ') }) } : { status: 'pass' };
    },
    [PLAYER_PAGE_CHECKS[3]]: () => (pipSupported() ? { status: 'pass' } : { status: 'warn', detail: t('check.player.pipMissing') }),
    [PLAYER_PAGE_CHECKS[1]]: () =>
      document.querySelector(SEL.miniplayer) && document.querySelector(SEL.app)
        ? { status: 'pass' }
        : { status: 'fail', detail: t('check.notFound', { x: SEL.miniplayer }) },
    [PLAYER_PAGE_CHECKS[2]]: () => {
      if (location.pathname !== '/watch') return { status: 'skip', detail: t('check.player.onWatch') };
      // The small window (F-08) floats this box; its parent holds the place in the page.
      const box = document.querySelector(SEL.floatBox);
      if (!box?.querySelector(SEL.moviePlayer)) return { status: 'fail', detail: t('check.notFound', { x: `${SEL.floatBox} ${SEL.moviePlayer}` }) };
      return { status: 'pass' };
    },
  });

  // F-25-AC6: loading more of the channel failed: say so. The first load failing
  // only means no chip; nothing was clicked, so just log it (D-037).
  document.addEventListener(FROM_FAILED_EVENT, (e) => {
    let f: { kind?: string; detail?: string } = {};
    try {
      f = JSON.parse(String((e as CustomEvent).detail));
    } catch {
      // keep {}
    }
    log.warn(`from chip: ${f.kind} failed`, f.detail);
    if (f.kind === 'more') notify(t('related.fromFailed'), { error: true });
  });

  apply(await getSettings());
  onSettingsChanged((s) => apply(s));
  log.debug(`started on ${location.pathname}`);
}
