// NotebookClient (F-27): the only module that talks to Gemini Notebook. Runs in
// the service worker with the browser's own Google sign-in, like F-03's client.

import { extractTokens, mapHttpStatus } from '@/features/tldr/protocol';
import {
  addedSource, addVideoParams, answerText, artifactRows, artifactsParams, audioParams, chatParams, createdId, createParams, frames,
  getParams, listParams, madeArtifact, mapStatus, notebookCount, notebookEnding, notebookSources, parseQuota, quotaParams, removeParams, reportParams, RPC, webParams,
  type ArtifactRow, type SourceRow,
} from './protocol';
import { NotebookError, type Quota, type Voice } from './types';

export const NOTEBOOK_URL = 'https://notebook.google.com';
const APP = `${NOTEBOOK_URL}/_/LabsTailwindUi/data`;
const CHAT = `${APP}/google.internal.labs.tailwind.orchestration.v1.LabsTailwindOrchestrationService/GenerateFreeFormStreamed`;
/** The home page the tokens come from is about 500 KB: not once per request. */
const TOKENS_MS = 10 * 60 * 1000;
/** No bytes from the chat for this long: give up. */
const CHAT_SILENCE_MS = 90_000;
const RPC_MS = 60_000;

interface Tokens { at: string; bl: string; sid: string }

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class NotebookClient {
  private cached: { tokens: Promise<Tokens>; until: number; account: number } | undefined;
  private reqid = 10000 + Math.floor(Math.random() * 90000);

  constructor(private account: () => number) {}

  tokens(force = false): Promise<Tokens> {
    const c = this.cached;
    if (c && !force && c.until > Date.now() && c.account === this.account()) return c.tokens;
    const tokens = this.readTokens();
    const mine = { tokens, until: Date.now() + TOKENS_MS, account: this.account() };
    this.cached = mine;
    tokens.catch(() => {
      if (this.cached === mine) this.cached = undefined;
    });
    return tokens;
  }

  private async readTokens(): Promise<Tokens> {
    const url = `${NOTEBOOK_URL}/?authuser=${this.account()}`;
    let res: Response;
    try {
      res = await fetch(url, { credentials: 'include' });
    } catch (e) {
      // Signed out, it redirects to a sign-in page we may not read, which fails like being offline.
      const again = await fetch(url, { credentials: 'include', redirect: 'manual' }).catch(() => undefined);
      throw new NotebookError(again?.type === 'opaqueredirect' ? 'auth' : 'transient', `home page: ${message(e)}`);
    }
    if (!res.ok) throw new NotebookError(mapHttpStatus(res.status).code, `home page: HTTP ${res.status}`);
    const t = extractTokens(await res.text());
    if (!t.at) throw new NotebookError('auth', 'no SNlM0e: not signed in to Gemini Notebook');
    if (!t.bl || !t.sid) throw new NotebookError('protocol', 'no cfb2h / FdrFJe in the home page');
    return { at: t.at, bl: t.bl, sid: t.sid };
  }

  private async post(base: string, query: Record<string, string>, fReq: unknown, signal: AbortSignal, fresh = false): Promise<Response> {
    const tk = await this.tokens(fresh);
    this.reqid += 100000;
    const q = new URLSearchParams({ ...query, bl: tk.bl, 'f.sid': tk.sid, hl: 'en', authuser: String(this.account()), _reqid: String(this.reqid), rt: 'c' });
    let res: Response;
    try {
      res = await fetch(`${base}?${q}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8', 'X-Same-Domain': '1' },
        body: new URLSearchParams({ 'f.req': JSON.stringify(fReq), at: tk.at }),
        signal,
      });
    } catch (e) {
      throw new NotebookError('transient', `network: ${message(e)}`);
    }
    if (res.ok) return res;
    const code = mapHttpStatus(res.status).code;
    // Tokens expire: the request was refused, so sending it again is safe.
    if (code === 'auth' && !fresh) return this.post(base, query, fReq, signal, true);
    throw new NotebookError(code, `HTTP ${res.status}`);
  }

  private async rpc(id: string, params: unknown[], notebookId?: string): Promise<unknown> {
    const res = await this.post(`${APP}/batchexecute`, { rpcids: id, 'source-path': notebookId ? `/notebook/${notebookId}` : '/' },
      [[[id, JSON.stringify(params), null, 'generic']]], AbortSignal.timeout(RPC_MS));
    const raw = await res.text().catch((e) => {
      throw new NotebookError('transient', `${id}: ${message(e)}`);
    });
    const f = frames(raw, id)[0];
    if (!f) throw new NotebookError('protocol', `${id}: no reply in ${raw.length} bytes`, true);
    if (f.status !== undefined) throw new NotebookError(mapStatus(f.status), `${id}: status ${f.status}`);
    return f.data;
  }

  async createNotebook(title: string): Promise<string> {
    const id = createdId(await this.rpc(RPC.create, createParams(title)));
    if (!id) throw new NotebookError('protocol', 'create: no notebook id');
    return id;
  }

  /** Refused, or read as failed: Notebook cannot use this video. */
  async addVideo(notebookId: string, videoId: string): Promise<SourceRow> {
    let s: SourceRow | undefined;
    try {
      s = addedSource(await this.rpc(RPC.addSource, addVideoParams(notebookId, videoId), notebookId));
    } catch (e) {
      if (e instanceof NotebookError && (e.code === 'protocol' || e.code === 'gone')) throw new NotebookError('source', e.message);
      throw e;
    }
    if (!s) throw new NotebookError('source', 'add: no source in the reply');
    return s;
  }

  async sources(notebookId: string): Promise<SourceRow[]> {
    return notebookSources(await this.rpc(RPC.get, getParams(notebookId), notebookId));
  }

  async makeReport(notebookId: string, sourceId: string, title: string, prompt: string): Promise<string> {
    const id = madeArtifact(await this.rpc(RPC.makeArtifact, reportParams(notebookId, sourceId, title, prompt), notebookId));
    if (!id) throw new NotebookError('protocol', 'report: no id', true);
    return id;
  }

  async makeAudio(notebookId: string, sourceId: string, voice: Voice, lang: string): Promise<string> {
    const id = madeArtifact(await this.rpc(RPC.makeArtifact, audioParams(notebookId, sourceId, voice, lang), notebookId));
    if (!id) throw new NotebookError('protocol', 'audio: no id', true);
    return id;
  }

  async artifacts(notebookId: string): Promise<ArtifactRow[]> {
    return artifactRows(await this.rpc(RPC.artifacts, artifactsParams(notebookId), notebookId));
  }

  /** The audio only plays from a local copy: its URL refuses an <audio> element. */
  async download(url: string): Promise<Blob> {
    let res: Response;
    try {
      res = await fetch(url, { credentials: 'include' });
      if (res.ok) return new Blob([await res.arrayBuffer()], { type: 'audio/mp4' });
    } catch (e) {
      throw new NotebookError('transient', `audio download: ${message(e)}`);
    }
    throw new NotebookError(mapHttpStatus(res.status).code, `audio download: HTTP ${res.status}`);
  }

  async removeNotebook(notebookId: string): Promise<void> {
    try {
      await this.rpc(RPC.remove, removeParams(notebookId));
    } catch (e) {
      if (!(e instanceof NotebookError) || e.code !== 'gone') throw e;
    }
  }

  /** Whether this notebook's chat may search the web (F-27-AC20). */
  async setWeb(notebookId: string, on: boolean): Promise<void> {
    await this.rpc(RPC.setTool, webParams(notebookId, on), notebookId);
  }

  async findNotebook(titleEnd: string): Promise<string | undefined> {
    return notebookEnding(await this.rpc(RPC.list, listParams()), titleEnd);
  }

  async countNotebooks(): Promise<number> {
    return notebookCount(await this.rpc(RPC.list, listParams()));
  }

  async quota(): Promise<Quota | undefined> {
    return parseQuota(await this.rpc(RPC.quota, quotaParams()));
  }

  /** Ask about the video; `onText` gets the whole answer so far each time more arrives. */
  async chat(notebookId: string, sourceId: string, question: string, onText: (soFar: string) => void = () => {}): Promise<string> {
    const ac = new AbortController();
    let timer = setTimeout(() => ac.abort(), CHAT_SILENCE_MS);
    let raw = '';
    let answer = '';
    try {
      const res = await this.post(CHAT, {}, [null, JSON.stringify(chatParams(notebookId, sourceId, question))], ac.signal);
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let status: number | undefined;
      for (;;) {
        const { done, value } = await reader.read();
        clearTimeout(timer);
        timer = setTimeout(() => ac.abort(), CHAT_SILENCE_MS);
        if (value) raw += value;
        // Only whole lines, except at the end.
        const cut = done ? raw.length : raw.lastIndexOf('\n') + 1;
        for (const f of frames(raw.slice(0, cut))) {
          if (f.status !== undefined) status = f.status;
          const text = answerText(f.data);
          if (text && text !== answer) onText((answer = text));
        }
        raw = raw.slice(cut);
        if (done) break;
      }
      if (answer) return answer;
      throw new NotebookError(status === undefined ? 'protocol' : mapStatus(status), `chat: no answer${status === undefined ? '' : `, status ${status}`}`);
    } catch (e) {
      throw e instanceof NotebookError ? e : new NotebookError('transient', `chat: ${message(e)}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
