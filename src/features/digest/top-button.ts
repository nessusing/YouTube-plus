// The report page's button in YouTube's top bar, left of ours for the queue and
// the avatar, with how many videos wait (F-27-AC4).

import { t } from '@/core/i18n';
import { tooltip } from '@/core/tooltip';
import { digestIcon } from './icon';

export const TOP_BUTTON_TAG = 'ytpp-digest-button';

const STYLE = `
  :host { all: initial; display: inline-flex; align-items: center; margin-right: 8px; }
  button { all: unset; box-sizing: border-box; position: relative; cursor: pointer; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; color: #0f0f0f; }
  button:hover { background: rgba(0,0,0,.1); }
  button:focus-visible { outline: 2px solid #065fd4; }
  span { position: absolute; top: 2px; left: 22px; min-width: 16px; box-sizing: border-box; padding: 0 4px; border-radius: 8px;
    background: #c00; color: #fff; font: 400 12px/16px Roboto, Arial, sans-serif; text-align: center; }
  span:empty { display: none; }
  :host-context(html[dark]) button { color: #fff; }
  :host-context(html[dark]) button:hover { background: rgba(255,255,255,.2); }
`;

export function topButton(onClick: () => void): { show(waiting: number): void; hide(): void } {
  let host: HTMLElement | undefined;
  let btn: HTMLButtonElement;
  let waiting: number | undefined;
  let mo: MutationObserver | undefined;

  const mount = () => {
    if (waiting === undefined) return;
    const end = document.querySelector('ytd-masthead #end');
    if (!end) return;
    if (!host) {
      host = document.createElement(TOP_BUTTON_TAG);
      const root = host.attachShadow({ mode: 'closed' });
      root.innerHTML = `<style>${STYLE}</style><button type="button"><span></span></button>`;
      btn = root.querySelector('button')!;
      btn.prepend(digestIcon());
      btn.addEventListener('click', onClick);
      tooltip(btn, () => btn.getAttribute('aria-label') ?? '');
    }
    if (!host.isConnected) {
      const before = end.querySelector('ytpp-queue-play') ?? end.querySelector('#avatar-btn')?.closest('ytd-topbar-menu-button-renderer');
      if (before) before.before(host);
      else end.prepend(host);
    }
    btn.querySelector('span')!.textContent = waiting ? String(Math.min(waiting, 99)) : '';
    btn.setAttribute('aria-label', waiting ? t('digest.buttonN', { n: waiting }) : t('feature.digest'));
    // Readable from outside the closed shadow root (e2e tests).
    host.dataset.count = String(waiting);
  };

  return {
    show(n) {
      waiting = n;
      mount();
      if (mo) return;
      mo = new MutationObserver(() => {
        if (!host?.isConnected) mount();
      });
      mo.observe(document.documentElement, { childList: true, subtree: true });
    },
    hide() {
      waiting = undefined;
      mo?.disconnect();
      mo = undefined;
      host?.remove();
    },
  };
}
