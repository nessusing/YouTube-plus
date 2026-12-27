// The digest service (F-27) with a fake browser and a scripted Notebook.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DigestService, type DigestDeps } from '@/features/digest/service';
import { NotebookError, QUEUE_KEY, REPORT_PREFIX, STATE_KEY, type DigestOptions, type FailCode, type QueueSnapshot, type Quota, type Report } from '@/features/digest/types';
import { ANSWER, importCard } from './helpers';

const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const LIST = { identity: 'me', listId: 'PL1' };
const video = (id: string) => ({ videoId: id, title: `Video ${id}`, length: '10:00' });
const CHAT: DigestOptions = { text: 'chat', audio: false, voice: 'brief' };
const plenty: Quota = { left: 90, cost: {}, can: { chat: true, report: true, audio: true } };
const fail = (code: FailCode) => new NotebookError(code, code);

/** A Notebook that always works; tests bend one method at a time. */
function notebook() {
  let n = 0;
  return {
    tokens: vi.fn(async () => ({ at: '', bl: '', sid: '' })),
    createNotebook: vi.fn(async (_title: string) => `nb${++n}`),
    addVideo: vi.fn(async (nb: string) => ({ id: `src-${nb}`, status: 2, title: 'From Notebook', channel: 'Chan' })),
    sources: vi.fn(async (): Promise<{ id: string; status: number }[]> => []),
    makeReport: vi.fn(async () => 'art-report'),
    makeAudio: vi.fn(async () => 'art-audio'),
    artifacts: vi.fn(async () => [
      { id: 'art-report', kind: 'report' as const, status: 3, text: ANSWER },
      { id: 'art-audio', kind: 'audio' as const, status: 3, url: 'https://a', seconds: 90 },
    ]),
    download: vi.fn(async () => new Blob(['sound'])),
    removeNotebook: vi.fn(async (_id: string) => {}),
    countNotebooks: vi.fn(async () => 5),
    findNotebook: vi.fn(async (): Promise<string | undefined> => undefined),
    quota: vi.fn(async (): Promise<Quota | undefined> => plenty),
    setWeb: vi.fn(async (_id: string, _on: boolean) => {}),
    chat: vi.fn(async (_nb: string, _s: string, _q: string, onText?: (t: string) => void) => {
      onText?.('✔');
      return ANSWER;
    }),
  };
}

function setup(client = notebook(), dequeued = true) {
  const audio = { put: vi.fn(async () => {}), get: vi.fn(async () => undefined), remove: vi.fn(async () => {}) };
  const dequeue = vi.fn(async () => dequeued);
  const make = () => new DigestService({ client, audio, log, dequeue, sleep: () => new Promise((r) => setTimeout(r, 1)) } as unknown as DigestDeps);
  return { client, audio, dequeue, svc: make(), again: make };
}
const reports = async () => Object.entries(await fakeBrowser.storage.local.get(null)).filter(([k]) => k.startsWith(REPORT_PREFIX)).map(([, r]) => r as Report);
const state = async () => (await fakeBrowser.storage.local.get(STATE_KEY))[STATE_KEY] as { failed: Record<string, { code: string }>; removals: { videoId: string; done?: boolean }[]; notebooks: string[] };
const queue = async () => (await fakeBrowser.storage.local.get(QUEUE_KEY))[QUEUE_KEY] as QueueSnapshot;
const until = (f: () => Promise<void>) => vi.waitFor(f, { timeout: 3000, interval: 5 });
const done = (n = 1) => until(async () => expect((await reports()).filter((r) => r.stage === 'done')).toHaveLength(n));

beforeEach(() => {
  fakeBrowser.reset();
  vi.clearAllMocks();
  Object.assign(fakeBrowser.runtime, { getPlatformInfo: async () => ({}) });
  Object.assign(fakeBrowser.i18n, { detectLanguage: async () => ({ isReliable: true, languages: [{ language: 'en', percentage: 100 }] }) });
});

describe('making reports', () => {
  it('F-27-AC5 nothing is made by itself: only what was started', async () => {
    const { svc, client } = setup();
    await svc.setQueue({ ...LIST, items: [video('a')], at: 1 });
    await svc.resume();
    expect(client.createNotebook).not.toHaveBeenCalled();
    expect(await reports()).toEqual([]);
  });

  it('F-27-AC6 one notebook and one report per video, written by the chat unless the Reports feature was chosen', async () => {
    const { svc, client } = setup();
    await svc.start([video('a'), video('b')], LIST, CHAT);
    await done(2);
    expect(client.createNotebook).toHaveBeenCalledTimes(2);
    expect(client.makeReport).not.toHaveBeenCalled();
    const [a] = (await reports()).filter((r) => r.videoId === 'a');
    expect(a).toMatchObject({ title: 'Video a', channel: 'Chan', unread: true, mode: 'chat', lang: 'en', digest: { enough: true, lead: 'Trams pay off only on busy routes.' } });
    client.chat.mockClear();
    await svc.start([video('c')], LIST, { ...CHAT, text: 'report' });
    await done(3);
    expect(client.makeReport).toHaveBeenCalledOnce();
    expect(client.chat).not.toHaveBeenCalled();
  });

  it('F-27-AC6 at most two videos are worked on at once', async () => {
    const c = notebook();
    let now = 0;
    let most = 0;
    c.chat.mockImplementation(async () => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 10));
      now--;
      return ANSWER;
    });
    const { svc } = setup(c);
    await svc.start(['a', 'b', 'c', 'd', 'e'].map(video), LIST, CHAT);
    await done(5);
    expect(most).toBe(2);
  });

  it('F-27-AC7 a finished video leaves the queue', async () => {
    const { svc, dequeue } = setup();
    await svc.setQueue({ ...LIST, items: [video('a'), video('b')], at: 1 });
    await svc.start([video('a')], LIST, CHAT);
    await until(async () => expect((await queue()).items.map((i) => i.videoId)).toEqual(['b']));
    expect(dequeue).toHaveBeenCalledWith(LIST, ['a']);
    // Reads still show it for a moment; the page does not.
    await until(async () => expect((await state()).removals[0]?.done).toBe(true));
    await svc.setQueue({ ...LIST, items: [video('a'), video('b')], at: 2 });
    expect((await queue()).items.map((i) => i.videoId)).toEqual(['b']);
    // Added again on purpose: there at once.
    await svc.setQueue({ ...LIST, items: [video('a'), video('b')], at: 3 }, ['a']);
    expect((await queue()).items).toHaveLength(2);
  });

  it('F-27-AC7 without a YouTube tab, the next one to open takes it off', async () => {
    const { svc } = setup(notebook(), false);
    await svc.start([video('a')], LIST, CHAT);
    await until(async () => expect(await svc.waiting('me')).toEqual([{ listId: 'PL1', videoIds: ['a'] }]));
    expect(await svc.waiting('someone else')).toEqual([]);
    await svc.removed(LIST, ['a']);
    expect(await svc.waiting('me')).toEqual([]);
  });

  it('F-27-AC7 a video Notebook cannot read stays in the queue, says why, and leaves no notebook behind', async () => {
    const c = notebook();
    c.addVideo.mockRejectedValue(fail('source'));
    const { svc, dequeue } = setup(c);
    await svc.start([video('a')], LIST, CHAT);
    await until(async () => expect((await state()).failed.a?.code).toBe('source'));
    await until(async () => expect(c.removeNotebook).toHaveBeenCalledWith('nb1'));
    expect(await reports()).toEqual([]);
    expect(dequeue).not.toHaveBeenCalled();
    // Starting it again clears the reason.
    c.addVideo.mockResolvedValue({ id: 's', status: 2, title: 'x', channel: 'y' });
    await svc.start([video('a')], LIST, CHAT);
    await done();
    expect((await state()).failed.a).toBeUndefined();
  });

  it('F-27-AC7 the reading of a video that fails later counts too', async () => {
    const c = notebook();
    c.addVideo.mockResolvedValue({ id: 's', status: 1, title: 'x', channel: 'y' });
    c.sources.mockResolvedValueOnce([]).mockResolvedValue([{ id: 's', status: 3 }]);
    const { svc } = setup(c);
    await svc.start([video('a')], LIST, CHAT);
    await until(async () => expect((await state()).failed.a?.code).toBe('source'));
  });

  it('F-27-AC15 not enough usage left: not submitted, stays in the queue and says so', async () => {
    const c = notebook();
    c.quota.mockResolvedValue({ ...plenty, can: { chat: false, report: false, audio: false } });
    const { svc } = setup(c);
    await svc.start([video('a')], LIST, CHAT);
    await until(async () => expect((await state()).failed.a?.code).toBe('quota'));
    expect(c.createNotebook).not.toHaveBeenCalled();
  });

  it('F-27-AC15 usage that cannot be read stops nothing', async () => {
    const c = notebook();
    c.quota.mockRejectedValue(fail('protocol'));
    const { svc } = setup(c);
    await svc.start([video('a')], LIST, CHAT);
    await done();
    expect(await svc.status()).toEqual({ signedIn: true, quota: undefined, notebooks: 5 });
  });

  it('F-27-AC16 signed out: nothing is made', async () => {
    const c = notebook();
    c.tokens.mockRejectedValue(fail('auth'));
    c.quota.mockRejectedValue(fail('auth'));
    const { svc } = setup(c);
    expect(await svc.status()).toEqual({ signedIn: false, error: 'auth' });
    await svc.start([video('a')], LIST, CHAT);
    await until(async () => expect((await state()).failed.a?.code).toBe('auth'));
    expect(c.createNotebook).not.toHaveBeenCalled();
  });

  it('F-27-AC9 a worker stopped half way carries on in the same notebook, the video added once', async () => {
    const base = { ...video('a'), id: 'r1', createdAt: 1, from: LIST, mode: 'chat', unread: true, chat: [], notebookId: 'nb-old' };
    await fakeBrowser.storage.local.set({ [`${REPORT_PREFIX}r1`]: { ...base, stage: 'source' } });
    const c = notebook();
    c.sources.mockResolvedValue([{ id: 'src-old', status: 2 }]);
    const { svc } = setup(c);
    await svc.resume();
    await done();
    expect(c.createNotebook).not.toHaveBeenCalled();
    expect(c.addVideo).not.toHaveBeenCalled();
    expect(c.chat.mock.calls[0]!.slice(0, 2)).toEqual(['nb-old', 'src-old']);
  });

  it('F-27-AC9 F-27-AC18 stopped between creating a notebook and noting it: that one is found and used, not left behind', async () => {
    await fakeBrowser.storage.local.set({ [`${REPORT_PREFIX}r1`]: { ...video('a'), id: 'r1', createdAt: 1, mode: 'chat', stage: 'notebook', creating: true, unread: true, chat: [] } });
    const c = notebook();
    c.findNotebook.mockResolvedValue('nb-lost');
    const { svc } = setup(c);
    await svc.resume();
    await done();
    expect(c.findNotebook).toHaveBeenCalledWith('r1');
    expect(c.createNotebook).not.toHaveBeenCalled();
    await until(async () => expect(c.removeNotebook).toHaveBeenCalledWith('nb-lost'));
  });

  it('F-27-AC9 a report already submitted is waited for, not submitted again; the alarm stops when all is done', async () => {
    await fakeBrowser.storage.local.set({ [`${REPORT_PREFIX}r1`]: { ...video('a'), id: 'r1', createdAt: 1, mode: 'report', stage: 'text', unread: true, chat: [], notebookId: 'nb', sourceId: 's', artifactId: 'art-report' } });
    const { svc, client } = setup();
    await svc.resume();
    expect(await fakeBrowser.alarms.getAll()).toHaveLength(1);
    await done();
    expect(client.makeReport).not.toHaveBeenCalled();
    await until(async () => expect(await fakeBrowser.alarms.getAll()).toHaveLength(0));
  });
});

describe('audio', () => {
  it('F-27-AC8 none unless asked for; with the text when it is, and kept here', async () => {
    const { svc, client, audio } = setup();
    await svc.start([video('a')], LIST, CHAT);
    await done();
    expect(client.makeAudio).not.toHaveBeenCalled();
    await svc.start([video('b')], LIST, { ...CHAT, audio: true, voice: 'dialogue' });
    await until(async () => expect((await reports()).find((r) => r.videoId === 'b')?.audio).toMatchObject({ state: 'ready', voice: 'dialogue', seconds: 90, bytes: 5 }));
    expect(client.makeAudio).toHaveBeenCalledWith('nb2', 'src-nb2', 'dialogue', 'en');
    expect(audio.put).toHaveBeenCalledOnce();
  });

  it('F-27-AC8 failed audio leaves the text alone and can be tried again', async () => {
    const c = notebook();
    c.makeAudio.mockRejectedValueOnce(fail('blocked'));
    const { svc } = setup(c);
    await svc.start([video('a')], LIST, { ...CHAT, audio: true });
    await until(async () => expect((await reports())[0]?.audio).toMatchObject({ state: 'error', error: 'blocked' }));
    const [r] = await reports();
    expect(r!.digest!.body).toContain('When a tram is right');
    await svc.makeAudio(r!.id, 'brief');
    await until(async () => expect((await reports())[0]?.audio?.state).toBe('ready'));
  });

  it('F-27-AC8 at most two are submitted at once', async () => {
    const c = notebook();
    const ready = new Set<string>();
    let n = 0;
    c.makeAudio.mockImplementation(async () => `audio${++n}`);
    c.artifacts.mockImplementation(async () => [1, 2, 3].map((i) => ({ id: `audio${i}`, kind: 'audio' as const, status: ready.has(`audio${i}`) ? 3 : 2, url: 'https://a', seconds: 1 })) as never);
    const { svc } = setup(c);
    await svc.start(['a', 'b', 'c'].map(video), LIST, { ...CHAT, audio: true });
    await done(3);
    await until(async () => expect(c.makeAudio).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 40));
    expect(c.makeAudio).toHaveBeenCalledTimes(2);
    ready.add('audio1');
    await until(async () => expect(c.makeAudio).toHaveBeenCalledTimes(3));
    ready.add('audio2').add('audio3');
    await until(async () => expect((await reports()).every((r) => r.audio?.state === 'ready')).toBe(true));
  });
});

describe('trouble after something was submitted (F-27-AC21)', () => {
  const AUDIO = { ...CHAT, audio: true };
  const REPORT: DigestOptions = { ...CHAT, text: 'report' };
  const lost = () => new NotebookError('transient', 'no reply');
  const settle = () => new Promise((r) => setTimeout(r, 60));
  /** Like the real one: submitting puts a new artifact in the notebook, whether or not the reply arrives. */
  function keeping(c = notebook()) {
    const rows: { id: string; kind: 'audio' | 'report'; status: number; text?: string; url?: string; seconds?: number }[] = [];
    const add = (kind: 'audio' | 'report') => {
      const id = `${kind}${rows.length + 1}`;
      rows.push({ id, kind, status: 3, ...(kind === 'audio' ? { url: 'https://a', seconds: 90 } : { text: ANSWER }) });
      return id;
    };
    c.artifacts.mockImplementation(async () => [...rows] as never);
    c.makeAudio.mockImplementation(async () => add('audio'));
    c.makeReport.mockImplementation(async () => add('report'));
    return { c, rows, add };
  }
  const only = async () => (await reports())[0]!;

  it.each(['transient', 'blocked', 'auth', 'quota'] as const)('F-27-AC21 waiting for audio meets "%s": it says so, keeps the notebook, and goes on later without another submission', async (code) => {
    const { c } = keeping();
    const { svc } = setup(c);
    c.makeAudio.mockImplementationOnce(async () => {
      c.artifacts.mockRejectedValueOnce(fail(code));
      return 'audio1';
    });
    await svc.start([video('a')], LIST, AUDIO);
    await until(async () => expect((await only()).audio).toMatchObject({ state: 'making', waiting: code, artifactId: 'audio1' }));
    await settle();
    expect(c.removeNotebook).not.toHaveBeenCalled();
    expect(await fakeBrowser.alarms.getAll()).toHaveLength(1);
    c.artifacts.mockResolvedValue([{ id: 'audio1', kind: 'audio', status: 3, url: 'https://a', seconds: 90 }] as never);
    await svc.resume();
    await until(async () => expect((await only()).audio?.state).toBe('ready'));
    expect((await only()).audio).not.toHaveProperty('waiting');
    expect(c.makeAudio).toHaveBeenCalledOnce();
    await until(async () => expect(c.removeNotebook).toHaveBeenCalledWith('nb1'));
  });

  it('F-27-AC21 waiting for a report survives it too, over a restart', async () => {
    const { c, add } = keeping();
    const { svc, again } = setup(c);
    c.makeReport.mockImplementationOnce(async () => {
      c.artifacts.mockRejectedValueOnce(lost());
      return add('report');
    });
    await svc.start([video('a')], LIST, REPORT);
    await until(async () => expect(await only()).toMatchObject({ stage: 'text', waiting: 'transient' }));
    expect((await state()).failed).toEqual({});
    await again().resume();
    await done();
    expect(await only()).not.toHaveProperty('waiting');
    expect(c.makeReport).toHaveBeenCalledOnce();
  });

  it('F-27-AC21 a broken download is taken up again, the audio not made twice', async () => {
    const { c } = keeping();
    c.download.mockRejectedValueOnce(lost());
    const { svc } = setup(c);
    await svc.start([video('a')], LIST, AUDIO);
    await until(async () => expect((await only()).audio).toMatchObject({ state: 'making', waiting: 'transient' }));
    await settle();
    expect(c.removeNotebook).not.toHaveBeenCalled();
    await svc.resume();
    await until(async () => expect((await only()).audio?.state).toBe('ready'));
    expect(c.makeAudio).toHaveBeenCalledOnce();
  });

  it('F-27-AC21 a failure Notebook reports ends it, and so does taking too long while it answers', async () => {
    const { c, rows } = keeping();
    c.makeAudio.mockImplementationOnce(async () => {
      rows.push({ id: 'bad', kind: 'audio', status: 4 });
      return 'bad';
    });
    const { svc } = setup(c);
    await svc.start([video('a')], LIST, AUDIO);
    await until(async () => expect((await only()).audio).toMatchObject({ state: 'error', error: 'protocol' }));
    rows.push({ id: 'slow', kind: 'audio', status: 2 });
    const base = { ...video('b'), createdAt: 1, mode: 'chat', stage: 'done', unread: true, chat: [], notebookId: 'nb', sourceId: 's', nbReady: true, digest: { body: 'x', questions: [] } };
    const making = (minutes: number) => ({ state: 'making', voice: 'brief', at: 1, artifactId: 'slow', sent: { at: Date.now() - minutes * 60_000, had: [] } });
    await fakeBrowser.storage.local.set({ [`${REPORT_PREFIX}late`]: { ...base, id: 'late', audio: making(31) }, [`${REPORT_PREFIX}early`]: { ...base, id: 'early', audio: making(29) } });
    await setup(c).svc.resume();
    const audio = async (id: string) => (await reports()).find((r) => r.id === id)?.audio;
    await until(async () => expect(await audio('late')).toMatchObject({ state: 'error', error: 'transient' }));
    expect(await audio('early')).toMatchObject({ state: 'making' });
  });

  it('F-27-AC21 24 hours after submitting it gives up on a Notebook it cannot reach', async () => {
    const { c } = keeping();
    c.artifacts.mockRejectedValue(lost());
    const item = (id: string, hours: number) => ({
      ...video(id), id, createdAt: 1, mode: 'report', stage: 'text', unread: true, chat: [], notebookId: `nb-${id}`, sourceId: 's', nbReady: true, artifactId: 'x', sent: { at: Date.now() - hours * 3_600_000, had: [] },
    });
    await fakeBrowser.storage.local.set({ [`${REPORT_PREFIX}old`]: item('old', 25), [`${REPORT_PREFIX}new`]: item('new', 23) });
    await setup(c).svc.resume();
    await until(async () => expect((await state()).failed.old?.code).toBe('transient'));
    await settle();
    expect((await reports()).map((r) => [r.id, r.waiting])).toEqual([['new', 'transient']]);
    expect(c.removeNotebook.mock.calls).toEqual([['nb-old']]);
  });

  it.each([['audio', AUDIO], ['report', REPORT]] as const)('F-27-AC21 the reply to submitting %s is lost: what it started is found and used', async (kind, options) => {
    const { c, add } = keeping();
    const make = kind === 'audio' ? c.makeAudio : c.makeReport;
    make.mockImplementationOnce(async () => {
      add(kind);
      throw kind === 'audio' ? lost() : new NotebookError('protocol', 'no id', true);
    });
    const { svc } = setup(c);
    await svc.start([video('a')], LIST, options);
    await done();
    if (kind === 'audio') await until(async () => expect((await only()).audio?.state).toBe('ready'));
    expect(make).toHaveBeenCalledOnce();
    expect(c.createNotebook).toHaveBeenCalledOnce();
  });

  it('F-27-AC21 the worker stops before noting what it submitted: the next one finds it', async () => {
    const { c, add } = keeping();
    c.makeReport.mockImplementationOnce(() => {
      add('report');
      return new Promise(() => {});
    });
    const { svc, again } = setup(c);
    await svc.start([video('a')], LIST, REPORT);
    await until(async () => expect(c.makeReport).toHaveBeenCalledOnce());
    await again().resume();
    await done();
    expect(c.makeReport).toHaveBeenCalledOnce();
  });

  it('F-27-AC21 nothing came of it: submitted once more, and only once; one that was there before does not count', async () => {
    const { c, rows } = keeping();
    rows.push({ id: 'before', kind: 'audio', status: 3, url: 'https://old', seconds: 1 });
    c.makeAudio.mockRejectedValue(lost());
    const { svc } = setup(c);
    await svc.start([video('a')], LIST, AUDIO);
    await until(async () => expect((await only()).audio).toMatchObject({ state: 'error', error: 'transient' }));
    expect(c.makeAudio).toHaveBeenCalledTimes(2);
    expect(c.download).not.toHaveBeenCalled();
    // Asked for again by hand, it starts afresh.
    c.makeAudio.mockReset().mockResolvedValue('before');
    await svc.makeAudio((await only()).id, 'brief');
    await until(async () => expect((await only()).audio?.state).toBe('ready'));
    expect(c.makeAudio).toHaveBeenCalledOnce();
  });

  it('F-27-AC21 refused outright: not looked for, not sent again', async () => {
    const { c } = keeping();
    c.makeAudio.mockRejectedValue(fail('quota'));
    const { svc } = setup(c);
    await svc.start([video('a')], LIST, AUDIO);
    await until(async () => expect((await only()).audio).toMatchObject({ state: 'error', error: 'quota' }));
    expect(c.makeAudio).toHaveBeenCalledOnce();
  });

  it('F-27-AC15 two without the usage for their audio both say so, instead of waiting for each other', async () => {
    const { c } = keeping();
    c.quota.mockResolvedValue({ ...plenty, can: { chat: true, report: true, audio: false } });
    const { svc } = setup(c);
    await svc.start(['a', 'b'].map(video), LIST, AUDIO);
    await until(async () => expect((await reports()).map((r) => r.audio?.error)).toEqual(['quota', 'quota']));
    expect(c.makeAudio).not.toHaveBeenCalled();
  });

  it('F-27-AC21 audio that waits still counts towards the two at once', async () => {
    const { c } = keeping();
    c.download.mockRejectedValue(lost());
    const { svc } = setup(c);
    await svc.start(['a', 'b', 'c'].map(video), LIST, AUDIO);
    await until(async () => expect((await reports()).filter((r) => r.audio?.waiting)).toHaveLength(2));
    await svc.resume();
    await settle();
    expect(c.makeAudio).toHaveBeenCalledTimes(2);
    c.download.mockResolvedValue(new Blob(['sound']));
    await svc.resume();
    await until(async () => expect((await reports()).every((r) => r.audio?.state === 'ready')).toBe(true));
    expect(c.makeAudio).toHaveBeenCalledTimes(3);
  });

  it('F-27-AC21 F-27-AC18 a notebook whose creation got no reply, and that cannot be looked for now, is deleted once it is found, also by a new worker', async () => {
    const c = notebook();
    c.createNotebook.mockRejectedValueOnce(lost());
    c.findNotebook.mockRejectedValue(lost());
    const { svc, again } = setup(c);
    await svc.start([video('a')], LIST, CHAT);
    await until(async () => expect((await state()).failed.a?.code).toBe('transient'));
    await until(async () => expect(await reports()).toHaveLength(0));
    await settle();
    expect(await fakeBrowser.alarms.getAll()).toHaveLength(1);
    c.findNotebook.mockReset().mockResolvedValueOnce('nb-lost').mockResolvedValue(undefined);
    await again().resume();
    await until(async () => expect(c.removeNotebook).toHaveBeenCalledWith('nb-lost'));
    await until(async () => expect(await fakeBrowser.alarms.getAll()).toHaveLength(0));
  });
});

describe('living with a report', () => {
  async function one(client = notebook()) {
    const s = setup(client);
    await s.svc.start([video('a')], LIST, CHAT);
    await done();
    await until(async () => expect(s.dequeue).toHaveBeenCalled());
    return { ...s, id: (await reports())[0]!.id };
  }

  it('F-27-AC18 nothing stays in Notebook: gone once the text is there, and only after the audio when there is some', async () => {
    const { client } = await one();
    expect(client.createNotebook.mock.calls[0]).toEqual([expect.stringMatching(/^YouTube\+ (temporary|临时) · Video a · .+-a$/)]);
    await until(async () => expect(client.removeNotebook).toHaveBeenCalledWith('nb1'));
    expect((await reports())[0]!.notebookId).toBeUndefined();

    fakeBrowser.reset();
    const c = notebook();
    let ready = false;
    c.artifacts.mockImplementation(async () => [{ id: 'art-audio', kind: 'audio', status: ready ? 3 : 2, url: 'https://a', seconds: 1 }] as never);
    const { svc } = setup(c);
    await svc.start([video('b')], LIST, { ...CHAT, audio: true });
    await until(async () => expect(c.makeAudio).toHaveBeenCalled());
    await new Promise((x) => setTimeout(x, 20));
    expect(c.removeNotebook).not.toHaveBeenCalled();
    ready = true;
    await until(async () => expect(c.removeNotebook).toHaveBeenCalledWith('nb1'));
  });

  it('F-27-AC18 notebooks an earlier version left are deleted', async () => {
    await fakeBrowser.storage.local.set({ [`${REPORT_PREFIX}r1`]: { ...video('a'), id: 'r1', createdAt: 1, mode: 'chat', stage: 'done', unread: false, chat: [], notebookId: 'nb-old', sourceId: 's', digest: { body: 'x', questions: [] } } });
    const { svc, client } = setup();
    await svc.resume();
    expect(client.removeNotebook).toHaveBeenCalledWith('nb-old');
    expect((await reports())[0]).toMatchObject({ digest: { body: 'x' } });
    expect(await fakeBrowser.alarms.getAll()).toHaveLength(0);
  });

  it('F-27-AC13 F-27-AC18 a question gets a new notebook that is told the report; the next one goes on there; then it goes', async () => {
    const { svc, client, id } = await one();
    await until(async () => expect(client.removeNotebook).toHaveBeenCalledWith('nb1'));
    client.chat.mockImplementation(async (_n, _s, _q, onText) => {
      onText?.('On quiet');
      return 'On quiet routes [2].';
    });
    const seen: string[] = [];
    await svc.ask(id, 'When is a bus better?', false, (x) => seen.push(x));
    const [nb, src, asked] = client.chat.mock.calls.at(-1)!;
    expect([nb, src]).toEqual(['nb2', 'src-nb2']);
    expect(asked).toContain('A tram carries more people per driver');
    expect(asked).toMatch(/Question: When is a bus better\?$/);
    expect(seen).toEqual(['On quiet']);
    expect((await reports())[0]!.chat).toEqual([{ q: 'When is a bus better?', a: 'On quiet routes.' }]);

    await svc.resume();
    await svc.ask(id, 'And at night?', false, () => {});
    expect(client.chat.mock.calls.at(-1)!.slice(0, 3)).toEqual(['nb2', 'src-nb2', 'And at night?']);
    expect(client.createNotebook).toHaveBeenCalledTimes(2);

    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 4 * 60_000);
    await svc.resume();
    vi.mocked(Date.now).mockRestore();
    expect(client.removeNotebook).toHaveBeenCalledWith('nb2');
    await svc.ask(id, 'Why?', false, () => {});
    expect(client.chat.mock.calls.at(-1)![2]).toContain('Q: And at night?');
  });

  it('F-27-AC20 the switch is set before the question, once per notebook and change; sources are kept', async () => {
    const { svc, client, id } = await one();
    client.chat.mockImplementation(async () => `Since 1881.${importCard({ id: 's', title: 'Tram', url: 'https://example.org/tram' })}`);
    await svc.ask(id, 'Since when?', true, () => {});
    await svc.ask(id, 'Sure?', true, () => {});
    expect(client.setWeb.mock.calls).toEqual([['nb2', true]]);
    expect(client.setWeb.mock.invocationCallOrder[0]!).toBeLessThan(client.chat.mock.invocationCallOrder.at(-2)!);
    expect((await reports())[0]!.chat[0]).toEqual({ q: 'Since when?', a: 'Since 1881.', sources: [{ title: 'Tram', url: 'https://example.org/tram' }] });
    await svc.ask(id, 'Offline?', false, () => {});
    expect(client.setWeb.mock.calls.at(-1)).toEqual(['nb2', false]);
    expect(client.chat.mock.calls.at(-1)![2]).toBe('Offline?');
  });

  it('F-27-AC20 the switch cannot be set: on, the question goes out all the same; off, it does not', async () => {
    const { svc, client, id } = await one();
    client.setWeb.mockRejectedValue(fail('protocol'));
    await svc.ask(id, 'x', true, () => {});
    const asked = client.chat.mock.calls.length;
    await expect(svc.ask(id, 'y', false, () => {})).rejects.toMatchObject({ code: 'protocol' });
    expect(client.chat).toHaveBeenCalledTimes(asked);
  });

  it('F-27-AC18 a question that fails leaves no notebook behind either', async () => {
    const { svc, client, id } = await one();
    client.chat.mockRejectedValue(fail('quota'));
    await expect(svc.ask(id, 'x', false, () => {})).rejects.toMatchObject({ code: 'quota' });
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 4 * 60_000);
    await svc.resume();
    vi.mocked(Date.now).mockRestore();
    expect(client.removeNotebook).toHaveBeenCalledWith('nb2');
    expect((await reports())[0]!.chat).toEqual([]);
  });

  it('F-27-AC14 rewriting keeps the old text until the new one is there, and when it fails', async () => {
    const { svc, client, id } = await one();
    client.artifacts.mockResolvedValue([{ id: 'art-report', kind: 'report', status: 4 }] as never);
    await svc.redo(id, 'report');
    await until(async () => expect((await reports())[0]!.redoError).toBe('protocol'));
    expect((await reports())[0]).toMatchObject({ mode: 'chat', digest: { lead: 'Trams pay off only on busy routes.' } });
    client.chat.mockResolvedValue('✔ fine\nNew conclusion.\n\n## New\n- x');
    await svc.redo(id, 'chat');
    await until(async () => expect((await reports())[0]!.digest!.lead).toBe('New conclusion.'));
    expect((await reports())[0]!.redoError).toBeUndefined();
  });

  it('F-27-AC14 deleting can be undone for a few seconds, then text and audio go; the notebooks already had', async () => {
    const { svc, client, audio, id } = await one();
    await svc.makeAudio(id, 'brief');
    await until(async () => expect((await reports())[0]!.audio?.state).toBe('ready'));
    await svc.remove(id);
    await svc.resume();
    expect((await reports())[0]!.deletedAt).toBeTypeOf('number');
    await svc.restore(id);
    expect((await reports())[0]!.deletedAt).toBeUndefined();

    await svc.remove(id);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 10_000);
    await svc.resume();
    vi.mocked(Date.now).mockRestore();
    expect(await reports()).toEqual([]);
    expect(audio.remove).toHaveBeenCalledWith(id);
    // One for the text, one for the audio.
    expect(client.removeNotebook.mock.calls).toEqual([['nb1'], ['nb2']]);
  });

  it('F-27-AC14 a notebook that could not be deleted is tried again later, also by a new worker', async () => {
    const c = notebook();
    c.addVideo.mockRejectedValue(fail('source'));
    c.removeNotebook.mockRejectedValueOnce(fail('transient'));
    const { svc, again } = setup(c);
    await svc.start([video('a')], LIST, CHAT);
    await until(async () => expect((await state()).notebooks).toEqual(['nb1']));
    await again().resume();
    expect((await state()).notebooks).toEqual([]);
    expect(c.removeNotebook).toHaveBeenCalledTimes(2);
  });

  it('F-27-AC14 deleted while being made: it stops, and its notebook goes', async () => {
    const c = notebook();
    let release!: (s: string) => void;
    c.chat.mockImplementation(() => new Promise<string>((r) => (release = r)));
    const { svc } = setup(c);
    await svc.start([video('a')], LIST, CHAT);
    await until(async () => expect(c.chat).toHaveBeenCalled());
    await svc.remove((await reports())[0]!.id);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 10_000);
    await svc.resume();
    vi.mocked(Date.now).mockRestore();
    release(ANSWER);
    await new Promise((r) => setTimeout(r, 20));
    expect(await reports()).toEqual([]);
    expect(c.removeNotebook).toHaveBeenCalledWith('nb1');
    expect(log.error).not.toHaveBeenCalled();
  });

  it('F-27-AC14 unread is remembered', async () => {
    const { svc, id } = await one();
    await svc.setUnread(id, false);
    expect((await reports())[0]!.unread).toBe(false);
    await svc.setUnread(id, true);
    expect((await reports())[0]!.unread).toBe(true);
  });
});
