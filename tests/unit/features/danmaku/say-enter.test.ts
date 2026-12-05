// @vitest-environment happy-dom
// F-21-AC12: where Enter puts the focus in the danmaku input, and where it stays the page's.
import { describe, expect, it } from 'vitest';
import { idle } from '@/features/danmaku/say';

describe('F-21-AC12 Enter takes the focus only from nothing that takes Enter', () => {
  document.body.innerHTML = `
    <div id="movie_player" role="region" tabindex="-1">
      <div class="html5-video-container"><video></video></div>
      <div class="ytp-progress-bar" role="slider" tabindex="0"></div>
      <button class="ytp-play-button"></button>
    </div>
    <a href="/x" id="link">x</a><input id="search"><div id="text" contenteditable="true"></div>
    <div id="comment-body"><span id="plain">text</span></div>
    <tp-yt-paper-button id="ytbtn" role="button"></tp-yt-paper-button>`;
  const $ = (s: string) => document.querySelector(s)!;

  it('F-21-AC12 the page, the player itself and its video: yes', () => {
    expect(idle(document.body)).toBe(true);
    expect(idle(document.documentElement)).toBe(true);
    expect(idle($('#movie_player'))).toBe(true);
    expect(idle($('video'))).toBe(true);
    expect(idle(undefined)).toBe(true);
  });

  it('F-21-AC12 YouTube\'s buttons, links, fields and the progress bar: no', () => {
    for (const s of ['.ytp-progress-bar', '.ytp-play-button', '#link', '#search', '#text', '#ytbtn']) expect(idle($(s)), s).toBe(false);
  });

  it('F-21-AC12 something focused elsewhere on the page: no', () => {
    expect(idle($('#plain'))).toBe(false);
  });
});
