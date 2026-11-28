import { describe, expect, it } from 'vitest';
import { filterComments, ownText } from '@/features/danmaku/filter';
import { DEFAULT_PARAMS } from '@/features/danmaku/params';
import { comment } from './helpers';

const P = DEFAULT_PARAMS.comments; // minLength 12, cjkWeight 3
const run = (...cs: ReturnType<typeof comment>[]) => filterComments(cs, P);
const reasons = (r: ReturnType<typeof run>) => r.dropped.map((d) => [d.comment.text, d.reason]);

describe('filterComments', () => {
  it('F-12-AC5 drops links', () => {
    expect(reasons(run(comment('a long enough comment', { hasLink: true })))).toEqual([['a long enough comment', 'link']]);
  });

  it('F-12-AC5 drops pure emoji, custom emoji codes and member emoji', () => {
    const member = comment('❤❤❤', { images: [{ start: 0, len: 3, url: 'u', alt: '❤' }] });
    const r = run(comment('😂😂😂 !!! 👍🏽'), comment(':face-blue-smiling: :hand-pink-waving:'), member, comment('🇨🇦🇨🇦'));
    expect(r.kept).toEqual([]);
    expect(r.dropped.every((d) => d.reason === 'emoji')).toBe(true);
  });

  it('F-12-AC5 drops short comments, counting a CJK letter as three', () => {
    const r = run(comment('eleven char'), comment('twelve chars'), comment('哈哈哈'), comment('木蘭當戶織'));
    expect(r.kept.map((c) => c.text)).toEqual(['twelve chars', '木蘭當戶織']);
    expect(reasons(r)).toEqual([['eleven char', 'short'], ['哈哈哈', 'short']]);
  });

  it('F-12-AC5 does not count the timestamp as words', () => {
    expect(ownText(comment('2:35 so good'))).toBe('so good');
    expect(ownText(comment('2:35'))).toBe('');
  });

  it('F-12-AC5 a timestamped comment is not dropped as too short or pure emoji (D-035)', () => {
    const r = run(comment('2:35 so good'), comment('1:10 😂😂'), comment('0:42 哈哈'), comment('so good'), comment('😂😂'));
    expect(r.kept.map((c) => c.text)).toEqual(['2:35 so good', '1:10 😂😂', '0:42 哈哈']);
    expect(reasons(r)).toEqual([['so good', 'short'], ['😂😂', 'emoji']]);
  });

  it('F-12-AC5 a timestamped comment with a link is still dropped', () => {
    expect(reasons(run(comment('2:35 look', { hasLink: true })))).toEqual([['2:35 look', 'link']]);
  });

  it('F-12-AC5 timestamped duplicates count only at the same moment (D-035)', () => {
    const a = comment('2:35 太绝了', { id: 'a', likes: 1 });
    const b = comment('2:35 太绝了！', { id: 'b', likes: 9 });
    const c = comment('3:10 太绝了', { id: 'c' });
    const d = comment('太绝了，这一段真的太绝了', { id: 'd' });
    const r = run(a, b, c, d);
    expect(r.kept.map((x) => x.id)).toEqual(['b', 'c', 'd']);
    expect(r.dropped).toEqual([{ comment: a, reason: 'duplicate' }]);
  });

  it('F-21-AC3 our own danmaku is never dropped, and wins over its duplicate', () => {
    const mine = comment('2:35 好', { id: 'mine', mine: true });
    const same = comment('2:35 好', { id: 'theirs', likes: 99 });
    const link = comment('0:05 see https://example.com', { id: 'm2', mine: true, hasLink: true });
    const r = run(same, mine, link);
    expect(r.kept.map((x) => x.id)).toEqual(['mine', 'm2']);
    expect(r.dropped).toEqual([{ comment: same, reason: 'duplicate' }]);
  });

  it('F-12-AC5 keeps the most liked of duplicates, in the original order', () => {
    const a = comment('Never gonna give you up', { id: 'a', likes: 3 });
    const b = comment('other comment here', { id: 'b' });
    const c = comment('never gonna give you up!!! 😂', { id: 'c', likes: 50 });
    const r = run(a, b, c);
    expect(r.kept.map((x) => x.id)).toEqual(['b', 'c']);
    expect(r.dropped).toEqual([{ comment: a, reason: 'duplicate' }]);
  });
});
