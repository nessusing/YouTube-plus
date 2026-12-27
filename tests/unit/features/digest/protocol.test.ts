import { describe, expect, it } from 'vitest';
import { addedSource, artifactRows, askPrompt, audioParams, digestPrompt, frames, mapStatus, notebookSources, parseAnswer, parseDigest, parseQuota, speechLang, stripCitations } from '@/features/digest/protocol';
import { ANSWER, audioRow, frame, importCard, NOTEBOOK, quotaReply, reportRow, SOURCE, sourceRow } from './helpers';

describe('Notebook replies', () => {
  it('F-27-AC6 reads the data of our own reply, or the status it failed with', () => {
    expect(frames(frame('abc', ['x']), 'abc')).toEqual([{ data: ['x'] }]);
    expect(frames(frame('other', ['x']), 'abc')).toEqual([]);
    expect(frames(frame('abc', undefined, 8), 'abc')).toEqual([{ status: 8 }]);
    expect([16, 8, 5, 3, 13, undefined].map(mapStatus)).toEqual(['auth', 'quota', 'gone', 'protocol', 'transient', 'transient']);
  });

  it('F-27-AC6 a video added: its ID, state, title and channel', () => {
    const row = { id: SOURCE, status: 2, title: 'A talk about trams', channel: 'Street Level', videoId: 'aaaaaaaaaaa' };
    expect(addedSource([[sourceRow()]])).toEqual(row);
    expect(notebookSources([['name', [sourceRow(1)]]])).toEqual([{ ...row, status: 1 }]);
    expect(notebookSources([['name', null]])).toEqual([]);
  });

  it('F-27-AC8 finds the playable audio and its length; a report has its text', () => {
    expect(artifactRows([[audioRow('a1'), reportRow('r1', '# Hi')]])).toEqual([
      { id: 'a1', kind: 'audio', status: 3, text: undefined, url: 'https://lh3.googleusercontent.com/audio', seconds: 90 },
      { id: 'r1', kind: 'report', status: 3, text: '# Hi', url: undefined, seconds: undefined },
    ]);
  });

  it('F-27-AC8 one speaker is the Brief format, two hosts the short Deep Dive, in the report\'s language', () => {
    const opts = (v: 'brief' | 'dialogue') => ((audioParams(NOTEBOOK, SOURCE, v, 'ja')[2] as unknown[])[6] as unknown[])[1] as unknown[];
    expect([opts('brief')[1], opts('brief')[6], opts('brief')[4]]).toEqual([null, 2, 'ja']);
    expect([opts('dialogue')[1], opts('dialogue')[6]]).toEqual([1, 1]);
  });

  it('F-27-AC15 usage: what is left in the 5-hour window, when it resets, what each action takes', () => {
    expect(parseQuota(quotaReply())).toEqual({
      left: 86.23, resetAt: 1797982671000, cost: { chat: 0.1, report: 6.8, audio: 34.73 }, can: { chat: true, report: true, audio: true },
    });
    expect(parseQuota(quotaReply(83, 4, false))!.can).toEqual({ chat: true, report: true, audio: false });
  });

  it('F-27-AC15 the week used up counts, not the 5 hours; no meter: nothing', () => {
    expect(parseQuota(quotaReply(10, 100))).toMatchObject({ left: 0, resetAt: 1798533471000 });
    expect(parseQuota([1])).toBeUndefined();
    expect(parseQuota(null)).toBeUndefined();
  });
});

describe('the report text', () => {
  it('F-27-AC11 F-27-AC13 verdict, conclusion, sections and suggested questions come apart; no citation marks', () => {
    expect(parseDigest(ANSWER)).toEqual({
      enough: true, verdict: 'The digest covers every point of the talk.', lead: 'Trams pay off only on busy routes.',
      body: '## When a tram is right\n- A tram carries more people per driver than a bus.\n- It needs its own lane.',
      questions: ['When is a bus better?', 'What does it cost?'],
    });
  });

  it('F-27-AC11 says when the video itself is worth watching', () => {
    expect(parseDigest('**▶** 現場示範值得看。\n結論。\n\n## 一\n- 甲。')).toMatchObject({ enough: false, verdict: '現場示範值得看。', lead: '結論。', body: '## 一\n- 甲。' });
  });

  it('F-27-AC11 an answer in another shape is shown whole', () => {
    expect(parseDigest('# Title\n\nJust prose.\n\n## More\ntext')).toEqual({ body: 'Just prose.\n\n## More\ntext', questions: [] });
    expect(parseDigest('✔ ok\nno headings at all')).toMatchObject({ verdict: 'ok', body: 'no headings at all' });
  });

  it('F-27-AC11 links and years in brackets stay', () => {
    expect(stripCitations('a [1](https://x) b [2, 3] c [12-14]. [note]')).toBe('a [1](https://x) b c. [note]');
  });

  it('F-27-AC6 F-27-AC8 the video\'s language is asked for, and told from the text for the audio', () => {
    for (const m of ['chat', 'report'] as const) {
      expect(digestPrompt(m)).toContain('in the language the video is spoken in');
      expect(digestPrompt(m)).toContain('add no outside knowledge');
    }
    expect(digestPrompt('chat')).toContain('at most 600 words');
    expect(digestPrompt('report')).toContain('leaving out no topic');
    expect(speechLang('這個視頻說的是冬至與二十四節氣', 'zh')).toBe('zh-Hant');
    expect(speechLang('这个视频说的是冬至与二十四节气', 'zh')).toBe('zh-Hans');
    expect(speechLang('これは東京の電車の話です', 'ja')).toBe('ja');
    expect(speechLang('Trams are back', 'en')).toBe('en');
    expect(speechLang('Las tranvías vuelven', 'es')).toBe('es');
    expect(speechLang('???', 'und')).toBe('en');
  });
});

describe('web search', () => {
  const report = { id: 'src-report', title: 'Research Report: Trams', url: 'https://contribution.usercontent.google.com/x' };
  const wiki = { id: 'src-1', title: 'Tram - Wikipedia', url: 'https://en.wikipedia.org/wiki/Tram_(vehicle)' };

  it('F-27-AC20 the import card is not shown; its web pages become sources, without Notebook\'s own report', () => {
    const raw = `Built in **1881** [1].\n\n📥 The full research report is in the import card below.\n\n${importCard(report, wiki, wiki)}`;
    expect(parseAnswer(raw)).toEqual({ a: 'Built in **1881**.', sources: [{ title: wiki.title, url: wiki.url }] });
  });

  it('F-27-AC20 no half card while the answer arrives, nor when it is cut off; pages already linked are not listed twice', () => {
    const card = importCard(wiki);
    for (const n of [1, 5, 11, 40]) expect(parseAnswer(`In 1881.\n${card.slice(0, n)}`)).toEqual({ a: 'In 1881.' });
    expect(parseAnswer(`Where a < b`).a).toBe('Where a < b');
    expect(parseAnswer(`See [Tram](${wiki.url}).${card}`)).toEqual({ a: `See [Tram](${wiki.url}).` });
  });

  it('F-27-AC20 only web addresses become links', () => {
    expect(parseAnswer(`x${importCard({ id: 'a', title: 'bad', url: 'javascript:alert(1)' })}`)).toEqual({ a: 'x' });
  });

  it('F-27-AC20 on: search at once, without asking; off: the question alone, from the video', () => {
    const fresh = { digest: { body: 'B', questions: [] }, turns: [] };
    for (const p of [askPrompt('Why?', true), askPrompt('Why?', true, fresh)]) {
      expect(p).toMatch(/Why\?\n\nSearch the web for this now, without asking me first/);
    }
    expect(askPrompt('Why?', false)).toBe('Why?');
    expect(askPrompt('Why?', false, fresh)).toMatch(/from the video/);
    expect(askPrompt('Why?', false, fresh)).not.toMatch(/web/);
  });
});
