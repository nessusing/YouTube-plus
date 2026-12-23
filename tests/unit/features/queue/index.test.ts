// @vitest-environment happy-dom
// startQueue's wiring: what the page script reports reaches the user and the log.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/core/i18n';
import { setLogSink } from '@/core/log';
import { startQueue } from '@/features/queue';
import { TAG } from '@/features/queue/bridge';
import { toasts } from '../../../support/toasts';

vi.mock('@/core/notify', () => import('../../../support/toasts'));

const logged: string[] = [];
const fromPage = (data: object) => window.dispatchEvent(new MessageEvent('message', { data: { tag: TAG, dir: 'toIso', ...data }, source: window as never }));

beforeAll(async () => {
  fakeBrowser.reset();
  sessionStorage.clear();
  setLogSink((entries) => logged.push(...entries.map((e) => `${e.level}: ${e.msg}`)));
  document.body.innerHTML = '<ytd-app></ytd-app>';
  const answers: Record<string, unknown> = { health: { app: true, ytcfg: true, takeover: true }, identity: { loggedIn: true, brand: false, key: 'k' } };
  vi.spyOn(window, 'postMessage').mockImplementation((m: unknown) => {
    const { dir, id, method } = m as { dir: string; id: number; method: string };
    if (dir === 'toMain') queueMicrotask(() => fromPage({ id, ok: true, result: answers[method] }));
  });
  await startQueue();
});

describe('reports from the page script', () => {
  it('F-17-AC1 a takeover that failed: a notice, and a log line with the menu and its command', () => {
    fromPage({ event: 'takeoverFailed', menu: 'sheet', command: '{"signal":"X"}' });
    expect(toasts.map((x) => x.text)).toEqual([t('queue.takeoverFailed', { name: '' })]);
    expect(logged.join('\n')).toMatch(/^warn: .*\(sheet\).*\{"signal":"X"\}$/m);
  });

  it('F-17-AC4 what the check found missing: a log line', () => {
    fromPage({ event: 'checked', missing: ['yt-playlist-manager.setPlaylistData'], absent: ['#movie_player'] });
    expect(logged.join('\n')).toMatch(/^warn: .*yt-playlist-manager\.setPlaylistData$/m);
    expect(logged.join('\n')).toMatch(/^info: .*#movie_player$/m);
  });
});
