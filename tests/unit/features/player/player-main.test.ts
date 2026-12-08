// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOOP_OFF_EVENT, LOOP_ON_EVENT, PIP_CMD_ATTR, PIP_CMD_EVENT, PIP_VID_ATTR } from '@/features/player/consts';
import { startPlayerMain } from '@/features/player/player-main';

vi.mock('@/features/player/from-chip', () => ({ startFromChip: vi.fn() }));

function player(api: Record<string, unknown>): void {
  document.body.innerHTML = '<div id="movie_player"><video></video></div>';
  Object.assign(document.getElementById('movie_player')!, api);
}
function cmd(c: string): void {
  document.documentElement.setAttribute(PIP_CMD_ATTR, c);
  document.dispatchEvent(new CustomEvent(PIP_CMD_EVENT));
}

beforeAll(() => startPlayerMain());
beforeEach(() => {
  document.body.innerHTML = '';
});

describe('player page script', () => {
  it('F-10-AC2 loop goes through the player API, so the right-click menu follows', () => {
    const setLoopVideo = vi.fn();
    player({ setLoopVideo });
    document.dispatchEvent(new CustomEvent(LOOP_ON_EVENT));
    document.dispatchEvent(new CustomEvent(LOOP_OFF_EVENT));
    expect(setLoopVideo.mock.calls).toEqual([[true], [false]]);
    player({});
    document.dispatchEvent(new CustomEvent(LOOP_ON_EVENT));
    expect(document.querySelector('video')!.loop).toBe(true);
  });

  it('F-11-AC3 PiP keys: play / pause, seek and volume stay in range, mute toggles', () => {
    let state = 1;
    let muted = true;
    const api = {
      getPlayerState: () => state,
      pauseVideo: vi.fn(),
      playVideo: vi.fn(),
      getCurrentTime: () => 3,
      getDuration: () => 10,
      seekTo: vi.fn(),
      getVolume: () => 98,
      setVolume: vi.fn(),
      isMuted: () => muted,
      mute: vi.fn(),
      unMute: vi.fn(),
      getVideoData: () => ({ video_id: 'abc' }),
    };
    player(api);
    cmd('toggle');
    expect(api.pauseVideo).toHaveBeenCalled();
    state = 2;
    cmd('toggle');
    expect(api.playVideo).toHaveBeenCalled();
    cmd('seek:-5');
    cmd('seek:30');
    expect(api.seekTo.mock.calls).toEqual([[0, true], [10, true]]);
    cmd('vol:5');
    expect(api.unMute).toHaveBeenCalledTimes(1);
    expect(api.setVolume).toHaveBeenCalledWith(100);
    cmd('mute');
    expect(api.unMute).toHaveBeenCalledTimes(2);
    muted = false;
    cmd('mute');
    expect(api.mute).toHaveBeenCalled();
    cmd('vid');
    expect(document.documentElement.getAttribute(PIP_VID_ATTR)).toBe('abc');
  });

  it('F-11-AC3 a failing or missing player never breaks the page', () => {
    cmd('toggle');
    player({
      getPlayerState: () => {
        throw new Error('boom');
      },
    });
    expect(() => cmd('toggle')).not.toThrow();
  });
});
