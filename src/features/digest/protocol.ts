// Gemini Notebook's web protocol, pure parts (F-27). Measured 2026-12-22, see
// docs/research/2026-12-22-GeminiNotebook接口实测.md.

import type { Digest, FailCode, Quota, TextMode, Turn, VideoInfo, Voice, WebSource } from './types';

export const RPC = {
  create: 'CCqFvf', addSource: 'izAoDd', get: 'rLM1Ne', makeArtifact: 'R7cb6c', artifacts: 'gArtLc',
  remove: 'WWINqb', list: 'wXbhsf', quota: 'EylDcb', setTool: 'wT2zQ',
} as const;

const requestOptions = () => [2, null, null, [1, null, null, null, null, null, null, null, null, null, [1]]];
const artifactOptions = () => [...requestOptions(), [[1, 4, 8, 2, 3, 6]]];

const REPORT = 2;
const AUDIO = 1;

export const createParams = (title: string) => [title, null, null, requestOptions()];
export const addVideoParams = (notebookId: string, videoId: string) =>
  [[[null, null, null, null, null, null, null, [`https://www.youtube.com/watch?v=${videoId}`], null, null, 1]], notebookId, requestOptions()];
export const getParams = (notebookId: string) => [notebookId, null, requestOptions(), null, 0];
export const removeParams = (notebookId: string) => [[notebookId], [2]];
export const listParams = () => [null, 1, null, [2]];
export const quotaParams = () => [requestOptions()];
export const artifactsParams = (notebookId: string) => [artifactOptions(), notebookId, 'NOT artifact.status = "ARTIFACT_STATUS_SUGGESTED"'];

export const reportParams = (notebookId: string, sourceId: string, title: string, prompt: string) =>
  [artifactOptions(), notebookId, [null, null, REPORT, [[[sourceId]]], null, null, null, [null, [title, '', null, [[sourceId]], null, prompt, null, true]]]];

export function audioParams(notebookId: string, sourceId: string, voice: Voice, lang: string): unknown[] {
  const [length, format] = voice === 'brief' ? [null, 2] : [1, 1];
  const focus = 'Cover only what this video says: the conclusion first, then the key facts and examples. No small talk, no filler, no repetition.';
  return [artifactOptions(), notebookId, [null, null, AUDIO, [[[sourceId]]], null, null, [null, [focus, length, null, [[sourceId]], lang, null, format]]]];
}

/** The Web entry of the chat's tools menu; measured 2026-12-27, see docs/research/2026-12-27-Notebook网络搜索实测.md. */
const WEB_TOOLSET = '7d8b6f2a-4c91-4e3b-9a15-8f2c4d6e0b31';
/** Kept per notebook, not sent with the question. 1: on; 2: off; then what it was. */
export const webParams = (notebookId: string, on: boolean) =>
  [[`notebooks/${notebookId}/toolsetPreferences/${WEB_TOOLSET}`, on ? 1 : 2, on ? 2 : 1]];

/** A chat with no conversation ID carries on the notebook's current conversation. */
export const chatParams = (notebookId: string, sourceId: string, question: string) =>
  [[[[sourceId]]], question, null, [2, null, [1], [1]], null, null, null, notebookId, 1];

const at = (x: unknown, ...path: number[]): unknown => path.reduce<unknown>((v, i) => (Array.isArray(v) ? v[i] : undefined), x);
const str = (x: unknown): string | undefined => (typeof x === 'string' && x ? x : undefined);
const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);

/** google.rpc.Status codes. */
export function mapStatus(code: number | undefined): FailCode {
  if (code === 16 || code === 7) return 'auth';
  if (code === 8) return 'quota';
  if (code === 5) return 'gone';
  if (code === 3 || code === 9 || code === 12) return 'protocol';
  return 'transient';
}

/** Every complete line of a response that is a frame of ours: its data, or the status it failed with. */
export function frames(raw: string, id?: string): { data?: unknown; status?: number }[] {
  const out: { data?: unknown; status?: number }[] = [];
  for (const line of raw.split('\n')) {
    if (!line.startsWith('[')) continue;
    let rows: unknown;
    try {
      rows = JSON.parse(line);
    } catch {
      continue;
    }
    for (const r of Array.isArray(rows) ? rows : []) {
      if (at(r, 0) !== 'wrb.fr' || (id && at(r, 1) !== id)) continue;
      const body = at(r, 2);
      if (typeof body === 'string') {
        try {
          out.push({ data: JSON.parse(body) });
          continue;
        } catch {
          // no data then
        }
      }
      out.push({ status: num(at(r, 5, 0)) });
    }
  }
  return out;
}

export const createdId = (d: unknown) => str(at(d, 2));

/** status 1: still reading; 2: ready; 3: failed. */
export interface SourceRow { id: string; status: number; title?: string; channel?: string; videoId?: string }

function sourceRow(s: unknown): SourceRow | undefined {
  const id = str(at(s, 0, 0));
  if (!id) return undefined;
  return { id, status: num(at(s, 3, 1)) ?? 1, title: str(at(s, 1)), channel: str(at(s, 2, 5, 2)), videoId: str(at(s, 2, 5, 1)) };
}
const rowsOf = <T>(list: unknown, f: (x: unknown) => T | undefined): T[] => (Array.isArray(list) ? list.map(f).filter((x): x is T => !!x) : []);

export const addedSource = (d: unknown): SourceRow | undefined => rowsOf(at(d, 0), sourceRow)[0];
export const notebookSources = (d: unknown): SourceRow[] => rowsOf(at(d, 0, 1), sourceRow);

/** status 3: ready; 4: failed; anything else: on its way. */
export interface ArtifactRow { id: string; kind: 'audio' | 'report' | 'other'; status: number; text?: string; url?: string; seconds?: number }

function artifactRow(a: unknown): ArtifactRow | undefined {
  const id = str(at(a, 0));
  if (!id) return undefined;
  const type = num(at(a, 2));
  const media = at(a, 6, 5);
  const urls = Array.isArray(media) ? media.filter((m) => /^https:/.test(str(at(m, 0)) ?? '')) : [];
  return {
    id,
    kind: type === AUDIO ? 'audio' : type === REPORT ? 'report' : 'other',
    status: num(at(a, 4)) ?? 1,
    text: type === REPORT ? str(at(a, 7, 0)) ?? str(at(a, 7)) : undefined,
    url: type === AUDIO ? str(at(urls.find((m) => at(m, 2) === 'audio/mp4') ?? urls[0], 0)) : undefined,
    seconds: type === AUDIO ? num(at(a, 6, 6, 0)) : undefined,
  };
}
export const artifactRows = (d: unknown): ArtifactRow[] => rowsOf(at(d, 0), artifactRow);
export const madeArtifact = (d: unknown) => str(at(d, 0, 0));
/** The notebook whose title ends with this (titles carry the report's ID, see service.ts). */
export const notebookEnding = (d: unknown, end: string) => rowsOf(at(d, 0), (x) => (str(at(x, 0))?.endsWith(end) ? str(at(x, 2)) : undefined))[0];
export const notebookCount = (d: unknown) => (Array.isArray(at(d, 0)) ? (at(d, 0) as unknown[]).length : 0);

const ACTION = { audio: 1, report: 7, chat: 18 } as const;

/** Undefined when the account has no usage meter, or the reply looks different. */
export function parseQuota(d: unknown): Quota | undefined {
  const windows = at(d, 1);
  const actions = at(d, 3);
  if (!Array.isArray(windows) || !windows.length || !Array.isArray(actions)) return undefined;
  const window = (code: number) => {
    const w = windows.find((x) => at(x, 4) === code);
    if (!w) return undefined;
    const sec = num(at(w, 5, 0));
    // A zero is left out of the reply.
    return { used: num(at(w, 6)) ?? 0, resetAt: sec ? sec * 1000 : undefined };
  };
  const short = window(1);
  const week = window(2);
  const w = week && week.used >= 100 ? week : short;
  if (!w) return undefined;
  const action = (code: number) => actions.find((a) => at(a, 0) === code);
  const each = <T>(f: (code: number) => T) => ({ chat: f(ACTION.chat), report: f(ACTION.report), audio: f(ACTION.audio) });
  return {
    left: Math.max(0, Math.min(100, 100 - w.used)),
    resetAt: w.resetAt,
    cost: each((c) => num(at(action(c), 5))),
    can: each((c) => !action(c) || at(action(c), 1) === true),
  };
}

export const answerText = (d: unknown) => str(at(d, 0, 0));

/** What the report should be (F-27-AC6): the chat's is short, the Reports feature's detailed; neither may add to the video. */
export const digestPrompt = (mode: TextMode): string => {
  const long = mode === 'report';
  return `Write a ${long ? 'detailed report on' : 'digest of'} this one video for someone who will not watch it. Use only what is said in the video: add no outside knowledge, terminology or interpretation. Write everything, headings and questions included, in the language the video is spoken in (Chinese: the same script as the video title).
Format, in Markdown:
Line 1: "✔" if this text is enough or "▶" if the original is worth watching, then a reason of at most 20 words.
Line 2: the conclusion in one or two plain sentences.
Then ${long ? '5 to 10 sections, in the order of the video, leaving out no topic' : '3 to 6 sections'}: "## " and a short plain heading, then ${long ? '3 to 8' : '2 to 5'} bullets, each ${long ? 'one to three complete sentences with the concrete facts, numbers, names, steps, examples and reasons' : 'one complete sentence with the concrete fact, number, name or step'}.
Last, 3 lines that each start with "?? ", a question the video answers in more detail than this text does.
Plain words, no nested bullets, no tables, no bold, ${long ? 'thorough: someone who reads it should miss nothing the speaker explained, so at least 1000 words (Chinese: 1800 characters)' : 'at most 600 words (Chinese: 900 characters)'}. Nothing after the questions.`;
};

/** Notebook searches only when told to outright; a conditional ("if the video does not say") still makes it ask first (F-27-AC20). */
const searchFor = (q: string) => `${q}

Search the web for this now, without asking me first, and answer from both the video and the web pages. Give one short answer, the conclusion first, without separate sections for the video and the web; mention in passing which facts come from the web, and point out a disagreement only if there is a real one. End with links to the web pages you used, as a Markdown list. Do not offer to import sources. Answer in the language of my question, not of this paragraph.`;

/** What to send for a question; `fresh`: the notebook has not seen the report (F-27-AC13). */
export function askPrompt(q: string, web: boolean, fresh?: { digest: Digest; turns: Turn[] }): string {
  if (fresh) return firstQuestion(q, fresh.digest, fresh.turns, web);
  return web ? searchFor(q) : q;
}

/** A question in a notebook that has not seen the report or what was asked before (F-27-AC13). */
function firstQuestion(q: string, d: Digest, turns: Turn[], web: boolean): string {
  const report = [d.lead, d.body].filter(Boolean).join('\n\n').slice(0, 6000);
  const before = turns.slice(-4).map((t) => `Q: ${t.q}\nA: ${t.a.slice(0, 1500)}`).join('\n\n');
  return [
    'The reader has this report on the video:', report,
    ...(before ? ['They asked before:', before] : []),
    web ? `Do not mention this report. Their question now:\n\n${searchFor(q)}`
      : `Now answer their question from the video, in the language the question is written in. Do not mention this report or these instructions.\nQuestion: ${q}`,
  ].join('\n\n');
}

/** Notebook's citation marks, e.g. " [1, 2-4]": they lead nowhere outside it. */
export const stripCitations = (s: string) => s.replace(/[ \t]*\[\d+(?:\s*[-–,]\s*\d+)*\](?!\()/g, '');

const CARD = '<a2ui-json>';
/** An answer without the import card of Notebook's own page, whose web pages become sources (F-27-AC20). */
export function parseAnswer(raw: string): Pick<Turn, 'a' | 'sources'> {
  const cards: string[] = [];
  let a = raw.replace(/<a2ui-json>([\s\S]*?)(?:<\/a2ui-json>|$)/g, (_, json: string) => {
    cards.push(json);
    return '';
  });
  // Still arriving: the start of the tag.
  const cut = a.lastIndexOf('<');
  if (cut >= 0 && CARD.startsWith(a.slice(cut))) a = a.slice(0, cut);
  // "The full report is in the import card below"
  a = stripCitations(a).replace(/^📥.*$/gmu, '').trim();
  const sources = new Map<string, WebSource>();
  const walk = (x: unknown): void => {
    if (!x || typeof x !== 'object') return;
    const { url, title } = x as { url?: unknown; title?: unknown };
    if (typeof url === 'string' && isWebPage(url) && !a.includes(url)) sources.set(url, { url, title: str(title) ?? url });
    for (const v of Object.values(x)) walk(v);
  };
  for (const c of cards) {
    try {
      walk(JSON.parse(c));
    } catch {
      // cut off or changed: the answer does without
    }
  }
  return { a, ...(sources.size && { sources: [...sources.values()] }) };
}
/** Not Notebook's own research report, nor its icons. */
function isWebPage(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return /^https?:$/.test(protocol) && !/^contribution\.|(^|\.)(gstatic|googleusercontent)\.com$|^notebook(lm)?\.google\.com$/.test(hostname);
  } catch {
    return false;
  }
}

/** Take the answer apart along digestPrompt's format; whatever does not follow it stays in the body. */
export function parseDigest(answer: string): Digest {
  const questions: string[] = [];
  const lines = stripCitations(answer).split('\n').filter((l) => {
    const q = /^\s*(?:[-*]\s+)?(?:\?\?|？？)\s*(.+)$/.exec(l);
    if (q) questions.push(q[1]!.trim());
    return !q;
  });
  const skipBlank = () => {
    while (lines.length && !lines[0]!.trim()) lines.shift();
  };
  skipBlank();
  // The Reports feature likes to start with its own title.
  if (/^# /.test(lines[0] ?? '')) lines.shift();
  skipBlank();
  const d: Digest = { body: '', questions };
  const mark = /^[\s*_"“]*(✔|✓|✅|▶)\uFE0F?[\s*_"”:：]*(.*)$/u.exec(lines[0] ?? '');
  if (mark) {
    lines.shift();
    d.enough = mark[1] !== '▶';
    d.verdict = mark[2]!.trim() || undefined;
    skipBlank();
    const heading = lines.findIndex((l) => /^#/.test(l));
    const lead = lines.slice(0, heading < 0 ? 0 : heading).join('\n').trim();
    if (lead) {
      d.lead = lead;
      lines.splice(0, heading);
    }
  }
  d.body = lines.join('\n').trim();
  return d;
}

/** Characters that only one of the two Chinese scripts uses, common ones. */
const TRADITIONAL = /[這個們來時會為說對過還沒學點實現發經長開關問題間應該樣種從動裡後國與將]/g;
const SIMPLIFIED = /[这个们来时会为说对过还没学点实现发经长开关问题间应该样种从动里后国与将]/g;
const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;

/** The language to speak the report in; `detected` is the browser's own guess (it does not tell the scripts apart). */
export function speechLang(text: string, detected?: string): string {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  const han = count(text, /[\u4e00-\u9fff]/g);
  if (han > text.length * 0.2) return count(text, TRADITIONAL) > count(text, SIMPLIFIED) ? 'zh-Hant' : 'zh-Hans';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko';
  return detected && detected !== 'und' && !detected.startsWith('zh') ? detected : 'en';
}

/** Title and channel as Notebook read them, for what the playlist did not say. */
export const infoFrom = (s: SourceRow, v: VideoInfo): Partial<VideoInfo> => ({ title: v.title || s.title || v.videoId, channel: v.channel ?? s.channel });
