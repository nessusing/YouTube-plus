// Digest in the service worker (F-27): makes the reports and audio, and
// is the only writer of what it stores. Every step is saved as it is taken, so
// a stopped worker carries on where it was (F-27-AC9).

import { t } from '@/core/i18n';
import type { Logger } from '@/core/log';
import { keysWithPrefix } from '@/core/storage-usage';
import type { AudioStore } from './audio-store';
import type { NotebookClient } from './client';
import { askPrompt, digestPrompt, infoFrom, parseAnswer, parseDigest, speechLang, type ArtifactRow } from './protocol';
import {
  NotebookError, QUEUE_KEY, REPORT_PREFIX, STATE_KEY, type DigestOptions, type DigestStatus, type FailCode, type FailedMap, type Job, type ListRef, type QueueSnapshot,
  type Quota, type Report, type TextMode, type VideoInfo, type Voice,
} from './types';

export const ALARM = 'digest';
/** Videos worked on at once (F-27-AC6). */
const PARALLEL = 2;
/** Audio being made at once: each holds about 35 % of the free 5-hour budget until done. */
const AUDIO_PARALLEL = 2;
const UNDO_MS = 8000;
/** After a question, its notebook waits this long for the next one (F-27-AC18). */
const IDLE_MS = 3 * 60_000;
const SOURCE_POLL_MS = 3000;
const SOURCE_MAX_MS = 90_000;
const ARTIFACT_POLL_MS = 10_000;
const REPORT_MAX_MS = 15 * 60_000;
const AUDIO_MAX_MS = 30 * 60_000;
/** Out of reach for this long after submitting: give up (F-27-AC21). */
const REACH_MAX_MS = 24 * 3600_000;
/** What was submitted shows in the notebook after about 3 s (measured 2026-12-27): look for a minute. */
const FIND_POLL_MS = 5000;
const FIND_TRIES = 12;
/** A notebook whose creation got no reply may still appear for this long. */
const CREATE_LAG_MS = 60_000;
/** Says nothing about what was submitted: ask again later. */
const TROUBLE = new Set<FailCode>(['transient', 'blocked', 'auth', 'quota']);
/** Chrome stops an idle worker after 30 s; an extension API call starts that time again. */
const AWAKE_MS = 20_000;
/** Reads still show a removed entry for a while (F-05-AC13). */
const REMOVED_LAG_MS = 60_000;

interface Removal extends ListRef { videoId: string; at: number; done?: boolean }
interface State {
  failed: FailedMap;
  /** Entries to take off a playlist; done ones are kept a while, since reads lag. */
  removals: Removal[];
  /** Notebooks still to be deleted. */
  notebooks: string[];
  /** Deleted reports whose notebook may exist without its ID here: to be looked for. */
  lost: { id: string; at: number }[];
}

export interface DigestDeps {
  client: Pick<NotebookClient, 'tokens' | 'createNotebook' | 'addVideo' | 'sources' | 'makeReport' | 'makeAudio' | 'artifacts' | 'download' | 'removeNotebook' | 'countNotebooks' | 'findNotebook' | 'quota' | 'chat' | 'setWeb'>;
  audio: AudioStore;
  log: Logger;
  /** Have a YouTube tab take these off the list; false: no tab could. */
  dequeue(from: ListRef, videoIds: string[]): Promise<boolean>;
  sleep?: (ms: number) => Promise<void>;
}

/** The report was deleted while being worked on. */
class Gone extends Error {}
/** Notebook is out of reach; the next alarm goes on from here (F-27-AC21). */
class Later extends Error {}

const codeOf = (e: unknown): FailCode => (e instanceof NotebookError ? e.code : 'transient');
const unsure = (e: unknown) => !(e instanceof NotebookError) || e.unsure;
const settle = (job: Job) => Object.assign(job, { artifactId: undefined, sent: undefined, waiting: undefined });
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sameList = (a: ListRef, b: ListRef) => a.identity === b.identity && a.listId === b.listId;

export class DigestService {
  private reports = new Map<string, Report>();
  private state: State = { failed: {}, removals: [], notebooks: [], lost: [] };
  private loaded: Promise<void> | undefined;
  /** Reports, and `<id>/audio`, being worked on in this worker. */
  private running = new Set<string>();
  /** Reports whose audio is being worked on in this worker. */
  private speaking = new Set<string>();
  private awake: ReturnType<typeof setInterval> | undefined;
  private busy = 0;
  /** Notebooks being opened, and how many are using each, by report. */
  private opening = new Map<string, Promise<void>>();
  private using = new Map<string, number>();
  private sleep: (ms: number) => Promise<void>;

  constructor(private d: DigestDeps) {
    this.sleep = d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  private load(): Promise<void> {
    this.loaded ??= (async () => {
      const { keys } = await keysWithPrefix(REPORT_PREFIX);
      const got = await browser.storage.local.get([...keys, STATE_KEY]);
      for (const k of keys) if (got[k]) this.reports.set((got[k] as Report).id, got[k] as Report);
      this.state = { ...this.state, ...(got[STATE_KEY] as Partial<State> | undefined) };
    })();
    return this.loaded;
  }

  private async save(r: Report): Promise<void> {
    if (this.reports.get(r.id) !== r) throw new Gone();
    await browser.storage.local.set({ [REPORT_PREFIX + r.id]: r });
  }
  private saveState(): Promise<void> {
    return browser.storage.local.set({ [STATE_KEY]: this.state });
  }

  /** The report, as long as it is not deleted; checked after every wait. */
  private live(r: Report): Report {
    if (this.reports.get(r.id) !== r || r.deletedAt) throw new Gone();
    return r;
  }

  private async hold<T>(work: () => Promise<T>): Promise<T> {
    if (!this.busy++) {
      this.awake = setInterval(() => void browser.runtime.getPlatformInfo(), AWAKE_MS);
      await browser.alarms.create(ALARM, { periodInMinutes: 1 });
    }
    try {
      return await work();
    } finally {
      if (!--this.busy) {
        clearInterval(this.awake);
        if (!this.unfinished()) await browser.alarms.clear(ALARM);
      }
    }
  }
  private unfinished(): boolean {
    return this.state.notebooks.length > 0 || this.state.lost.length > 0 || [...this.reports.values()].some((r) => r.deletedAt || r.stage !== 'done' || r.redo || r.audio?.state === 'making' || r.notebookId || r.creating);
  }

  // ---------- making reports ----------

  async start(videos: VideoInfo[], from: ListRef | undefined, options: DigestOptions): Promise<void> {
    await this.load();
    const busy = new Set([...this.reports.values()].filter((r) => r.stage !== 'done' && !r.deletedAt).map((r) => r.videoId));
    let n = 0;
    for (const v of videos) {
      if (busy.has(v.videoId)) continue;
      busy.add(v.videoId);
      delete this.state.failed[v.videoId];
      const createdAt = Date.now() + n++;
      const r: Report = {
        ...v, id: `${createdAt.toString(36)}-${v.videoId}`, createdAt, from, mode: options.text, wantAudio: options.audio ? options.voice : undefined,
        stage: 'notebook', unread: true, chat: [],
      };
      this.reports.set(r.id, r);
      await this.save(r);
    }
    await this.saveState();
    this.pump();
  }

  /** Carry on with everything unfinished: after a restart, and on each alarm. */
  async resume(): Promise<void> {
    await this.load();
    for (const r of this.reports.values()) if (r.deletedAt && Date.now() - r.deletedAt >= UNDO_MS) await this.purge(r);
    this.pump();
    await this.sweep();
    await this.dropNotebooks();
    if (!this.busy && !this.unfinished()) await browser.alarms.clear(ALARM);
  }

  private pump(): void {
    for (const r of [...this.reports.values()].sort((a, b) => a.createdAt - b.createdAt)) {
      if (r.deletedAt) continue;
      if (r.stage !== 'done' || r.redo) {
        const making = [...this.running].filter((k) => !k.endsWith('/audio')).length;
        if (making < PARALLEL) this.run(r.id, () => (r.stage === 'done' ? this.rewrite(r) : this.make(r)));
      } else if (r.audio?.state === 'making') this.run(`${r.id}/audio`, () => this.speak(r));
    }
  }

  private run(key: string, work: () => Promise<void>): void {
    if (this.running.has(key)) return;
    this.running.add(key);
    void this.hold(work).then(() => true, (e) => {
      if (!(e instanceof Gone || e instanceof Later)) this.d.log.error(`${key} stopped`, e);
      return e instanceof Gone;
    }).then((expected) => {
      this.running.delete(key);
      void this.hold(() => this.sweep()).catch((e) => this.d.log.error('closing notebooks failed', e));
      // Out of reach, or after something unexpected, the next alarm tries again, not a tight loop.
      if (expected) this.pump();
    });
  }

  private async make(r: Report): Promise<void> {
    try {
      if (r.stage === 'notebook') await this.afford(r.mode);
      await this.openNotebook(r);
      r.stage = 'text';
      await this.save(this.live(r));
      await this.write(r, r.mode);
      r.stage = 'done';
      if (r.wantAudio) r.audio = { state: 'making', voice: r.wantAudio, at: Date.now() };
      await this.save(this.live(r));
      this.d.log.info(`report for ${r.videoId} ready (${r.mode}, ${Math.round((Date.now() - r.createdAt) / 1000)} s)`);
      if (r.from) await this.dequeue(r.from, [r.videoId]);
    } catch (e) {
      if (e instanceof Gone || e instanceof Later) throw e;
      this.d.log.warn(`report for ${r.videoId} failed (${r.stage}, ${codeOf(e)}): ${text(e)}`);
      this.state.failed[r.videoId] = { code: codeOf(e), detail: text(e), at: Date.now() };
      await this.saveState();
      await this.purge(r);
    }
  }

  // ---------- its notebook, only while needed (F-27-AC18) ----------

  /** A notebook that has read the video: the one it has, or a new one. */
  private openNotebook(r: Report): Promise<void> {
    if (r.nbReady || (r.stage === 'text' && r.sourceId)) return Promise.resolve();
    let p = this.opening.get(r.id);
    if (!p) {
      p = this.newNotebook(r).finally(() => this.opening.delete(r.id));
      this.opening.set(r.id, p);
    }
    return p;
  }
  private async newNotebook(r: Report): Promise<void> {
    if (!r.notebookId) {
      // The worker may have stopped after creating one and before noting its ID.
      let id = r.creating ? await this.d.client.findNotebook(r.id) : undefined;
      if (!id) {
        r.creating = true;
        await this.save(this.live(r));
        id = await this.d.client.createNotebook(`${t('digest.tempNotebook')} · ${r.title || r.videoId} · ${r.id}`);
      }
      Object.assign(r, { notebookId: id, sourceId: undefined, creating: undefined, primed: undefined, web: undefined });
      if (r.stage === 'notebook') r.stage = 'source';
      // Deleted meanwhile: the notebook goes too.
      if (this.reports.get(r.id) !== r) {
        await this.dropNotebook(id);
        throw new Gone();
      }
      await this.save(r);
    }
    await this.readVideo(r);
    r.nbReady = true;
    await this.save(this.live(r));
  }

  private async withNotebook<T>(r: Report, work: () => Promise<T>): Promise<T> {
    this.using.set(r.id, (this.using.get(r.id) ?? 0) + 1);
    try {
      await this.openNotebook(r);
      return await work();
    } finally {
      this.using.set(r.id, this.using.get(r.id)! - 1);
    }
  }

  /** Delete the notebooks nothing needs any more. */
  private async sweep(): Promise<void> {
    for (const r of [...this.reports.values()]) {
      if (!(r.notebookId || r.creating) || r.deletedAt || r.stage !== 'done' || r.redo || r.audio?.state === 'making') continue;
      if (this.using.get(r.id) || (r.idleUntil ?? 0) > Date.now()) continue;
      let id = r.notebookId;
      try {
        id ??= await this.d.client.findNotebook(r.id);
      } catch {
        continue; // Still marked `creating`: the next alarm looks again.
      }
      if (this.using.get(r.id) || this.reports.get(r.id) !== r) continue;
      Object.assign(r, { notebookId: undefined, sourceId: undefined, creating: undefined, nbReady: undefined, primed: undefined, web: undefined, idleUntil: undefined });
      if (id) await this.dropNotebook(id);
      await this.save(r);
    }
  }

  private async readVideo(r: Report): Promise<void> {
    const c = this.d.client;
    // After a restart the video may be in there already.
    let s = r.sourceId ? undefined : (await c.sources(r.notebookId!))[0];
    if (!s && !r.sourceId) s = await c.addVideo(r.notebookId!, r.videoId);
    const end = Date.now() + SOURCE_MAX_MS;
    for (;;) {
      if (s) {
        r.sourceId = s.id;
        Object.assign(r, infoFrom(s, r));
        await this.save(this.live(r));
        if (s.status === 2) return;
        if (s.status === 3) throw new NotebookError('source', 'Notebook could not read the video');
      }
      if (Date.now() > end) throw new NotebookError('transient', 'the video was not read in time');
      await this.sleep(SOURCE_POLL_MS);
      this.live(r);
      s = (await c.sources(r.notebookId!)).find((x) => x.id === r.sourceId);
    }
  }

  private async write(r: Report, mode: TextMode): Promise<void> {
    const c = this.d.client;
    let answer: string;
    if (mode === 'chat') {
      // One more try: a dropped connection costs little here.
      answer = await c.chat(r.notebookId!, r.sourceId!, digestPrompt(mode)).catch((e) => {
        if (codeOf(e) !== 'transient') throw e;
        this.live(r);
        return c.chat(r.notebookId!, r.sourceId!, digestPrompt(mode));
      });
      r.primed = true;
    } else {
      await this.submit(r, r, 'report', () => c.makeReport(r.notebookId!, r.sourceId!, r.title, digestPrompt(mode)));
      answer = (await this.artifact(r, r, REPORT_MAX_MS)).text ?? '';
    }
    this.live(r);
    const digest = parseDigest(answer);
    if (!digest.body && !digest.lead) throw new NotebookError('protocol', `empty report from ${answer.length} characters`);
    r.digest = digest;
    settle(r);
    const all = `${digest.lead ?? ''}\n${digest.body}`;
    const guess = await browser.i18n.detectLanguage(all.slice(0, 2000)).catch(() => undefined);
    r.lang = speechLang(all, guess?.languages[0]?.language);
  }

  // ---------- what Notebook makes on its side (F-27-AC21) ----------

  /**
   * Submit once. When it is unclear whether that worked, or the worker stopped
   * before noting it, look for what it started; only if there is nothing, submit
   * a second and last time.
   */
  private async submit(r: Report, job: Job, kind: ArtifactRow['kind'], send: () => Promise<string>): Promise<void> {
    if (job.artifactId) return;
    if (job.sent && (await this.findSent(r, job, kind))) return;
    for (;;) {
      if (job.sent?.again) throw new NotebookError('transient', `submitted the ${kind} twice, nothing came of it`);
      const had = job.sent?.had ?? (await this.d.client.artifacts(r.notebookId!)).map((x) => x.id);
      job.sent = { at: Date.now(), had, again: job.sent && true };
      await this.save(this.live(r));
      try {
        job.artifactId = await send();
        await this.save(this.live(r));
        return;
      } catch (e) {
        if (e instanceof Gone || !unsure(e)) throw e;
        this.d.log.warn(`no clear reply to submitting the ${kind} for ${r.videoId}, looking for it: ${text(e)}`);
      }
      if (await this.findSent(r, job, kind)) return;
    }
  }
  private async findSent(r: Report, job: Job, kind: ArtifactRow['kind']): Promise<boolean> {
    for (let i = 0; i < FIND_TRIES; i++) {
      if (i) await this.sleep(FIND_POLL_MS);
      this.live(r);
      const rows = await this.reach(r, job, () => this.d.client.artifacts(r.notebookId!));
      const id = rows.find((x) => x.kind === kind && !job.sent!.had.includes(x.id))?.id;
      if (!id) continue;
      job.artifactId = id;
      await this.save(this.live(r));
      return true;
    }
    return false;
  }

  /** Wait until it is made. */
  private async artifact(r: Report, job: Job, maxMs: number): Promise<ArtifactRow> {
    // Submitted by an earlier version.
    job.sent ??= { at: Date.now(), had: [] };
    for (;;) {
      const a = (await this.reach(r, job, () => this.d.client.artifacts(r.notebookId!))).find((x) => x.id === job.artifactId);
      if (a?.status === 3) return a;
      if (a?.status === 4) throw new NotebookError('protocol', 'Notebook reported a failure');
      if (Date.now() > job.sent.at + maxMs) throw new NotebookError('transient', 'not ready in time');
      await this.sleep(ARTIFACT_POLL_MS);
      this.live(r);
    }
  }

  /** Once submitted, trouble reaching Notebook is not a failure: say so and leave it to the next alarm. */
  private async reach<T>(r: Report, job: Job, work: () => Promise<T>): Promise<T> {
    let got: T;
    try {
      got = await work();
    } catch (e) {
      const code = codeOf(e);
      if (!TROUBLE.has(code) || Date.now() > job.sent!.at + REACH_MAX_MS) throw e;
      if (job.waiting !== code) this.d.log.warn(`waiting for Notebook about ${r.videoId} (${code}): ${text(e)}`);
      job.waiting = code;
      await this.save(this.live(r));
      throw new Later(text(e));
    }
    if (job.waiting) {
      job.waiting = undefined;
      await this.save(this.live(r));
    }
    return got;
  }

  /** F-27-AC15: do not submit what the budget cannot take. A meter that cannot be read stops nothing. */
  private async afford(what: keyof Quota['can']): Promise<void> {
    const q = await this.d.client.quota().catch((e) => {
      if (codeOf(e) === 'auth') throw e;
      return undefined;
    });
    if (q && !q.can[what]) throw new NotebookError('quota', `not enough left for ${what} (${Math.round(q.left)} %)`);
  }

  /** F-27-AC14: write the text again; the old one stays until the new one is there. */
  async redo(id: string, mode: TextMode): Promise<void> {
    await this.load();
    const r = this.reports.get(id);
    if (!r || r.stage !== 'done' || r.redo) return;
    r.redo = mode;
    r.redoError = undefined;
    await this.save(r);
    this.pump();
  }
  private async rewrite(r: Report): Promise<void> {
    try {
      if (!r.sent && !r.artifactId) await this.afford(r.redo!);
      await this.withNotebook(r, () => this.write(r, r.redo!));
      r.mode = r.redo!;
    } catch (e) {
      if (e instanceof Gone || e instanceof Later) throw e;
      this.d.log.warn(`rewriting ${r.videoId} failed (${codeOf(e)}): ${text(e)}`);
      r.redoError = codeOf(e);
      settle(r);
    }
    r.redo = undefined;
    await this.save(this.live(r));
  }

  // ---------- audio (F-27-AC8) ----------

  async makeAudio(id: string, voice: Voice): Promise<void> {
    await this.load();
    const r = this.reports.get(id);
    if (!r || r.stage !== 'done' || r.audio?.state === 'making') return;
    r.audio = { state: 'making', voice, at: Date.now() };
    await this.save(r);
    this.pump();
  }

  private async speak(r: Report): Promise<void> {
    const a = r.audio!;
    const c = this.d.client;
    const submitted = () => a.sent || a.artifactId;
    // One that is out of reach still holds its share.
    const holding = () => [...this.reports.values()].filter((x) => x !== r && x.audio?.state === 'making' && x.audio.sent).map((x) => x.id);
    while (!submitted() && new Set([...this.speaking, ...holding()]).size >= AUDIO_PARALLEL) {
      await this.sleep(ARTIFACT_POLL_MS);
      this.live(r);
    }
    this.speaking.add(r.id);
    try {
      if (!submitted()) {
        for (;;) {
          try {
            await this.afford('audio');
            break;
          } catch (e) {
            // What the other one holds comes back when it is done.
            if (codeOf(e) !== 'quota' || !holding().length) throw e;
          }
          await this.sleep(ARTIFACT_POLL_MS);
          this.live(r);
        }
        await this.openNotebook(r);
        a.at = Date.now();
      }
      await this.submit(r, a, 'audio', () => c.makeAudio(r.notebookId!, r.sourceId!, a.voice, r.lang ?? 'en'));
      const { url, seconds } = await this.artifact(r, a, AUDIO_MAX_MS);
      if (!url) throw new NotebookError('protocol', 'the audio has no address');
      const blob = await this.reach(r, a, () => c.download(url));
      this.live(r);
      await this.d.audio.put(r.id, blob);
      Object.assign(settle(a), { state: 'ready', seconds, bytes: blob.size });
      this.d.log.info(`audio for ${r.videoId} ready (${a.voice}, ${Math.round((Date.now() - a.at) / 1000)} s)`);
    } catch (e) {
      if (e instanceof Gone || e instanceof Later) throw e;
      this.d.log.warn(`audio for ${r.videoId} failed (${codeOf(e)}): ${text(e)}`);
      Object.assign(settle(a), { state: 'error', error: codeOf(e) });
    } finally {
      this.speaking.delete(r.id);
    }
    await this.save(this.live(r));
  }

  // ---------- follow-ups (F-27-AC13) ----------

  async ask(id: string, q: string, web: boolean, onText: (soFar: string) => void): Promise<void> {
    await this.load();
    const r = this.reports.get(id);
    if (!r?.digest) throw new NotebookError('gone', 'no such report');
    await this.hold(async () => {
      try {
        const answer = await this.withNotebook(r, async () => {
          await this.setWeb(r, web);
          const prompt = askPrompt(q, web, r.primed ? undefined : { digest: r.digest!, turns: r.chat });
          return this.d.client.chat(r.notebookId!, r.sourceId!, prompt, (x) => onText(parseAnswer(x).a));
        });
        this.live(r).chat.push({ q, ...parseAnswer(answer) });
        r.primed = true;
      } finally {
        r.idleUntil = Date.now() + IDLE_MS;
        if (this.reports.get(r.id) === r) await this.save(r);
        setTimeout(() => void this.resume().catch((e) => this.d.log.error('closing the notebook failed', e)), IDLE_MS + 100);
      }
    });
  }

  /** F-27-AC20. On is Notebook's own default, so a question can go on without it; off must hold. */
  private async setWeb(r: Report, on: boolean): Promise<void> {
    if (r.web === on) return;
    try {
      await this.d.client.setWeb(r.notebookId!, on);
      r.web = on;
    } catch (e) {
      this.d.log.warn(`switching web search ${on ? 'on' : 'off'} failed (${codeOf(e)}): ${text(e)}`);
      if (!on) throw e;
    }
  }

  async setUnread(id: string, unread: boolean): Promise<void> {
    await this.load();
    const r = this.reports.get(id);
    if (!r || r.unread === unread) return;
    r.unread = unread;
    await this.save(r);
  }

  // ---------- deleting (F-27-AC14) ----------

  async remove(id: string): Promise<void> {
    await this.load();
    const r = this.reports.get(id);
    if (!r) return;
    r.deletedAt = Date.now();
    await this.save(r);
    await browser.alarms.create(ALARM, { periodInMinutes: 1 });
    setTimeout(() => void this.resume().catch((e) => this.d.log.error('delete failed', e)), UNDO_MS + 100);
  }

  async restore(id: string): Promise<void> {
    await this.load();
    const r = this.reports.get(id);
    if (!r?.deletedAt) return;
    r.deletedAt = undefined;
    await this.save(r);
    this.pump();
  }

  private async purge(r: Report): Promise<void> {
    if (!this.reports.delete(r.id)) return;
    await browser.storage.local.remove(REPORT_PREFIX + r.id);
    if (r.audio) await this.d.audio.remove(r.id).catch((e) => this.d.log.warn('deleting the audio failed', e));
    if (r.notebookId) await this.dropNotebook(r.notebookId);
    else if (r.creating) {
      // A lost reply may have left one without its ID here.
      this.state.lost.push({ id: r.id, at: Date.now() });
      await this.saveState();
      await browser.alarms.create(ALARM, { periodInMinutes: 1 });
      await this.dropNotebooks();
    }
  }

  private async dropNotebook(id: string): Promise<void> {
    if (!this.state.notebooks.includes(id)) this.state.notebooks.push(id);
    await this.saveState();
    await browser.alarms.create(ALARM, { periodInMinutes: 1 });
    await this.dropNotebooks();
  }
  private async dropNotebooks(): Promise<void> {
    for (const x of [...this.state.lost]) {
      try {
        const id = await this.d.client.findNotebook(x.id);
        if (!id && Date.now() - x.at < CREATE_LAG_MS) continue;
        if (id && !this.state.notebooks.includes(id)) this.state.notebooks.push(id);
      } catch (e) {
        this.d.log.warn(`looking for a lost notebook failed, will try again (${codeOf(e)}): ${text(e)}`);
        continue;
      }
      this.state.lost = this.state.lost.filter((y) => y !== x);
      await this.saveState();
    }
    for (const id of [...this.state.notebooks]) {
      try {
        await this.d.client.removeNotebook(id);
      } catch (e) {
        this.d.log.warn(`deleting a notebook failed, will try again (${codeOf(e)}): ${text(e)}`);
        continue;
      }
      this.state.notebooks = this.state.notebooks.filter((x) => x !== id);
      await this.saveState();
    }
  }

  // ---------- the playlist ----------

  /** F-27-AC7: off the playlist now if a YouTube tab is there, else when one next opens. */
  async dequeue(from: ListRef, videoIds: string[]): Promise<void> {
    await this.load();
    const now = Date.now();
    this.state.removals = this.state.removals.filter((x) => !(sameList(x, from) && videoIds.includes(x.videoId)));
    this.state.removals.push(...videoIds.map((videoId) => ({ ...from, videoId, at: now })));
    for (const v of videoIds) delete this.state.failed[v];
    await this.saveState();
    const s = (await browser.storage.local.get(QUEUE_KEY))[QUEUE_KEY] as QueueSnapshot | undefined;
    if (s && sameList(s, from)) await browser.storage.local.set({ [QUEUE_KEY]: { ...s, items: s.items.filter((i) => !videoIds.includes(i.videoId)), at: now } });
    if (await this.d.dequeue(from, videoIds).catch(() => false)) await this.removed(from, videoIds);
  }

  async removed(from: ListRef, videoIds: string[]): Promise<void> {
    await this.load();
    const now = Date.now();
    for (const x of this.state.removals) if (sameList(x, from) && videoIds.includes(x.videoId)) Object.assign(x, { done: true, at: now });
    this.state.removals = this.state.removals.filter((x) => !x.done || now - x.at < REMOVED_LAG_MS);
    await this.saveState();
  }

  async waiting(identity: string): Promise<{ listId: string; videoIds: string[] }[]> {
    await this.load();
    const by = new Map<string, string[]>();
    for (const x of this.state.removals) if (x.identity === identity && !x.done) by.set(x.listId, [...(by.get(x.listId) ?? []), x.videoId]);
    return [...by].map(([listId, videoIds]) => ({ listId, videoIds }));
  }

  async setQueue(s: QueueSnapshot, added: string[] = []): Promise<void> {
    await this.load();
    const now = Date.now();
    this.state.removals = this.state.removals.filter((x) => !(sameList(x, s) && added.includes(x.videoId)) && (!x.done || now - x.at < REMOVED_LAG_MS));
    const off = new Set(this.state.removals.filter((x) => sameList(x, s)).map((x) => x.videoId));
    const seen = new Set<string>();
    const items = s.items.filter((i) => !off.has(i.videoId) && !seen.has(i.videoId) && seen.add(i.videoId));
    await this.saveState();
    await browser.storage.local.set({ [QUEUE_KEY]: { ...s, items } });
  }

  // ---------- status (F-27-AC15, F-27-AC16) ----------

  async status(fresh = false): Promise<DigestStatus> {
    try {
      await this.d.client.tokens(fresh);
    } catch (e) {
      return { signedIn: codeOf(e) !== 'auth', error: codeOf(e) };
    }
    const [quota, notebooks] = await Promise.all([this.d.client.quota().catch(() => undefined), this.d.client.countNotebooks().catch(() => undefined)]);
    return { signedIn: true, quota, notebooks };
  }
}
