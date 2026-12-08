// @vitest-environment happy-dom
// F-05: the top bar button.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { playButton } from '@/features/queue/play-button';

const host = () => document.querySelector<HTMLElement>('ytpp-queue-play');
const bar = '<ytd-masthead><div id="end"><ytd-topbar-menu-button-renderer><button id="avatar-btn"></button></ytd-topbar-menu-button-renderer></div></ytd-masthead>';

beforeEach(() => {
  document.body.innerHTML = bar;
});

describe('queue play button', () => {
  it('F-05-AC9 sits left of the avatar with the list name and count, and survives a re-render', async () => {
    const b = playButton(vi.fn());
    b.show('YouTube +', 3);
    expect(host()!.nextElementSibling!.querySelector('#avatar-btn')).not.toBeNull();
    expect(host()!.dataset).toMatchObject({ name: 'YouTube +', count: '3' });
    document.body.innerHTML = bar;
    await vi.waitFor(() => expect(host()).not.toBeNull());
    expect(host()!.dataset.count).toBe('3');
    b.hide();
    expect(host()).toBeNull();
    document.body.innerHTML = bar;
    await new Promise((r) => setTimeout(r, 0));
    expect(host()).toBeNull();
  });
});
