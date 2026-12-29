// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bodyOf, createPrivatePlaylist, editPlaylist, identity, isOwn, prepare, readPlaylist } from '@/features/queue/innertube';

let cfg: Record<string, unknown>;
let cookies: string;
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
const headersOf = (init: RequestInit) => init.headers as Record<string, string>;

beforeEach(() => {
  cfg = { SESSION_INDEX: 2, INNERTUBE_CLIENT_VERSION: '2.1', INNERTUBE_CONTEXT: { client: { hl: 'en' } }, LOGGED_IN: true, DATASYNC_ID: 'a||b' };
  cookies = 'SAPISID=aaa; __Secure-3PAPISID=bbb';
  vi.spyOn(document, 'cookie', 'get').mockImplementation(() => cookies);
  vi.stubGlobal('ytcfg', { get: (k: string) => cfg[k] });
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('queue innertube requests', () => {
  it('F-05-AC1 signs as the page does, with the channel header for a brand account', async () => {
    cfg.DELEGATED_SESSION_ID = 'page-id';
    const { url, init } = await prepare('browse', { browseId: 'x' });
    expect(url).toBe('/youtubei/v1/browse?prettyPrint=false');
    const h = headersOf(init);
    expect(h.Authorization).toMatch(/^SAPISIDHASH \d+_[0-9a-f]{40} SAPISID3PHASH \d+_[0-9a-f]{40}$/);
    expect(h['X-Goog-PageId']).toBe('page-id');
    expect(h['X-Goog-AuthUser']).toBe('2');
    expect(JSON.parse(init.body as string)).toEqual({ context: { client: { hl: 'en' } }, browseId: 'x' });
    expect(isOwn(init)).toBe(true);
    expect(isOwn({ ...init })).toBe(false);
  });

  it('F-05-AC1 signed out: writes fail, anonymous reads go unsigned', async () => {
    cookies = '';
    await expect(prepare('browse/edit_playlist', {})).rejects.toMatchObject({ status: 401 });
    const { init } = await prepare('next', {}, { anonymous: true });
    expect(headersOf(init).Authorization).toBeUndefined();
    expect(headersOf(init)['X-Goog-PageId']).toBeUndefined();
  });

  it('F-05-AC13 editPlaylist reports the new entries, the server error, or a network error', async () => {
    fetchMock.mockResolvedValueOnce(json({ playlistEditResults: [{ playlistEditVideoAddedResultData: { setVideoId: 'S1' } }] }));
    expect(await editPlaylist('PL', [])).toEqual({ ok: true, status: 200, added: ['S1'] });
    fetchMock.mockResolvedValueOnce(json({ error: { message: 'nope' } }, 403));
    expect(await editPlaylist('PL', [])).toMatchObject({ ok: false, status: 403, error: 'browse/edit_playlist: 403 nope' });
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await editPlaylist('PL', [])).toMatchObject({ ok: false, status: 0 });
  });

  it('F-05-AC2 a create reply without an id is an error (daily limit)', async () => {
    fetchMock.mockResolvedValueOnce(json({ playlistId: 'PLshort' }));
    expect(await createPrivatePlaylist('YouTube +')).toBe('PLshort');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string)).toMatchObject({ privacyStatus: 'PRIVATE' });
    fetchMock.mockResolvedValueOnce(json({}));
    await expect(createPrivatePlaylist('x')).rejects.toMatchObject({ status: 500 });
  });

  it('F-05-AC3 a deleted list reads as not existing; an empty one still exists', async () => {
    fetchMock.mockResolvedValueOnce(json({ alerts: [{ alertRenderer: { type: 'ERROR' } }] }));
    expect(await readPlaylist('gone')).toEqual({ exists: false, editable: false, title: '', items: [] });
    fetchMock.mockResolvedValueOnce(json({ metadata: { playlistMetadataRenderer: { title: 'Q' } } }));
    expect(await readPlaylist('empty')).toEqual({ exists: true, editable: false, title: 'Q', items: [] });
  });

  it('F-05-AC6 tells a list that does not put new videos last: added on top, or sorted', async () => {
    const page = (toggled: boolean, order: number) => ({
      metadata: { playlistMetadataRenderer: { title: 'Q' } },
      form: { toggleFormFieldRenderer: { toggled, toggleOnAction: { playlistEditEndpoint: { actions: [{ action: 'ACTION_SET_ADD_TO_TOP', addToTop: true }] } } } },
      other: { toggleFormFieldRenderer: { toggled: true } },
      sort: { sortFilterSubMenuRenderer: { subMenuItems: [0, 1].map((n) => ({ selected: n === order, serviceEndpoint: { playlistEditEndpoint: { actions: [{ playlistVideoOrder: n }] } } })) } },
    });
    for (const [toggled, order, want] of [[false, 0, undefined], [true, 0, true], [false, 1, true]] as const) {
      fetchMock.mockResolvedValueOnce(json(page(toggled, order)));
      expect((await readPlaylist('PL')).newOnTop).toBe(want);
    }
  });

  it('F-05-AC1 identity differs per account and channel, and is absent when signed out', async () => {
    cfg.USER_ACCOUNT_NAME = 'N';
    const a = await identity();
    cfg.DATASYNC_ID = 'c||b';
    const b = await identity();
    expect(a).toMatchObject({ loggedIn: true, brand: false, name: 'N' });
    expect(a.key).toMatch(/^[0-9a-f]{16}$/);
    expect(b.key).not.toBe(a.key);
    cfg.DATASYNC_ID = '';
    expect((await identity()).key).toBeUndefined();
    cfg.LOGGED_IN = false;
    expect(await identity()).toEqual({ loggedIn: false, brand: false });
  });

  it('F-17-AC4 without DATASYNC_ID the same channel still has the same key', async () => {
    for (const [ds, delegated] of [['user||', undefined], ['channel||user', 'channel']]) {
      Object.assign(cfg, { DATASYNC_ID: ds, DELEGATED_SESSION_ID: delegated, USER_SESSION_ID: 'user' });
      const { key, pieced } = await identity();
      expect(pieced).toBe(false);
      delete cfg.DATASYNC_ID;
      expect(await identity()).toMatchObject({ key, pieced: true });
    }
  });

  it('F-05-AC11 reads the page request bodies, gzipped or not', async () => {
    expect(await bodyOf('/x', { body: '{"a":1}' })).toEqual({ a: 1 });
    const gz = await new Response(new Blob(['{"b":2}']).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    expect(await bodyOf('/x', { body: gz })).toEqual({ b: 2 });
    expect(await bodyOf(new Request('https://www.youtube.com/x', { method: 'POST', body: '{"c":3}' }))).toEqual({ c: 3 });
    expect(bodyOf('/x', { body: new URLSearchParams('a=1') })).toBeUndefined();
    expect(bodyOf('/x')).toBeUndefined();
  });
});
