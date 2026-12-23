// @vitest-environment happy-dom
// Digest later in a YouTube tab (F-27): the playlist, against a fake page.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setLang } from '@/core/i18n';
import { saveSettings, withDefaults } from '@/core/settings';
import type { PageRpc } from '@/features/digest/bridge';
import { DigestTab, startDigest } from '@/features/digest/content';
import { digestAdd } from '@/features/digest/hook';
import { TOP_BUTTON_TAG } from '@/features/digest/top-button';
import { LIST_PREFIX, QUEUE_KEY, type VideoInfo } from '@/features/digest/types';
import { actions, toasts } from '../../../support/toasts';

vi.mock('@/core/notify', () => import('../../../support/toasts'));

const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const v = (videoId: string): VideoInfo => ({ videoId, title: `T ${videoId}` });
let sent: Record<string, unknown>[];
let lists: Map<string, VideoInfo[]>;
let waiting: { listId: string; videoIds: string[] }[];

function page(loggedIn = true) {
  let n = 0;
  return {
    identity: vi.fn(async () => ({ loggedIn, key: loggedIn ? 'me' : undefined, brand: false })),
    createList: vi.fn(async () => {
      const id = `PL${++n}`;
      lists.set(id, []);
      return id;
    }),
    readList: vi.fn(async (id: string) => ({ exists: lists.has(id), items: [...(lists.get(id) ?? [])] })),
    addToList: vi.fn(async (id: string, videoId: string) => {
      lists.get(id)!.push(v(videoId));
      return { ok: true };
    }),
    removeFromList: vi.fn(async (id: string, ids: string[]) => {
      lists.set(id, lists.get(id)!.filter((x) => !ids.includes(x.videoId)));
      return { ok: true };
    }),
    setLabel: vi.fn(async () => {}),
  } satisfies PageRpc;
}
const ops = (op: string) => sent.filter((m) => m.op === op);
const saved = async () => ((await fakeBrowser.storage.sync.get(`${LIST_PREFIX}me`))[`${LIST_PREFIX}me`] as { id: string } | undefined)?.id;

beforeEach(() => {
  fakeBrowser.reset();
  setLang('en');
  toasts.length = 0;
  sent = [];
  lists = new Map();
  waiting = [];
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((async (m: Record<string, unknown>) => {
    sent.push(m);
    return m.op === 'hello' ? { remove: waiting } : undefined;
  }) as never);
});

async function tab(rpc = page()) {
  const t = new DigestTab(rpc, log);
  await t.start();
  return { t, rpc };
}

describe('the playlist', () => {
  it('F-27-AC3 F-27-AC4 the first video makes one private list; two quick ones do not make two', async () => {
    const { t, rpc } = await tab();
    await Promise.all([t.add('aaaaaaaaaaa'), t.add('bbbbbbbbbbb')]);
    expect(rpc.createList).toHaveBeenCalledOnce();
    expect(await saved()).toBe('PL1');
    expect(toasts.at(-1)).toEqual({ text: 'Added to Digest later', action: 'View' });
    expect(lists.get('PL1')!.map((x) => x.videoId)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
    expect(ops('snapshot').at(-1)).toMatchObject({ added: ['bbbbbbbbbbb'], snapshot: { identity: 'me', listId: 'PL1' } });
  });

  it('F-27-AC3 F-27-AC4 already in it: says so, adds nothing, and offers the page', async () => {
    const { t, rpc } = await tab();
    await t.add('aaaaaaaaaaa');
    await t.add('aaaaaaaaaaa');
    expect(rpc.addToList).toHaveBeenCalledOnce();
    expect(toasts.at(-1)).toMatchObject({ text: 'Already in Digest later', action: 'View' });
    // F-27-AC4: View opens the page.
    expect(ops('open')).toHaveLength(0);
    actions.at(-1)!();
    expect(ops('open')).toHaveLength(1);
  });

  it('F-27-AC3 F-27-AC4 reads that lag behind an add neither add it twice nor drop it from the count', async () => {
    // As in the browser: the service worker stores each snapshot.
    vi.mocked(fakeBrowser.runtime.sendMessage).mockImplementation((async (m: Record<string, unknown>) => {
      sent.push(m);
      if (m.op === 'snapshot') await fakeBrowser.storage.local.set({ [QUEUE_KEY]: m.snapshot });
      return m.op === 'hello' ? { remove: [] } : undefined;
    }) as never);
    const { t, rpc } = await tab();
    rpc.readList.mockImplementation(async (id) => ({ exists: lists.has(id), items: [] }));
    await t.add('aaaaaaaaaaa');
    await t.add('aaaaaaaaaaa');
    expect(rpc.addToList).toHaveBeenCalledOnce();
    expect(toasts.at(-1)?.text).toBe('Already in Digest later');
    await t.add('bbbbbbbbbbb');
    expect(await t.waiting()).toBe(2);
  });

  it('F-27-AC3 one just taken off, still in the reads, can go back in', async () => {
    const { t, rpc } = await tab();
    await t.add('aaaaaaaaaaa');
    await fakeBrowser.storage.local.set({ [QUEUE_KEY]: { identity: 'me', listId: 'PL1', items: [], at: Date.now() } });
    await t.add('aaaaaaaaaaa');
    expect(rpc.addToList).toHaveBeenCalledTimes(2);
  });

  it('F-27-AC3 the list deleted on YouTube: a new one is made', async () => {
    const { t } = await tab();
    await t.add('aaaaaaaaaaa');
    lists.delete('PL1');
    await t.add('bbbbbbbbbbb');
    expect(await saved()).toBe('PL2');
    expect(lists.get('PL2')!.map((x) => x.videoId)).toEqual(['bbbbbbbbbbb']);
  });

  it('F-27-AC3 signed out of YouTube: says so', async () => {
    const { t, rpc } = await tab(page(false));
    await t.add('aaaaaaaaaaa');
    expect(rpc.createList).not.toHaveBeenCalled();
    expect(toasts.at(-1)?.text).toBe('Sign in to YouTube to use Digest later');
  });

  it('F-27-AC7 opening YouTube takes off what was finished meanwhile; another channel\'s list is not touched', async () => {
    lists.set('PL9', [v('a'), v('b')]);
    waiting = [{ listId: 'PL9', videoIds: ['a'] }];
    const { t, rpc } = await tab();
    expect(lists.get('PL9')!.map((x) => x.videoId)).toEqual(['b']);
    expect(ops('removed')).toEqual([expect.objectContaining({ from: { identity: 'me', listId: 'PL9' }, videoIds: ['a'] })]);
    expect(await t.take({ op: 'remove', from: { identity: 'other', listId: 'PL9' }, videoIds: ['b'] })).toBeUndefined();
    expect(rpc.removeFromList).toHaveBeenCalledOnce();
  });

  it('F-27-AC5 reads the list for the page; no list yet is an empty one', async () => {
    const { t } = await tab();
    expect(await t.take({ op: 'read' })).toMatchObject({ identity: 'me', listId: '', items: [] });
    await t.add('aaaaaaaaaaa');
    expect(await t.take({ op: 'read' })).toMatchObject({ listId: 'PL1', items: [v('aaaaaaaaaaa')] });
  });
});

describe('on the page', () => {
  it('F-27-AC1 F-27-AC4 menu entry, tooltip button and top bar button come and go with the switch; the button counts what waits', async () => {
    document.body.innerHTML = '<ytd-masthead><div id="end"><ytd-topbar-menu-button-renderer><button id="avatar-btn"></button></ytd-topbar-menu-button-renderer></div></ytd-masthead>';
    await fakeBrowser.storage.local.set({ [QUEUE_KEY]: { identity: 'me', listId: 'PL1', items: [v('a'), v('b')], at: Date.now() } });
    const rpc = page();
    let menuAdd!: (id: string) => void;
    await startDigest(rpc, Promise.resolve(), log, (cb) => (menuAdd = cb));
    const button = () => document.querySelector<HTMLElement>(TOP_BUTTON_TAG);
    expect(button()!.dataset.count).toBe('2');
    expect(button()!.nextElementSibling!.tagName).toBe('YTD-TOPBAR-MENU-BUTTON-RENDERER');
    expect(rpc.setLabel).toHaveBeenLastCalledWith('Add to Digest later');
    digestAdd()!('aaaaaaaaaaa');
    await vi.waitFor(() => expect(rpc.addToList).toHaveBeenCalledOnce());

    const s = withDefaults(undefined);
    s.lang = 'en';
    s.features.digest = false;
    await saveSettings(s);
    await vi.waitFor(() => expect(button()).toBeNull());
    expect(rpc.setLabel).toHaveBeenLastCalledWith('');
    expect(digestAdd()).toBeUndefined();
    menuAdd('bbbbbbbbbbb');
    await new Promise((r) => setTimeout(r, 20));
    expect(rpc.addToList).toHaveBeenCalledOnce();
  });
});
