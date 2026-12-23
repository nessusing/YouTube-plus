// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/core/i18n';
import { setup } from '../../../support/queue-harness';

vi.mock('@/core/notify', () => import('../../../support/toasts'));

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
const PLAYLIST = { mode: 'playlist' as const, listId: 'PLq', listName: 'List PLq' };
const logged = (h: Awaited<ReturnType<typeof setup>>, level: string) => h.log.lines.filter((l) => l.level === level).map((l) => l.msg).join('\n');

describe('YouTube changed under us', () => {
  it('F-17-AC1 F-17-AC2 says so on the page once per tab, and logs every time', async () => {
    const h = await setup({ lists: { PLq: [] }, profile: PLAYLIST });
    h.ctl.onTakeoverFailed('menu', '{"signal":"X"}');
    h.ctl.onTakeoverFailed('menu', '{"signal":"Y"}');
    expect(h.toasts.map((x) => x.text)).toEqual([t('queue.takeoverFailed', { name: 'List PLq' })]);
    expect(logged(h, 'warn')).toContain('{"signal":"X"}');
    expect(logged(h, 'warn')).toContain('{"signal":"Y"}');
  });

  it('F-17-AC2 the page reloaded is still the same tab', async () => {
    const init = { lists: { PLq: [] }, profile: PLAYLIST };
    (await setup(init)).ctl.onTakeoverFailed('menu', '');
    const again = await setup({ ...init, sameTab: true });
    again.ctl.onTakeoverFailed('menu', '');
    expect(again.toasts).toHaveLength(0);
    const other = await setup(init);
    other.ctl.onTakeoverFailed('menu', '');
    expect(other.toasts).toHaveLength(1);
  });

  it('F-17-AC4 what is missing goes to the log only', async () => {
    const h = await setup({ lists: { PLq: [] }, profile: PLAYLIST });
    h.ctl.onChecked(['yt-playlist-manager.setPlaylistData'], ['#movie_player']);
    expect(logged(h, 'warn')).toContain('setPlaylistData');
    expect(logged(h, 'info')).toContain('#movie_player');
    expect(h.toasts).toHaveLength(0);
  });

  it('F-17-AC4 nothing to tell the channel by: the user is told, once', async () => {
    const h = await setup({ lists: { PLq: [] }, profile: PLAYLIST, before: (yt) => { delete (yt.me as { key?: string }).key; } });
    await h.ctl.refresh();
    expect(h.toasts.map((x) => x.text)).toEqual([t('queue.noIdentity')]);
  });

  it('F-17-AC4 the channel told without DATASYNC_ID: a line in the log', async () => {
    const h = await setup({ lists: { PLq: [] }, profile: PLAYLIST, before: (yt) => { yt.me.pieced = true; } });
    expect(logged(h, 'warn')).toContain('DATASYNC_ID is gone');
    expect(h.toasts).toHaveLength(0);
  });
});
