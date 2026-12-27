// @vitest-environment happy-dom
// The Digest page (F-27), loaded once against a fake browser whose
// service worker only records what it is asked.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setLang } from '@/core/i18n';
import { saveSettings, withDefaults } from '@/core/settings';
import { QUEUE_KEY, REPORT_PREFIX, STATE_KEY, type DigestStatus, type Report } from '@/features/digest/types';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const byText = (sel: string, text: string | RegExp) => all(sel).find((e) => (typeof text === 'string' ? e.textContent === text : text.test(e.textContent ?? '')))!;
const tick = () => new Promise((r) => setTimeout(r, 20));
const sent: Record<string, unknown>[] = [];
const last = (op: string) => sent.filter((m) => m.op === op).at(-1);

const report = (id: string, over: Partial<Report> = {}): Report => ({
  id, videoId: `video-${id}`, title: `Title ${id}`, channel: 'Chan', length: '10:00', createdAt: Number(id.slice(1)), stage: 'done', mode: 'chat', unread: false, chat: [],
  notebookId: `nb-${id}`, sourceId: 's', digest: { enough: true, verdict: 'All here.', lead: `Lead ${id}`, body: '## Part\n- fact', questions: ['Why so?'] }, ...over,
});
const put = async (...rs: Report[]) => {
  await fakeBrowser.storage.local.set(Object.fromEntries(rs.map((r) => [REPORT_PREFIX + r.id, r])));
  await tick();
};
let status: DigestStatus = {
  signedIn: true, notebooks: 5, quota: { left: 72.4, resetAt: Date.now() + 3_600_000, cost: { chat: 0.1, report: 6.8, audio: 34.7 }, can: { chat: true, report: true, audio: true } },
};
const showAgain = async () => {
  document.dispatchEvent(new Event('visibilitychange'));
  await new Promise((r) => setTimeout(r, 1600));
};
let ports: { sent: unknown[]; reply(m: unknown): void }[];

beforeAll(async () => {
  fakeBrowser.reset();
  setLang('en');
  const s = withDefaults(undefined);
  s.lang = 'en';
  await saveSettings(s);
  ports = [];
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((async (m: Record<string, unknown>) => {
    sent.push(m);
    return m.op === 'status' ? status : m.op === 'refresh' ? { tab: false, ok: false } : undefined;
  }) as never);
  vi.spyOn(fakeBrowser.runtime, 'connect').mockImplementation((() => {
    let cb: (m: unknown) => void = () => {};
    const p = { sent: [] as unknown[], reply: (m: unknown) => cb(m) };
    ports.push(p);
    return { postMessage: (m: unknown) => p.sent.push(m), disconnect: () => {}, onMessage: { addListener: (f: typeof cb) => { cb = f; } }, onDisconnect: { addListener: () => {} } };
  }) as never);
  const video = (id: string) => ({ videoId: id, title: `Video ${id}`, channel: 'C', length: '5:00' });
  await fakeBrowser.storage.local.set({
    [`${REPORT_PREFIX}r1`]: report('r1'), [`${REPORT_PREFIX}r2`]: report('r2', { unread: true }),
    [QUEUE_KEY]: { identity: 'me', listId: 'PL1', items: [video('q1'), video('q2'), video('q3')], at: 1 },
    [STATE_KEY]: { failed: { q3: { code: 'source', at: 1 } } },
  });
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(readFileSync('src/entrypoints/reports/index.html', 'utf8'))![1]!.replace(/<script[\s\S]*?<\/script>/, '');
  await import('@/entrypoints/reports/main');
  await tick();
});
afterAll(() => vi.restoreAllMocks());

describe('reading', () => {
  it('F-27-AC19 the report and its follow-ups carry the video\'s language, for Chinese typesetting', async () => {
    await put(report('r2', { unread: true, lang: 'zh' }));
    expect($('.text').parentElement!.lang).toBe('zh');
    expect($('#turns').lang).toBe('zh');
    await put(report('r2', { unread: true }));
    expect($('#turns').hasAttribute('lang')).toBe(false);
  });

  it('F-27-AC19 the theme follows the system until one is picked, and the pick is remembered', () => {
    const select = $<HTMLSelectElement>('#theme');
    expect(document.documentElement.dataset.theme).toBe('auto');
    expect([...select.options].map((o) => o.value)).toEqual(['auto', 'paper', 'green', 'dark', 'youtube']);
    select.value = 'green';
    select.dispatchEvent(new Event('change'));
    expect(document.documentElement.dataset.theme).toBe('green');
    expect(localStorage.getItem('digest-theme')).toBe('green');
  });

  it('F-27-AC11 the newest report opens: verdict, conclusion, sections; the list marks unread ones', () => {
    expect($('h1').textContent).toBe('Title r2');
    expect($('.lead').textContent).toBe('The report is enough: All here.Lead r2');
    expect($('.text h2').textContent).toBe('Part');
    expect(all('#list .row').map((r) => [r.dataset.report, !!r.querySelector('.dot')])).toEqual([['r2', true], ['r1', false]]);
  });

  it('F-27-AC11 search looks into titles and texts', async () => {
    const find = $<HTMLInputElement>('#find');
    find.value = 'lead r1';
    find.dispatchEvent(new Event('input'));
    expect(all('#list .row').map((r) => r.dataset.report)).toEqual(['r1']);
    find.value = 'nothing like it';
    find.dispatchEvent(new Event('input'));
    expect($('#list').textContent).toBe('No reports found.');
    find.value = '';
    find.dispatchEvent(new Event('input'));
  });

  it('F-27-AC11 the one that opened by itself counts as read once scrolled', () => {
    expect(last('unread')).toBeUndefined();
    const article = $('#article');
    article.scrollTop = 40;
    article.dispatchEvent(new Event('scroll'));
    expect(last('unread')).toMatchObject({ id: 'r2', unread: false });
    sent.length = 0;
  });

  it('F-27-AC11 opening one marks it read', () => {
    $('[data-report=r2] .open').click();
    expect(last('unread')).toMatchObject({ id: 'r2', unread: false });
  });
});

describe('generating', () => {
  it('F-27-AC5 F-27-AC7 the queue: what waits, why one failed, that it is the last reading; nothing starts by itself', () => {
    $('#tab-queue').click();
    expect(all('#list .row')).toHaveLength(3);
    expect($('#list .bad').textContent).toMatch(/^Notebook cannot read this video/);
    expect($('#list').textContent).toContain('This is the list as last read');
    expect($<HTMLButtonElement>('#go').disabled).toBe(true);
    expect(last('start')).toBeUndefined();
  });

  it('F-27-AC10 F-27-AC15 defaults come from the settings; this batch can differ; the button says what it takes', async () => {
    expect([$<HTMLSelectElement>('#opt-text').value, $<HTMLSelectElement>('#opt-audio').value]).toEqual(['chat', '']);
    $('#pick-q1').click();
    $('#pick-q2').click();
    expect($('#go').textContent).toBe('Generate 2 · about <1% of usage');
    const audio = $<HTMLSelectElement>('#opt-audio');
    expect([...audio.options].map((o) => o.textContent)).toEqual(['None', 'One speaker', 'Two hosts']);
    audio.value = 'dialogue';
    audio.dispatchEvent(new Event('change'));
    expect($('#go').textContent).toBe('Generate 2 · about 70% of usage');
    $('#go').click();
    expect(last('start')).toMatchObject({ videos: [{ videoId: 'q1' }, { videoId: 'q2' }], from: { identity: 'me', listId: 'PL1' }, options: { text: 'chat', audio: true, voice: 'dialogue' } });
    expect((await fakeBrowser.storage.sync.get('settings')).settings).toMatchObject({ digest: { text: 'chat', audio: false, voice: 'brief' } });
  });

  it('F-27-AC5 one being made shows its step among the reports and leaves the queue', async () => {
    await put(report('r3', { videoId: 'q1', stage: 'text', digest: undefined }));
    expect($('[data-report=r3]').textContent).toContain('Writing the report');
    expect($('#tab-queue').textContent).toBe('Waiting 2');
    await fakeBrowser.storage.local.remove(`${REPORT_PREFIX}r3`);
    await tick();
  });

  it('F-27-AC14 waiting videos: all or some picked at once and removed together', async () => {
    $('#tab-queue').click();
    expect($('#bulk-delete').hidden).toBe(true);
    $('#pick-all').click();
    expect($('#pick-text').textContent).toBe('3 selected');
    $('#pick-q2').click();
    expect($<HTMLInputElement>('#pick-all').indeterminate).toBe(true);
    $('#bulk-delete').click();
    expect(last('dequeue')).toMatchObject({ videoIds: ['q1', 'q3'] });
    $('#tab-reports').click();
  });

  it('F-27-AC5 a waiting video can be removed', () => {
    $('#tab-queue').click();
    byText('#list button', 'Remove').click();
    expect(last('dequeue')).toMatchObject({ from: { identity: 'me', listId: 'PL1' }, videoIds: ['q1'] });
    $('#tab-reports').click();
  });

  it('F-27-AC8 audio for one report: the kind is chosen then; making, ready and failed each show', async () => {
    byText('.menu li button', /^Two hosts/).click();
    expect(last('audio')).toMatchObject({ id: 'r2', voice: 'dialogue' });
    await put(report('r2', { audio: { state: 'making', voice: 'brief', at: 1 } }));
    expect(byText('.pill', 'Making audio')).toBeDefined();
    await put(report('r2', { audio: { state: 'error', voice: 'brief', at: 1, error: 'quota' } }));
    expect($('#article .bad').textContent).toMatch(/^No audio: Not enough Notebook usage/);
    await put(report('r2', { audio: { state: 'ready', voice: 'brief', at: 1, seconds: 90 } }));
    expect(byText('.pill', 'Listen 1:30')).toBeDefined();
  });
});

describe('managing', () => {
  it('F-27-AC21 what waits for Notebook says what for, and is not shown as failed', async () => {
    await put(report('r3', { stage: 'text', digest: undefined, waiting: 'transient' }), report('r2', { audio: { state: 'making', voice: 'brief', at: 1, waiting: 'auth' }, redo: 'report', waiting: 'blocked' }));
    expect($('[data-report="r3"]').textContent).toContain('Cannot reach Notebook; goes on when it is back');
    all('[data-report="r2"] .open')[0]!.click();
    expect($('#report').textContent).toContain('Audio: Not signed in to Gemini Notebook; goes on once you are');
    expect($('#report').textContent).toContain('Rewrite: Notebook is refusing requests for now; goes on later');
    expect(all('#report .bad')).toHaveLength(0);
    await fakeBrowser.storage.local.remove(`${REPORT_PREFIX}r3`);
    await put(report('r2'));
    expect($('#report').textContent).not.toContain('goes on');
  });

  it('F-27-AC14 rewrite in either way, mark unread, delete with undo', async () => {
    byText('.menu li button', /^Report · about 7%/).click();
    expect(last('redo')).toMatchObject({ id: 'r2', mode: 'report' });
    byText('.menu li button', 'Mark as unread').click();
    expect(last('unread')).toMatchObject({ id: 'r2', unread: true });
    byText('#report .pill', 'Delete').click();
    expect(last('delete')).toMatchObject({ id: 'r2' });
    await put(report('r2', { deletedAt: 1 }));
    expect($('h1').textContent).toBe('Title r1');
    byText('#toast button', 'Undo').click();
    expect(last('undo')).toMatchObject({ id: 'r2' });
    await put(report('r2'));
    expect($('h1').textContent).toBe('Title r2');
  });

  it('F-27-AC14 several reports: picked and deleted together, one Undo brings all back; the text on the right moves on', async () => {
    await put(report('r3'), report('r4', { stage: 'text', digest: undefined }));
    $('[data-report=r3] .open').click();
    expect(all('#list .row')).toHaveLength(4);
    $('#pick-report-r3').click();
    $('#pick-report-r2').click();
    expect($('#pick-text').textContent).toBe('2 selected');
    sent.length = 0;
    $('#bulk-delete').click();
    expect(sent.filter((m) => m.op === 'delete').map((m) => m.id)).toEqual(['r3', 'r2']);
    expect($('#toast').textContent).toBe('2 deletedUndo');
    await put(report('r2', { deletedAt: 1 }), report('r3', { deletedAt: 1 }));
    expect($('h1').textContent).toBe('Title r1');
    byText('#toast button', 'Undo').click();
    expect(sent.filter((m) => m.op === 'undo').map((m) => m.id)).toEqual(['r3', 'r2']);
    await put(report('r2'), report('r3'));
    await fakeBrowser.storage.local.remove([`${REPORT_PREFIX}r3`, `${REPORT_PREFIX}r4`]);
    await tick();
    $('[data-report=r2] .open').click();
  });

  it('F-27-AC13 asking: the answer grows, then stays; all under the report; suggestions go once used; Copy takes the answers along', async () => {
    byText('.suggest button', 'Why so?').click();
    expect(ports[0]!.sent).toEqual([{ id: 'r2', q: 'Why so?', web: true }]);
    // Its notebook is gone: say what takes a moment (F-27-AC18).
    expect($('.answer').textContent).toMatch(/reads the video again first/);
    ports[0]!.reply({ text: 'Because' });
    expect($('.answer').textContent).toBe('Because');
    expect($<HTMLButtonElement>('#ask-send').disabled).toBe(true);
    await put(report('r2', { chat: [{ q: 'Why so?', a: 'Because of X.' }] }));
    ports[0]!.reply({ done: true });
    expect(all('.question')).toHaveLength(1);
    expect(all('.suggest button')).toHaveLength(0);
    // One column: the report, then the follow-ups, then the box to ask in (D-058).
    expect([...$('#article').children].map((e) => e.id)).toEqual(['report', 'ask', 'ask-form']);
    expect([...$('#ask').children].map((e) => e.id)).toEqual(['ask-title', 'turns']);
    const writeText = vi.fn(async (_: string) => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    byText('.pill', 'Copy').click();
    expect(writeText.mock.calls[0]![0]).toMatch(/## Part\n- fact\n\n## Why so\?\n\nBecause of X\.$/);
  });

  it('F-27-AC20 the Web switch is on at first; turned off it is remembered and sent along; web pages are listed and copied', async () => {
    const web = $<HTMLInputElement>('#ask-web');
    expect($('#ask-menu').hidden).toBe(true);
    $('#ask-tools').click();
    expect($('#ask-menu').hidden).toBe(false);
    expect(web.checked).toBe(true);
    web.click();
    expect(localStorage.getItem('digest-web')).toBe('off');
    $<HTMLInputElement>('#ask-input').value = 'Offline?';
    $('#ask-form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(ports.at(-1)!.sent).toEqual([{ id: 'r2', q: 'Offline?', web: false }]);
    ports.at(-1)!.reply({ done: true });
    web.click();
    expect(localStorage.getItem('digest-web')).toBe('on');
    await put(report('r2', { chat: [{ q: 'Why so?', a: 'Because.', sources: [{ title: 'Tram', url: 'https://example.org/tram' }] }] }));
    expect($('.sources a').getAttribute('href')).toBe('https://example.org/tram');
    const writeText = vi.fn(async (_: string) => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    byText('.pill', 'Copy').click();
    expect(writeText.mock.calls[0]![0]).toMatch(/Because\.\n\nWeb sources\n- \[Tram\]\(https:\/\/example\.org\/tram\)$/);
  });

  it('F-27-AC13 a failed question says why and can be asked again', () => {
    const input = $<HTMLInputElement>('#ask-input');
    input.value = 'And then?';
    $('#ask-form').dispatchEvent(new Event('submit', { cancelable: true }));
    ports.at(-1)!.reply({ error: 'quota' });
    expect($('#turns .bad').textContent).toMatch(/^Not enough Notebook usage/);
    expect($<HTMLButtonElement>('#ask-send').disabled).toBe(false);
  });
});

describe('account', () => {
  it('F-27-AC15 shows the usage left', () => {
    expect($('#quota').hidden).toBe(false);
    expect($('#quota-text').textContent).toMatch(/^72% usage left · resets /);
  });

  it('F-27-AC16 F-27-AC15 near the notebook limit it says so; no meter, no usage line', async () => {
    status = { signedIn: true, notebooks: 93 };
    await showAgain();
    expect($('#notice').textContent).toContain('holds 93 notebooks');
    expect($('#quota').hidden).toBe(true);
  });

  it('F-27-AC16 signed out: says so with a way in, and generating is off', async () => {
    status = { signedIn: false, error: 'auth' };
    await showAgain();
    expect($('#notice a').getAttribute('href')).toBe('https://notebook.google.com/?authuser=0');
    $('#tab-queue').click();
    $('#pick-q2').click();
    expect($<HTMLButtonElement>('#go').disabled).toBe(true);
  });
});

describe('the player', () => {
  it('F-27-AC12 buttons, seeking and speed act on the audio, which goes on when another report is opened', async () => {
    const { audioStore } = await import('@/features/digest/audio-store');
    vi.spyOn(audioStore, 'get').mockResolvedValue(new Blob(['x']));
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    const made: HTMLAudioElement[] = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLAudioElement) { made.push(this); });
    await put(report('r2', { audio: { state: 'ready', voice: 'brief', at: 1, seconds: 90 } }));
    byText('.pill', 'Listen 1:30').click();
    await vi.waitFor(() => expect(made).toHaveLength(1));
    const a = made[0]!;
    Object.defineProperty(a, 'duration', { value: 90, configurable: true });
    expect($('#player').hidden).toBe(false);
    a.currentTime = 20;
    $('#fwd30').click();
    expect(a.currentTime).toBe(50);
    $('#back10').click();
    expect(a.currentTime).toBe(40);
    $('#rate').click();
    expect(a.playbackRate).toBe(1.25);
    $('#tab-reports').click();
    $('[data-report=r1] .open').click();
    expect($('#now-title').textContent).toBe('Title r2');
    expect($('#player').hidden).toBe(false);
    $('#player-close').click();
    expect($('#player').hidden).toBe(true);
  });
});
