// @vitest-environment happy-dom
// F-01-AC10 (D-046): the player's buttons (F-07, F-10, F-11, F-12, F-21) look
// again only when the control bar's elements change, not as the clock ticks.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { playerChromeChanged } from '@/core/dom';

let records: MutationRecord[];
let mo: MutationObserver;
const changed = async () => {
  await Promise.resolve();
  records.push(...mo.takeRecords());
  const out = playerChromeChanged(records);
  records = [];
  return out;
};

beforeEach(() => {
  document.body.innerHTML = `<div id="movie_player">
    <div class="ytp-caption-window-container"></div>
    <div class="ytp-chrome-bottom">
      <div class="ytp-progress-bar-container"><div class="ytp-tooltip"><span class="text">0:00</span></div></div>
      <div class="ytp-left-controls"><span class="ytp-time-display"><span class="ytp-time-current">0:00</span></span></div>
      <div class="ytp-right-controls"><button class="ytp-subtitles-button"></button></div>
    </div></div>`;
  records = [];
  mo = new MutationObserver((r) => records.push(...r));
  mo.observe(document.querySelector('#movie_player')!, { childList: true, subtree: true });
});
afterEach(() => mo.disconnect());

describe('F-01-AC10 what wakes the player buttons', () => {
  it('F-01-AC10 the clock, the progress tooltip and captions do not', async () => {
    document.querySelector('.ytp-time-current')!.textContent = '0:01';
    document.querySelector('.ytp-tooltip .text')!.textContent = '1:23';
    document.querySelector('.ytp-caption-window-container')!.innerHTML = '<div class="caption-window"><span>hi</span></div>';
    expect(await changed()).toBe(false);
  });

  it('F-01-AC10 our own custom elements going in do not', async () => {
    document.querySelector('#movie_player')!.append(document.createElement('ytpp-tooltip'));
    expect(await changed()).toBe(false);
  });

  it('F-01-AC10 the control bar rebuilt, a button added or ours dropped do', async () => {
    const right = document.querySelector('.ytp-right-controls')!;
    right.append(Object.assign(document.createElement('button'), { className: 'ytpp-dm-btn' }));
    expect(await changed()).toBe(true);
    right.querySelector('.ytpp-dm-btn')!.remove();
    expect(await changed()).toBe(true);
    right.replaceChildren(document.createElement('button'));
    expect(await changed()).toBe(true);
  });
});
