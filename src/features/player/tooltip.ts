// The player's own tooltip markup, so its styles apply; the player never shows
// tooltips for our buttons (F-10, F-07).

export interface PlayerTooltip {
  el: HTMLElement;
  text: HTMLElement;
}

export function playerTooltip(cls: string): PlayerTooltip {
  const el = document.createElement('div');
  el.className = `ytp-tooltip ytp-bottom ${cls}`;
  el.style.maxWidth = '300px';
  el.style.display = 'none';
  const wrap = document.createElement('div');
  wrap.className = 'ytp-tooltip-text-wrapper';
  wrap.setAttribute('aria-hidden', 'true');
  const bottom = document.createElement('div');
  bottom.className = 'ytp-tooltip-bottom-text';
  const text = document.createElement('span');
  text.className = 'ytp-tooltip-text';
  bottom.append(text);
  wrap.append(bottom);
  el.append(wrap);
  return { el, text };
}

/** Gap between a tooltip and its button, as the player's own (measured for F-10). */
const TIP_GAP = 22;
const TIP_EDGE = 12;

/** Show it centred above `anchor`, kept inside the player. */
export function showAbove(tip: PlayerTooltip, anchor: Element, player: Element, text: string): void {
  if (tip.el.parentElement !== player) player.append(tip.el);
  tip.text.style.whiteSpace = 'pre-line';
  tip.text.textContent = text;
  tip.el.style.display = '';
  const p = player.getBoundingClientRect();
  const r = anchor.getBoundingClientRect();
  const w = tip.el.offsetWidth;
  const h = tip.el.offsetHeight;
  tip.el.style.left = `${Math.round(Math.max(TIP_EDGE, Math.min(r.left - p.left + r.width / 2 - w / 2, p.width - TIP_EDGE - w)))}px`;
  tip.el.style.top = `${Math.round(r.top - p.top - TIP_GAP - h)}px`;
}
