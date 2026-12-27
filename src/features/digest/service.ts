// Digest in the service worker (F-27): makes the reports and audio, and
// is the only writer of what it stores. Every step is saved as it is taken, so
// a stopped worker carries on where it was (F-27-AC9).

import { t } from '@/core/i18n';
import type { Logger } from '@/core/log';
import { keysWithPrefix } from '@/core/storage-usage';
import type { AudioStore } from './audio-store';
import type { NotebookClient } from './client';
import { askPrompt, digestPrompt, infoFrom, parseAnswer, parseDigest, speechLang } from './protocol';
import {
  NotebookError, QUEUE_KEY, REPORT_PREFIX, STATE_KEY, type DigestOptions, type DigestStatus, type FailCode, type FailedMap, type ListRef, type QueueSnapshot,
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

const codeOf = (e: unknown): FailCode => (e instanceof NotebookError ? e.code : 'transient');
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sameList = (a: ListRef, b: ListRef) => a.identity === b.identity && a.listId === b.listId;

export class DigestService {
  private reports = new Map<string, Report>();
  private state: State = { failed: {}, removals: [], notebooks: [] };
  private loaded: Promise<void> | undefined;
  /** Reports, and `<id>/audio`, being worked on in this worker. */
  private running = new Set<string>();
  private audioRunning = 0;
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
    return this.state.notebooks.length > 0 || [...this.reports.values()].some((r) => r.deletedAt || r.stage !== 'done' || r.redo || r.audio?.state === 'making' || r.notebookId || r.creating);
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
      if (!(e instanceof Gone)) this.d.log.error(`${key} stopped`, e);
      return e instanceof Gone;
    }).then((expected) => {
      this.running.delete(key);
      void this.hold(() => this.sweep()).catch((e) => this.d.log.error('closing notebooks failed', e));
      // After something unexpected, the next alarm tries again, not a tight loop.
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
      if (e instanceof Gone) throw e;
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
      const id = r.notebookId ?? (await this.d.client.findNotebook(r.id).catch(() => undefined));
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
      if (!r.artifactId) {
        r.artifactId = await c.makeReport(r.notebookId!, r.sourceId!, r.title, digestPrompt(mode));
        await this.save(this.live(r));
      }
      answer = (await this.artifact(r, r.artifactId, REPORT_MAX_MS)).text ?? '';
    }
    this.live(r);
    const digest = parseDigest(answer);
    if (!digest.body && !digest.lead) throw new NotebookError('protocol', `empty report from ${answer.length} characters`);
    r.digest = digest;
    r.artifactId = undefined;
    const all = `${digest.lead ?? ''}\n${digest.body}`;
    const guess = await browser.i18n.detectLanguage(all.slice(0, 2000)).catch(() => undefined);
    r.lang = speechLang(all, guess?.languages[0]?.language);
  }

  private async artifact(r: Report, id: string, maxMs: number) {
    const end = Date.now() + maxMs;
    let misses = 0;
    for (;;) {
      try {
        const a = (await this.d.client.artifacts(r.notebookId!)).find((x) => x.id === id);
        if (a?.status === 3) return a;
        if (a?.status === 4) throw new NotebookError('protocol', 'Notebook reported a failure');
        misses = 0;
      } catch (e) {
        // A few failed polls are not a failed report.
        if (codeOf(e) !== 'transient' || ++misses > 5) throw e;
      }
      if (Date.now() > end) throw new NotebookError('transient', 'not ready in time');
      await this.sleep(ARTIFACT_POLL_MS);
      this.live(r);
    }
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
      if (!r.artifactId) await this.afford(r.redo!);
      await this.withNotebook(r, () => this.write(r, r.redo!));
      r.mode = r.redo!;
    } catch (e) {
      if (e instanceof Gone) throw e;
      this.d.log.warn(`rewriting ${r.videoId} failed (${codeOf(e)}): ${text(e)}`);
      r.redoError = codeOf(e);
      r.artifactId = undefined;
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
    while (this.audioRunning >= AUDIO_PARALLEL) {
      await this.sleep(ARTIFACT_POLL_MS);
      this.live(r);
    }
    this.audioRunning++;
    try {
      if (!a.artifactId) {
        for (;;) {
          try {
            await this.afford('audio');
            break;
          } catch (e) {
            // What the other one holds comes back when it is done.
            if (codeOf(e) !== 'quota' || this.audioRunning < 2) throw e;
          }
          await this.sleep(ARTIFACT_POLL_MS);
          this.live(r);
        }
        await this.openNotebook(r);
        a.artifactId = await c.makeAudio(r.notebookId!, r.sourceId!, a.voice, r.lang ?? 'en');
        a.at = Date.now();
        await this.save(this.live(r));
      }
      const done = await this.artifact(r, a.artifactId, AUDIO_MAX_MS);
      if (!done.url) throw new NotebookError('protocol', 'the audio has no address');
      const blob = await c.download(done.url);
      this.live(r);
      await this.d.audio.put(r.id, blob);
      Object.assign(a, { state: 'ready', seconds: done.seconds, bytes: blob.size, artifactId: undefined });
      this.d.log.info(`audio for ${r.videoId} ready (${a.voice}, ${Math.round((Date.now() - a.at) / 1000)} s)`);
    } catch (e) {
      if (e instanceof Gone) throw e;
      this.d.log.warn(`audio for ${r.videoId} failed (${codeOf(e)}): ${text(e)}`);
      Object.assign(a, { state: 'error', error: codeOf(e), artifactId: undefined });
    } finally {
      this.audioRunning--;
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
    // A lost reply may have left one without its ID here.
    const id = r.notebookId ?? (r.creating ? await this.d.client.findNotebook(r.id).catch(() => undefined) : undefined);
    if (id) await this.dropNotebook(id);
  }

  private async dropNotebook(id: string): Promise<void> {
    if (!this.state.notebooks.includes(id)) this.state.notebooks.push(id);
    await this.saveState();
    await browser.alarms.create(ALARM, { periodInMinutes: 1 });
    await this.dropNotebooks();
  }
  private async dropNotebooks(): Promise<void> {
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
