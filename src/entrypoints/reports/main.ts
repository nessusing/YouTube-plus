// The Digest page (F-27): shows what the service worker stores and asks
// it for changes; it writes nothing itself.

import { getLang, initLang, t, type MsgKey } from '@/core/i18n';
import { getSettings } from '@/core/settings';
import { keysWithPrefix } from '@/core/storage-usage';
import { tooltip } from '@/core/tooltip';
import { audioStore } from '@/features/digest/audio-store';
import { digestIcon } from '@/features/digest/icon';
import { renderMarkdown } from '@/features/digest/markdown';
import { ASK_PORT, sendDigest, type AskReply, type AskRequest } from '@/features/digest/messages';
import {
  NOTEBOOK_LIMIT, NOTEBOOK_WARN_AT, QUEUE_KEY, REPORT_PREFIX, STATE_KEY, type DigestStatus, type FailCode, type FailedMap, type QueueSnapshot, type Quota,
  type Report, type TextMode, type VideoInfo, type Voice, type WebSource,
} from '@/features/digest/types';

await initLang(() => location.reload());
document.documentElement.lang = getLang() === 'zh' ? 'zh-CN' : 'en';
document.title = `${t('feature.digest')} - YouTube+`;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type Child = Node | string | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children.filter((c): c is Node | string => !!c));
  return e;
}
const ICONS = {
  play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z', close: 'M19 6.4 17.600 5 12 10.600 6.400 5 5 6.400l5.600 5.600L5 17.600 6.400 19l5.600-5.600 5.600 5.600 1.400-1.400-5.600-5.600z',
  audio: 'M12 3a9 9 0 0 0-9 9v7a2 2 0 0 0 2 2h4v-8H5v-1a7 7 0 0 1 14 0v1h-4v8h4a2 2 0 0 0 2-2v-7a9 9 0 0 0-9-9z',
  bin: 'M6 19c0 1.100.9 2 2 2h8a2 2 0 0 0 2-2V8H6zM8 10h8v9H8zM15.500 4l-1-1h-5l-1 1H5v2h14V4z',
  copy: 'M16 1H4a2 2 0 0 0-2 2v14h2V3h12zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11z',
  out: 'M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2zM14 3v2h3.600l-9.800 9.800 1.400 1.400L19 6.400V10h2V3z',
  back: 'M20 11H7.800l5.600-5.600L12 4l-8 8 8 8 1.400-1.400L7.800 13H20z', send: 'M3 20.500v-6.800L12 12 3 10.300V3.500L22 12z',
  redo: 'M17.600 6.400A8 8 0 1 0 19.700 14h-2.100A6 6 0 1 1 12 6c1.700 0 3.100.7 4.200 1.800L13 11h7V4z',
  more: 'M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  tune: 'M3 17v2h6v-2zM3 5v2h10V5zm10 16v-2h8v-2h-8v-2h-2v6zM7 9v2H3v2h4v2h2V9zm14 4v-2H11v2zm-6-4h2V7h4V5h-4V3h-2z',
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.900 6h-2.900a15.700 15.700 0 0 0-1.400-3.600A8 8 0 0 1 18.900 8zM12 4c.8 1.200 1.500 2.500 1.900 4h-3.800c.4-1.500 1.100-2.800 1.900-4zM4.300 14a8.200 8.200 0 0 1 0-4h3.400a16.500 16.500 0 0 0 0 4zm.8 2H8c.3 1.300.8 2.500 1.400 3.600A8 8 0 0 1 5.100 16zM8 8H5.100a8 8 0 0 1 4.300-3.600A15.700 15.700 0 0 0 8 8zm4 12c-.8-1.200-1.500-2.500-1.900-4h3.800c-.4 1.500-1.100 2.800-1.900 4zm2.300-6H9.700a14.700 14.700 0 0 1 0-4h4.600a14.700 14.700 0 0 1 0 4zm.3 5.600c.6-1.100 1.100-2.300 1.400-3.600h2.900a8 8 0 0 1-4.300 3.600zm1.800-5.600a16.500 16.500 0 0 0 0-4h3.400a8.200 8.200 0 0 1 0 4z',
  gear: 'M19.400 13a7.500 7.500 0 0 0 0-2l2.100-1.600-2-3.500-2.500 1a7.300 7.300 0 0 0-1.700-1L15 3.300h-4l-.4 2.600a7.300 7.300 0 0 0-1.700 1l-2.500-1-2 3.500L6.600 11a7.500 7.500 0 0 0 0 2l-2.100 1.600 2 3.500 2.500-1a7.300 7.300 0 0 0 1.700 1l.4 2.600h4l.4-2.600a7.300 7.300 0 0 0 1.700-1l2.500 1 2-3.500zM13 15.500a3.500 3.500 0 1 1 0-7 3.500 3.500 0 0 1 0 7z',
};
function icon(name: keyof typeof ICONS): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name]);
  svg.append(p);
  return svg;
}
const spinner = () => el('span', { className: 'spin' });
const pill = (label: string, onclick: () => void, ic?: keyof typeof ICONS, cls = '') => el('button', { type: 'button', className: `pill ${cls}`, onclick }, ic && icon(ic), label);
/** What it waits for before it can go on (F-27-AC21). */
const waitText = (code: FailCode) => t(code === 'auth' ? 'digest.wait.auth' : code === 'transient' ? 'digest.wait.reach' : 'digest.wait.refused');
const failText = (code: FailCode) => t(`digest.fail.${code}` as MsgKey);
const clock = (s: number) => {
  const m = Math.floor(s / 60);
  return `${m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};
const when = (ms: number) => {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : d.toLocaleDateString(getLang(), { month: 'short', day: 'numeric' });
};
const percent = (n: number) => (n < 1 ? '<1' : String(Math.round(n)));

// ---------- state ----------

const reports = new Map<string, Report>();
let queue: QueueSnapshot | undefined;
let failed: FailedMap = {};
let status: DigestStatus | undefined;
let noTab = false;
let tab: 'reports' | 'queue' = 'reports';
let current: string | undefined;
/** Waiting videos to generate or remove, and reports to delete. */
const picked = new Set<string>();
const pickedReports = new Set<string>();
/** Questions on their way: the answer so far, or why it failed. */
const asking = new Map<string, { q: string; text: string; error?: FailCode }>();
const settings = await getSettings();

const shown = () => [...reports.values()].filter((r) => !r.deletedAt).sort((a, b) => b.createdAt - a.createdAt);
const finished = () => shown().filter((r) => r.stage === 'done');
const report = () => {
  const r = current ? reports.get(current) : undefined;
  return r && !r.deletedAt ? r : undefined;
};
const waiting = () => {
  const making = new Set(shown().filter((r) => r.stage !== 'done').map((r) => r.videoId));
  return (queue?.items ?? []).filter((v) => !making.has(v.videoId));
};

async function load(): Promise<void> {
  const { keys } = await keysWithPrefix(REPORT_PREFIX);
  const got = await browser.storage.local.get([...keys, QUEUE_KEY, STATE_KEY]);
  for (const k of keys) if (got[k]) reports.set((got[k] as Report).id, got[k] as Report);
  queue = got[QUEUE_KEY] as QueueSnapshot | undefined;
  failed = (got[STATE_KEY] as { failed?: FailedMap } | undefined)?.failed ?? {};
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  let any = false;
  for (const [k, c] of Object.entries(changes)) {
    if (k.startsWith(REPORT_PREFIX)) {
      const id = k.slice(REPORT_PREFIX.length);
      const now = c.newValue as Report | undefined;
      const was = reports.get(id);
      if (now) reports.set(id, now);
      else reports.delete(id);
      if (now?.stage !== was?.stage || now?.audio?.state !== was?.audio?.state || now?.redo !== was?.redo) refreshStatusSoon();
    } else if (k === QUEUE_KEY) queue = c.newValue as QueueSnapshot | undefined;
    else if (k === STATE_KEY) failed = (c.newValue as { failed?: FailedMap } | undefined)?.failed ?? {};
    else continue;
    any = true;
  }
  if (any) render();
});

// ---------- notice at the bottom ----------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string, undo?: () => void): void {
  clearTimeout(toastTimer);
  const box = $('toast');
  box.replaceChildren(text, ...(undo ? [el('button', { type: 'button', textContent: t('digest.undo'), onclick: () => { box.hidden = true; undo(); } })] : []));
  box.hidden = false;
  toastTimer = setTimeout(() => (box.hidden = true), undo ? 7000 : 4000);
}

// ---------- the list ----------

function thumb(v: VideoInfo): HTMLElement {
  return el('span', { className: 'thumb' }, el('img', { src: `https://i.ytimg.com/vi/${encodeURIComponent(v.videoId)}/mqdefault.jpg`, alt: '', loading: 'lazy' }), v.length && el('span', { textContent: v.length }));
}

function unreadDot(): HTMLElement {
  const dot = el('span', { className: 'dot', role: 'img', ariaLabel: t('digest.unread') });
  tooltip(dot, () => t('digest.unread'));
  return dot;
}

function reportRow(r: Report): HTMLElement {
  const busy = r.stage !== 'done';
  const meta = busy
    ? [spinner(), r.waiting ? waitText(r.waiting) : t(`digest.stage.${r.stage}` as MsgKey)]
    : [r.unread && unreadDot(), r.channel && el('span', { textContent: r.channel }), el('span', { textContent: when(r.createdAt) }),
      r.audio?.state === 'ready' && icon('audio'), r.audio?.state === 'making' && spinner()];
  const row = el('div', { className: `row report${r.id === current ? ' current' : ''}${busy || r.unread ? '' : ' read'}` },
    pickBox(`pick-report-${r.id}`, r.title || r.videoId, pickedReports, r.id),
    el('button', { type: 'button', className: 'open', disabled: busy, onclick: () => select(r.id) },
      thumb(r), el('span', {}, el('strong', { textContent: r.title || r.videoId }), el('span', { className: 'meta' }, ...meta))));
  row.dataset.report = r.id;
  return row;
}

function pickBox(id: string, title: string, into: Set<string>, value: string): HTMLElement {
  const box = el('input', { type: 'checkbox', id, checked: into.has(value), ariaLabel: t('digest.selectOne', { x: title }) });
  box.addEventListener('change', () => {
    if (box.checked) into.add(value);
    else into.delete(value);
    renderBulk();
    renderMake();
  });
  return el('label', { className: 'pick' }, box);
}

function queueRow(v: VideoInfo): HTMLElement {
  const f = failed[v.videoId];
  return el('div', { className: 'row queued' }, pickBox(`pick-${v.videoId}`, v.title || v.videoId, picked, v.videoId),
    el('label', { className: 'open', htmlFor: `pick-${v.videoId}` }, thumb(v), el('span', {}, el('strong', { textContent: v.title || v.videoId }),
      el('span', { className: 'meta' }, f ? el('span', { className: 'bad', textContent: failText(f.code) }) : v.channel))),
    el('button', { type: 'button', className: 'drop', textContent: t('digest.remove'), onclick: () => dequeue([v.videoId]) }));
}

function dequeue(videoIds: string[]): void {
  for (const id of videoIds) picked.delete(id);
  if (queue) void sendDigest<'dequeue'>({ op: 'dequeue', from: { identity: queue.identity, listId: queue.listId }, videoIds });
}

/** What the current tab shows, and which of it is picked (F-27-AC14). */
function pickable(): { ids: string[]; set: Set<string> } {
  return tab === 'queue' ? { ids: waiting().map((v) => v.videoId), set: picked } : { ids: listed().map((r) => r.id), set: pickedReports };
}
function renderBulk(): void {
  const { ids, set } = pickable();
  for (const id of set) if (!ids.includes(id)) set.delete(id);
  $('bulk').hidden = !ids.length;
  const all = $<HTMLInputElement>('pick-all');
  all.checked = !!set.size && set.size === ids.length;
  all.indeterminate = !!set.size && set.size < ids.length;
  $('pick-text').textContent = set.size ? t('digest.selected', { n: set.size }) : t('digest.selectAll');
  $('bulk-delete').hidden = !set.size;
  $('bulk-delete').textContent = t(tab === 'queue' ? 'digest.remove' : 'digest.delete');
  $('list').classList.toggle('picking', !!set.size);
}

/** The reports the search leaves, newest first. */
function listed(): Report[] {
  const k = $<HTMLInputElement>('find').value.trim().toLowerCase();
  return shown().filter((r) => !k || [r.title, r.channel, r.digest?.lead, r.digest?.body].some((x) => x?.toLowerCase().includes(k)));
}

function renderList(): void {
  const items = waiting();
  $('tab-reports').textContent = t('digest.tab.reports', { n: finished().length });
  $('tab-queue').textContent = t('digest.tab.queue', { n: items.length });
  $('tab-reports').setAttribute('aria-selected', String(tab === 'reports'));
  $('tab-queue').setAttribute('aria-selected', String(tab === 'queue'));
  const list = $('list');
  const at = list.scrollTop;
  if (tab === 'queue') {
    list.replaceChildren(...(noTab ? [el('p', { className: 'empty' }, `${t('digest.noTab')} `, el('a', { href: 'https://www.youtube.com/', target: '_blank', textContent: t('digest.openYouTube') }))] : []),
      ...(items.length ? items.map(queueRow) : [el('p', { className: 'empty', textContent: t('digest.queueEmpty') })]));
  } else {
    const found = listed();
    list.replaceChildren(...(found.length ? found.map(reportRow) : [el('p', { className: 'empty', textContent: t($<HTMLInputElement>('find').value.trim() ? 'digest.noneFound' : 'digest.reportsEmpty') })]));
  }
  list.scrollTop = at;
  renderBulk();
}

const optText = $<HTMLSelectElement>('opt-text');
const optAudio = $<HTMLSelectElement>('opt-audio');
const cost = (k: keyof Quota['cost']) => status?.quota?.cost[k];

function renderMake(): void {
  $('make').hidden = tab !== 'queue';
  const ready = new Set(waiting().map((v) => v.videoId));
  for (const id of picked) if (!ready.has(id)) picked.delete(id);
  const n = picked.size;
  const text = cost(optText.value as TextMode);
  const audio = optAudio.value ? cost('audio') : 0;
  const total = text === undefined || audio === undefined ? undefined : n * (text + audio);
  const go = $<HTMLButtonElement>('go');
  go.disabled = !n || !status?.signedIn;
  go.textContent = !n ? t('digest.pickFirst') : total === undefined ? t('digest.go', { n }) : t('digest.goCost', { n, p: percent(total) });
}

/** The one just marked unread by hand: stays so until opened again. */
let keepUnread: string | undefined;
/** The newest opens by itself; it counts as read once scrolled or asked about. */
function seen(): void {
  const r = report();
  if (r?.unread && r.id !== keepUnread) void sendDigest<'unread'>({ op: 'unread', id: r.id, unread: false });
}
$('article').addEventListener('scroll', () => $('article').scrollTop > 0 && seen(), { passive: true });

function select(id: string): void {
  if (current !== id) askInput.value = '';
  current = id;
  $('main').classList.add('reading');
  keepUnread = undefined;
  seen();
  $('article').scrollTop = 0;
  render();
}

// ---------- the report ----------

/** A pill that opens a few choices. */
function menu(trigger: HTMLButtonElement, items: [string, () => void][]): HTMLElement {
  const box = el('div', { className: 'menu' }, trigger);
  const ul = el('ul', { hidden: true }, ...items.map(([label, run]) => el('li', {}, el('button', { type: 'button', textContent: label, onclick: () => { ul.hidden = true; run(); } }))));
  trigger.setAttribute('aria-haspopup', 'true');
  trigger.addEventListener('click', () => {
    const was = ul.hidden;
    closeMenus();
    ul.hidden = !was;
  });
  box.append(ul);
  return box;
}
const closeMenus = () => {
  for (const u of document.querySelectorAll<HTMLElement>('.menu ul')) u.hidden = true;
};
document.addEventListener('pointerdown', (e) => !(e.target as Element).closest('.menu') && closeMenus());
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMenus());

const withCost = (label: string, k: keyof Quota['cost']) => (cost(k) === undefined ? label : t('digest.about', { x: label, p: percent(cost(k)!) }));

function audioAction(r: Report): HTMLElement {
  const a = r.audio;
  if (a?.state === 'making') return el('button', { className: 'pill', disabled: true }, spinner(), t('digest.audioMaking'));
  if (a?.state === 'ready') return pill(`${t('digest.listen')} ${a.seconds ? clock(a.seconds) : ''}`, () => void listen(r), 'audio', playing?.id === r.id ? 'on' : '');
  return menu(pill(t(a?.state === 'error' ? 'digest.audioRetry' : 'digest.audioMake'), () => {}, 'audio'),
    (['brief', 'dialogue'] as Voice[]).map((v) => [withCost(t(`digest.voice.${v}`), 'audio'), () => void sendDigest<'audio'>({ op: 'audio', id: r.id, voice: v })]));
}

function plainText(r: Report): string {
  const d = r.digest!;
  return [r.title, `https://www.youtube.com/watch?v=${r.videoId}`, d.verdict, d.lead, d.body, ...r.chat.map((c) => [`## ${c.q}`, c.a, c.sources && `${t('digest.sources')}\n${c.sources.map((s) => `- [${s.title}](${s.url})`).join('\n')}`].filter(Boolean).join('\n\n'))].filter(Boolean).join('\n\n');
}

let drawn = '';
function renderArticle(): void {
  const r = report();
  // Drawn again only when something in it changed, so a menu or a selection in it survives.
  const key = JSON.stringify([r && { ...r, unread: false, chat: [], notebookId: '', sourceId: '', nbReady: false, primed: false, idleUntil: 0, creating: false }, status?.quota?.cost, playing?.id, finished().length > 0]);
  if (key === drawn) return;
  drawn = key;
  const box = $('report');
  if (!r?.digest) {
    box.replaceChildren(el('div', { className: 'center' }, el('span', { textContent: t(finished().length ? 'digest.pickReport' : 'digest.welcome') })));
    return;
  }
  const d = r.digest;
  const notes = [r.audio?.state === 'error' && r.audio.error && t('digest.audioFailed', { e: failText(r.audio.error) }), r.redoError && t('digest.redoFailed', { e: failText(r.redoError) })].filter(Boolean) as string[];
  const waits = [r.audio?.waiting && t('digest.audioWaiting', { x: waitText(r.audio.waiting) }), r.redo && r.waiting && t('digest.redoWaiting', { x: waitText(r.waiting) })].filter(Boolean) as string[];
  const textBox = el('div', {}, d.verdict || d.lead ? el('div', { className: 'lead' }, d.verdict && el('b', { textContent: `${t(d.enough ? 'digest.enough' : 'digest.watch')}${t('sep')}${d.verdict}` }), ...renderMarkdown(d.lead ?? '')) : undefined,
    el('div', { className: 'text' }, ...renderMarkdown(d.body)));
  if (r.lang) textBox.lang = r.lang;
  const redo = r.redo ? el('button', { className: 'pill', disabled: true }, spinner(), t('digest.redoing'))
    : menu(pill(t('digest.redo'), () => {}, 'redo'), (['chat', 'report'] as TextMode[]).map((m) => [withCost(t(`digest.mode.${m}`), m), () => void sendDigest<'redo'>({ op: 'redo', id: r.id, mode: m })]));
  const more = pill('', () => {}, 'more');
  more.setAttribute('aria-label', t('digest.more'));
  box.replaceChildren(
    pill(t('digest.back'), () => $('main').classList.remove('reading'), 'back', 'to-list'),
    el('div', { className: 'hero' }, thumb(r), el('div', {}, el('h1', { textContent: r.title || r.videoId }),
      el('div', { className: 'by', textContent: [r.channel, r.length && t('digest.videoLength', { x: r.length }), t('digest.madeAt', { x: when(r.createdAt) }), t(`digest.mode.${r.mode}`)].filter(Boolean).join(' · ') }))),
    el('div', { className: 'actions' }, audioAction(r),
      pill(t('digest.watchVideo'), () => void browser.tabs.create({ url: `https://www.youtube.com/watch?v=${r.videoId}` }), 'out'),
      pill(t('tip.copy'), () => void navigator.clipboard.writeText(plainText(report() ?? r)).then(() => toast(t('tip.copied'))), 'copy'),
      redo,
      pill(t('digest.delete'), () => removeReports([r.id]), 'bin'),
      menu(more, [
        [t('digest.markUnread'), () => { keepUnread = r.id; void sendDigest<'unread'>({ op: 'unread', id: r.id, unread: true }); }],
      ])),
    ...notes.map((x) => el('p', { className: 'bad', textContent: x })), ...waits.map((x) => el('p', { className: 'meta', textContent: x })), textBox);
}

function removeReports(ids: string[]): void {
  if (playing && ids.includes(playing.id)) stopAudio();
  const was = current;
  if (current && ids.includes(current)) {
    // The next one that stays, else the one before.
    const all = finished();
    const i = all.findIndex((x) => x.id === current);
    current = [...all.slice(i + 1), ...all.slice(0, i).reverse()].find((x) => !ids.includes(x.id))?.id;
    if (!current) $('main').classList.remove('reading');
  }
  for (const id of ids) {
    pickedReports.delete(id);
    void sendDigest<'delete'>({ op: 'delete', id });
  }
  toast(t('digest.deleted', { n: ids.length }), () => {
    for (const id of ids) void sendDigest<'undo'>({ op: 'undo', id });
    current = was;
  });
}

// ---------- follow-ups ----------

const askInput = $<HTMLInputElement>('ask-input');

/** The Web switch (F-27-AC20): on unless turned off, for every report. */
const WEB_KEY = 'digest-web';
const webSwitch = $<HTMLInputElement>('ask-web');
webSwitch.checked = localStorage.getItem(WEB_KEY) !== 'off';
webSwitch.addEventListener('change', () => localStorage.setItem(WEB_KEY, webSwitch.checked ? 'on' : 'off'));
$('ask-tools').addEventListener('click', () => {
  const was = $('ask-menu').hidden;
  closeMenus();
  $('ask-menu').hidden = !was;
});

function ask(q: string): void {
  const r = report();
  if (!r || !q || (asking.has(r.id) && !asking.get(r.id)!.error)) return;
  const turn: { q: string; text: string; error?: FailCode } = { q, text: '' };
  asking.set(r.id, turn);
  seen();
  renderTurns(true);
  const port = browser.runtime.connect({ name: ASK_PORT });
  const id = r.id;
  const end = (error?: FailCode) => {
    port.disconnect();
    if (error) turn.error = error;
    else asking.delete(id);
    renderTurns();
    refreshStatusSoon();
  };
  port.onMessage.addListener((m: AskReply) => {
    if ('text' in m) {
      turn.text = m.text;
      renderTurns();
    } else end('error' in m ? (m.error as FailCode) : undefined);
  });
  port.onDisconnect.addListener(() => asking.get(id) === turn && !turn.error && end('transient'));
  port.postMessage({ id, q, web: webSwitch.checked } satisfies AskRequest);
}

const sourceList = (sources: WebSource[]) => el('div', { className: 'sources' }, el('small', { textContent: t('digest.sources') }),
  el('ul', {}, ...sources.map((s) => el('li', {}, el('a', { href: s.url, target: '_blank', rel: 'noopener', textContent: s.title })))));

function renderTurns(toEnd = false): void {
  const r = report();
  $('ask').hidden = $('ask-form').hidden = !r?.digest;
  if (!r?.digest) return;
  const box = $('turns');
  // The answers are in the video's language, like the report.
  if (r.lang) box.lang = r.lang;
  else box.removeAttribute('lang');
  const pane = $('article');
  // An answer that grows is followed only by someone already at the end.
  const follow = toEnd || (asking.has(r.id) && pane.scrollHeight - pane.scrollTop - pane.clientHeight < 40);
  const now = asking.get(r.id);
  // Saved a moment before "done" arrives: not twice.
  const saved = now && !now.error && r.chat.at(-1)?.q === now.q && r.chat.at(-1)!.a.startsWith(now.text.slice(0, 20)) && now.text;
  const asked = new Set([...r.chat.map((c) => c.q), now?.q]);
  box.replaceChildren(
    ...r.chat.flatMap((c) => [el('div', { className: 'question', textContent: c.q }), el('div', { className: 'answer' }, ...renderMarkdown(c.a), c.sources && sourceList(c.sources))]),
    ...(now && !saved ? [el('div', { className: 'question', textContent: now.q }), el('div', { className: 'answer' }, ...renderMarkdown(now.text),
      now.error ? el('span', { className: 'bad', textContent: failText(now.error) }) : !now.text && el('span', { className: 'meta' }, spinner(), !r.nbReady && t('digest.opening')))] : []),
    el('div', { className: 'suggest' }, ...r.digest.questions.filter((q) => !asked.has(q)).map((q) => el('button', { type: 'button', textContent: q, onclick: () => ask(q) }))),
  );
  if (follow) pane.scrollTop = pane.scrollHeight;
  $<HTMLButtonElement>('ask-send').disabled = !!now && !now.error;
}
$('ask-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = askInput.value.trim();
  if ($<HTMLButtonElement>('ask-send').disabled) return;
  askInput.value = '';
  ask(q);
});

// ---------- audio (F-27-AC12) ----------

const audio = new Audio();
let playing: { id: string; title: string; channel?: string; url: string } | undefined;
const RATES = [1, 1.25, 1.5, 2];

async function listen(r: Report): Promise<void> {
  if (playing?.id === r.id) return void (audio.paused ? audio.play() : audio.pause());
  const blob = await audioStore.get(r.id);
  if (!blob) return toast(t('digest.audioGone'));
  const rate = audio.playbackRate;
  stopAudio();
  playing = { id: r.id, title: r.title, channel: r.channel, url: URL.createObjectURL(blob) };
  audio.src = playing.url;
  audio.defaultPlaybackRate = audio.playbackRate = rate;
  void audio.play();
  renderPlayer();
  renderArticle();
}
function stopAudio(): void {
  audio.pause();
  if (playing) URL.revokeObjectURL(playing.url);
  playing = undefined;
  renderPlayer();
}
function renderPlayer(): void {
  $('player').hidden = !playing;
  if (!playing) return;
  const total = Number.isFinite(audio.duration) ? audio.duration : (reports.get(playing.id)?.audio?.seconds ?? 0);
  const seek = $<HTMLInputElement>('seek');
  seek.max = String(Math.floor(total));
  seek.value = String(Math.floor(audio.currentTime));
  seek.style.setProperty('--played', `${total ? (audio.currentTime / total) * 100 : 0}%`);
  $('now-title').textContent = playing.title;
  $('now-time').textContent = [`${clock(audio.currentTime)} / ${clock(total)}`, playing.channel].filter(Boolean).join(' · ');
  $('rate').textContent = `${audio.playbackRate}×`;
  const play = $('play');
  if (play.dataset.paused !== String(audio.paused)) {
    play.dataset.paused = String(audio.paused);
    play.replaceChildren(icon(audio.paused ? 'play' : 'pause'));
    play.setAttribute('aria-label', t(audio.paused ? 'digest.play' : 'digest.pause'));
  }
}
for (const e of ['timeupdate', 'play', 'pause', 'loadedmetadata', 'ratechange', 'seeked']) audio.addEventListener(e, renderPlayer);
const jump = (to: number) => { audio.currentTime = Math.max(0, Math.min(to, audio.duration || 0)); };
$('seek').addEventListener('input', () => jump(Number($<HTMLInputElement>('seek').value)));
$('back10').addEventListener('click', () => jump(audio.currentTime - 10));
$('fwd30').addEventListener('click', () => jump(audio.currentTime + 30));
$('play').addEventListener('click', () => void (audio.paused ? audio.play() : audio.pause()));
$('rate').addEventListener('click', () => { audio.playbackRate = RATES[(RATES.indexOf(audio.playbackRate) + 1) % RATES.length]!; });
$('player-close').addEventListener('click', () => { stopAudio(); renderArticle(); });

// ---------- account and usage (F-27-AC15, F-27-AC16) ----------

function renderStatus(): void {
  const q = status?.quota;
  $('quota').hidden = !q;
  if (q) {
    $('quota-text').textContent = [t('digest.left', { n: Math.round(q.left) }), q.resetAt && q.left < 100 && t('digest.resets', { x: when(q.resetAt) })].filter(Boolean).join(' · ');
    $('quota-bar').style.width = `${q.left}%`;
  }
  const n = status?.notebooks ?? 0;
  const link = (href: string, label: string) => el('a', { href, target: '_blank', textContent: label });
  const notice = !status ? []
    : status.error === 'auth' ? [t('digest.fail.auth'), link(`https://notebook.google.com/?authuser=${settings.tldr.account}`, t('digest.signin'))]
    : status.error ? [failText(status.error)]
    : n >= NOTEBOOK_WARN_AT ? [t('digest.nearLimit', { n, max: NOTEBOOK_LIMIT }), link('https://notebook.google.com/', t('digest.openNotebooks'))] : [];
  $('notice').hidden = !notice.length;
  $('notice').replaceChildren(...notice);
}
async function refreshStatus(): Promise<void> {
  status = (await sendDigest<'status'>({ op: 'status' }).catch(() => undefined)) ?? status;
  render();
}
let statusTimer: ReturnType<typeof setTimeout> | undefined;
function refreshStatusSoon(): void {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => void refreshStatus(), 1500);
}
async function refreshQueue(): Promise<void> {
  const r = await sendDigest<'refresh'>({ op: 'refresh' }).catch(() => undefined);
  noTab = !r?.ok;
  renderList();
}

// ---------- theme (F-27-AC19) ----------

const THEMES = ['auto', 'paper', 'green', 'dark', 'youtube'] as const;
const THEME_KEY = 'digest-theme';
/** This machine's choice only, so it stays in the page's own storage. */
function setTheme(value: string | null): void {
  const theme = THEMES.find((x) => x === value) ?? 'auto';
  document.documentElement.dataset.theme = theme;
  $<HTMLSelectElement>('theme').value = theme;
}
$('theme').append(...THEMES.map((v) => el('option', { value: v, textContent: t(`digest.theme.${v}`) })));
$('theme').setAttribute('aria-label', t('digest.theme'));
tooltip($('theme'), () => t('digest.theme'));
$('theme').addEventListener('change', () => {
  const { value } = $<HTMLSelectElement>('theme');
  localStorage.setItem(THEME_KEY, value);
  setTheme(value);
});
setTheme(localStorage.getItem(THEME_KEY));

// ---------- everything together ----------

function render(): void {
  if (!report()) {
    // The newest one, except in a narrow window, where the list comes first.
    current = finished()[0]?.id;
    if (!current) $('main').classList.remove('reading');
  }
  renderList();
  renderMake();
  renderStatus();
  renderArticle();
  renderTurns();
}

$('name').append(digestIcon(20), t('feature.digest'));
tooltip($('quota'), () => t('digest.quotaHint'));
$<HTMLInputElement>('find').placeholder = t('digest.find');
$('find').setAttribute('aria-label', t('digest.find'));
$('find').addEventListener('input', () => { tab = 'reports'; render(); });
$('text-label').textContent = t('digest.opt.text');
$('audio-label').textContent = t('digest.opt.audio');
optText.append(...(['chat', 'report'] as TextMode[]).map((m) => el('option', { value: m, textContent: t(`digest.mode.${m}`) })));
optAudio.append(el('option', { value: '', textContent: t('digest.noAudio') }), ...(['brief', 'dialogue'] as Voice[]).map((v) => el('option', { value: v, textContent: t(`digest.voice.${v}`) })));
optText.value = settings.digest.text;
optAudio.value = settings.digest.audio ? settings.digest.voice : '';
optText.addEventListener('change', renderMake);
optAudio.addEventListener('change', renderMake);
for (const [id, name, label] of [['settings', 'gear', 'opt.settings'], ['ask-send', 'send', 'digest.send'], ['ask-tools', 'tune', 'digest.tools'], ['player-close', 'close', 'digest.close']] as const) {
  $(id).append(icon(name));
  $(id).setAttribute('aria-label', t(label));
}
$('back10').setAttribute('aria-label', t('digest.back10'));
$('fwd30').setAttribute('aria-label', t('digest.fwd30'));
$('seek').setAttribute('aria-label', t('digest.seek'));
$('web-label').append(icon('globe'), t('digest.web'));
$('ask-title').textContent = t('digest.askTitle');
askInput.placeholder = t('digest.askPlaceholder');
askInput.setAttribute('aria-label', t('digest.askPlaceholder'));
$('settings').addEventListener('click', () => void browser.runtime.sendMessage({ type: 'YouTube+/open-options', hash: 'digest' }));
$('tab-reports').addEventListener('click', () => { tab = 'reports'; render(); });
$('tab-queue').addEventListener('click', () => { tab = 'queue'; render(); void refreshQueue(); });
$('pick-all').addEventListener('change', () => {
  const { ids, set } = pickable();
  if ($<HTMLInputElement>('pick-all').checked) for (const id of ids) set.add(id);
  else set.clear();
  render();
});
$('bulk-delete').addEventListener('click', () => {
  const ids = [...pickable().set];
  if (tab === 'queue') dequeue(ids);
  else removeReports(ids);
});
$('go').addEventListener('click', () => {
  const videos = waiting().filter((v) => picked.has(v.videoId));
  if (!videos.length) return;
  const from = queue && { identity: queue.identity, listId: queue.listId };
  picked.clear();
  void sendDigest<'start'>({ op: 'start', videos, from, options: { text: optText.value as TextMode, audio: !!optAudio.value, voice: (optAudio.value || settings.digest.voice) as Voice } });
  tab = 'reports';
  render();
});
// Back from signing in, or from adding videos on YouTube.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  void refreshQueue();
  refreshStatusSoon();
});

await load();
if (!finished().length && waiting().length) tab = 'queue';
render();
void refreshStatus();
void refreshQueue();
