// Digest later in YouTube tabs (F-27): puts videos on the playlist, takes done
// ones off it, and reads it for the report page.

import { initLang, t } from '@/core/i18n';
import type { Logger } from '@/core/log';
import { notify } from '@/core/notify';
import { featureOn, getSettings, onSettingsChanged } from '@/core/settings';
import type { Identity } from '@/features/queue/profiles';
import type { PageRpc } from './bridge';
import { provideDigestAdd } from './hook';
import { isDigestTabRequest, sendDigest, type DigestTabOp } from './messages';
import { topButton } from './top-button';
import { LIST_PREFIX, QUEUE_KEY, type QueueSnapshot, type VideoInfo } from './types';

/** Opening a page reads the list again only when the last reading is older. */
const FRESH_MS = 10 * 60 * 1000;
/** How long reads may lag behind an add or a removal (F-05-AC13). */
const LAG_MS = 60_000;

export class DigestTab {
  private me: Identity = { loggedIn: false, brand: false };
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private rpc: PageRpc, private log: Logger) {}

  async start(): Promise<void> {
    this.me = await this.rpc.identity();
    if (!this.me.key) return;
    const { remove } = await sendDigest<'hello'>({ op: 'hello', identity: this.me.key });
    for (const r of remove) await this.take({ op: 'remove', from: { identity: this.me.key, listId: r.listId }, videoIds: r.videoIds });
    const s = await this.stored();
    if ((!s || Date.now() - s.at > FRESH_MS) && (await this.listId())) await this.read().then((x) => x && sendDigest<'snapshot'>({ op: 'snapshot', snapshot: x }));
  }

  private async stored(): Promise<QueueSnapshot | undefined> {
    const s = (await browser.storage.local.get(QUEUE_KEY))[QUEUE_KEY] as QueueSnapshot | undefined;
    return s?.identity === this.me.key ? s : undefined;
  }
  async waiting(): Promise<number> {
    return (await this.stored())?.items.length ?? 0;
  }

  private async listId(): Promise<string | undefined> {
    const k = LIST_PREFIX + this.me.key;
    return ((await browser.storage.sync.get(k))[k] as { id?: string } | undefined)?.id;
  }
  private async newList(): Promise<string> {
    const id = await this.rpc.createList(t('digest.listName'));
    await browser.storage.sync.set({ [LIST_PREFIX + this.me.key]: { id } });
    this.log.info('made the playlist for Digest later');
    return id;
  }

  /** One at a time: two quick adds must not make two lists. */
  add(videoId: string): Promise<void> {
    const next = this.chain.then(() => this.addNow(videoId)).catch((e) => {
      this.log.error(`adding ${videoId} failed`, e);
      notify(t('digest.addFailed'), { error: true });
    });
    this.chain = next;
    return next;
  }

  private async addNow(videoId: string): Promise<void> {
    if (!this.me.key) return notify(t('digest.signedOut'), { error: true });
    const view = { action: { label: t('queue.view'), run: () => void sendDigest<'open'>({ op: 'open' }) } };
    let listId = await this.listId();
    let items: VideoInfo[] = [];
    if (listId) {
      const list = await this.rpc.readList(listId);
      items = list.items;
      // Deleted on YouTube: start a new one (F-27-AC3).
      if (!list.exists) listId = undefined;
    }
    // Reads lag behind edits, both ways: for a while after one, the snapshot knows better.
    const s = await this.stored();
    const recent = s && s.listId === listId && Date.now() - s.at < LAG_MS ? s.items : undefined;
    if (listId && (recent ?? items).some((i) => i.videoId === videoId)) return notify(t('digest.already'), view);
    // A list just made reads as missing for a second or two, but takes videos.
    listId ??= await this.newList();
    const r = await this.rpc.addToList(listId, videoId);
    if (!r.ok) throw new Error(r.error ?? 'edit_playlist failed');
    const now = await this.rpc.readList(listId).catch(() => undefined);
    const after = [...(now?.exists ? now.items : items)];
    for (const v of [...(recent ?? []), { videoId, title: '' }]) if (!after.some((i) => i.videoId === v.videoId)) after.push(v);
    await sendDigest<'snapshot'>({ op: 'snapshot', snapshot: { identity: this.me.key, listId, items: after, at: Date.now() }, added: [videoId] });
    notify(t('digest.added'), view);
  }

  private async read(): Promise<QueueSnapshot | undefined> {
    if (!this.me.key) return undefined;
    const listId = await this.listId();
    const items = listId ? (await this.rpc.readList(listId)).items : [];
    return { identity: this.me.key, listId: listId ?? '', items, at: Date.now() };
  }

  /** From the service worker; undefined: not for this tab. */
  async take(m: DigestTabOp): Promise<unknown> {
    if (m.op === 'read') return this.read();
    if (m.from.identity !== this.me.key) return undefined;
    const r = await this.rpc.removeFromList(m.from.listId, m.videoIds);
    if (!r.ok) throw new Error(r.error ?? 'edit_playlist failed');
    await sendDigest<'removed'>({ op: 'removed', from: m.from, videoIds: m.videoIds });
    return true;
  }
}

export async function startDigest(rpc: PageRpc, ready: Promise<void>, log: Logger, onAdd: (cb: (videoId: string) => void) => void): Promise<void> {
  const tab = new DigestTab(rpc, log);
  const button = topButton(() => void sendDigest<'open'>({ op: 'open' }));
  let on = featureOn(await getSettings(), 'digest');
  const add = (videoId: string) => void tab.add(videoId);
  const apply = async () => {
    provideDigestAdd(on ? add : undefined);
    void rpc.setLabel(on ? t('digest.add') : '').catch((e) => log.warn('menu entry not set', e));
    if (on) button.show(await tab.waiting());
    else button.hide();
  };
  await initLang(() => void apply());
  onAdd((id) => on && add(id));
  browser.runtime.onMessage.addListener((m: unknown, _s, reply) => {
    if (!isDigestTabRequest(m)) return;
    ready.then(() => tab.take(m)).then(reply, (e) => {
      log.warn(`playlist ${m.op} failed`, e);
      reply(undefined);
    });
    return true;
  });
  browser.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && QUEUE_KEY in c) void apply();
  });
  onSettingsChanged((s) => {
    if (featureOn(s, 'digest') === on) return;
    on = !on;
    void apply();
  });
  await ready;
  if (on) await tab.start().catch((e) => log.warn('start failed', e));
  await apply();
}
