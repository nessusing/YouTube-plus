// @vitest-environment happy-dom
// F-12-AC14: the comments panel, drawn from a feed over a faked page script.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '@/core/i18n';
import type { Comment } from '@/features/danmaku/comments';
import { CommentFeed } from '@/features/danmaku/feed';
import { CommentPanel } from '@/features/danmaku/panel';
import type { MainRpc } from '@/features/danmaku/rpc';
import { comment } from './helpers';

const tick = () => new Promise((r) => setTimeout(r, 10));
const watch = vi.fn();
const page = vi.fn();
const seek = vi.fn();
let panel: CommentPanel;
let feed: CommentFeed;

const root = () => panel.host.shadowRoot!;
const texts = () => [...root().querySelectorAll('.text')].map((e) => e.textContent);
const button = (label: string) => [...root().querySelectorAll('button')].find((b) => b.textContent === label)!;
const foot = () => root().querySelector('.foot')!.textContent;
const open = async () => {
  feed = new CommentFeed('vid', { watch, page } as unknown as MainRpc, () => panel.update());
  panel.setFeed(feed);
  await tick();
};

beforeEach(() => {
  setLang('en');
  watch.mockReset().mockResolvedValue({ token: 'first', heatmap: [] });
  page.mockReset();
  seek.mockReset();
  document.body.innerHTML = '';
  panel = new CommentPanel(seek);
  document.body.append(panel.host);
});

describe('F-12-AC14 the list', () => {
  const first: Comment = comment('see 1:05 and again', { id: 'a', author: '@ann', likes: 1200, published: '3 months ago (edited)', stamps: [{ sec: 65, start: 4, len: 4 }] });

  it('F-12-AC14 shows every comment with author, age, likes and the total, filtering nothing', async () => {
    page.mockResolvedValue({ comments: [first, comment('x', { id: 'b' })], total: 57000 });
    await open();
    expect(texts()).toEqual(['see 1:05 and again', 'x']);
    expect(root().querySelector('.who')!.textContent).toBe('@ann');
    expect(root().querySelector('.meta')!.textContent).toBe(`@ann3 months ago${t('dm.panel.edited')}`);
    expect(root().querySelector('.likes')!.textContent).toBe('1.2K');
    expect(root().querySelector('.head small')!.textContent).toBe('57K');
    expect(foot()).toBe(t('dm.panel.end'));
  });

  it('F-12-AC14 a timestamp seeks; the click does not reach the player', async () => {
    page.mockResolvedValue({ comments: [first], total: 1 });
    await open();
    const player = vi.fn();
    document.body.addEventListener('click', player);
    root().querySelector<HTMLElement>('.stamp')!.click();
    expect(seek).toHaveBeenCalledWith(65);
    expect(player).not.toHaveBeenCalled();
  });

  it('F-12-AC14 scrolling to the end loads the next page, without repeats', async () => {
    // A list taller than its box: the end is not in sight until scrolled to.
    const list = root().querySelector<HTMLElement>('.list')!;
    Object.defineProperties(list, { scrollHeight: { value: 2000 }, clientHeight: { value: 500 } });
    page.mockResolvedValueOnce({ comments: [comment('one', { id: '1' })], total: 2, next: 'second' });
    await open();
    expect(page).toHaveBeenCalledTimes(1);
    page.mockResolvedValueOnce({ comments: [comment('one', { id: '1' }), comment('two', { id: '2' })] });
    list.scrollTop = 1200;
    list.dispatchEvent(new Event('scroll'));
    await tick();
    expect(page).toHaveBeenLastCalledWith('second', 'vid');
    expect(texts()).toEqual(['one', 'two']);
  });

  it('F-12-AC14 replies load when opened, one level down, and can be hidden again', async () => {
    page.mockResolvedValueOnce({ comments: [comment('top', { id: 'p', replies: 2, replyToken: 'rt' })], total: 1 });
    await open();
    expect(page).toHaveBeenCalledTimes(1);
    const label = t('dm.panel.replies', { n: '2' });
    page.mockResolvedValueOnce({ comments: [comment('reply', { id: 'r', level: 1 })], next: 'more' });
    button(label).click();
    await tick();
    expect(page).toHaveBeenLastCalledWith('rt', 'vid', 1);
    expect(texts()).toEqual(['top', 'reply']);
    expect(button(t('dm.panel.moreReplies'))).toBeDefined();
    button(t('dm.panel.hide')).click();
    expect(root().querySelector<HTMLElement>('.replies')!.hidden).toBe(true);
    button(label).click();
    expect(page).toHaveBeenCalledTimes(2);
  });

  it('F-12-AC14 a failed page says why and can be retried', async () => {
    page.mockRejectedValueOnce(new Error('HTTP 500'));
    await open();
    expect(foot()).toContain('HTTP 500');
    page.mockResolvedValueOnce({ comments: [comment('back', { id: 'z' })] });
    button(t('dm.panel.retry')).click();
    await tick();
    expect(texts()).toEqual(['back']);
  });

  it('F-12-AC14 no comments section: says so', async () => {
    watch.mockResolvedValue({ heatmap: [] });
    await open();
    expect(foot()).toBe(t('dm.panel.none'));
    expect(page).not.toHaveBeenCalled();
  });

  it('F-12-AC14 about a third of the player, between 260 and 440 px', () => {
    for (const [player, px] of [[400, '260px'], [1000, '320px'], [3000, '440px']] as const) {
      panel.layout(player);
      expect(panel.host.style.width).toBe(px);
    }
  });
});
