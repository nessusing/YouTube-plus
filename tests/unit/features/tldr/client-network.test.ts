// GeminiWebClient against a stubbed network: what each channel sends and how
// it reads the answers (frame shapes as recorded for protocol.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { GeminiWebClient } from '@/features/tldr/client';

const APP = 'x"SNlM0e":"AT1"y"cfb2h":"boq_1"z"FdrFJe":"-42"w"d2zJAe":"AIzaK"';

/** One StreamGenerate response holding `text` for chat c_1. */
function stream(text: string): string {
  const f = JSON.stringify([['wrb.fr', null, JSON.stringify([null, ['c_1', 'r_1'], null, null, [['rc_1', [text]]]])]]);
  return `)]}'\n\n${f.length + 1}\n${f}\n`;
}
const chFrame = (items: unknown[]) => {
  const f = JSON.stringify(items);
  return `${f.length}\n${f}`;
};

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;
const calls: { url: string; body: string }[] = [];
function network(route: Route) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: String(init?.body ?? '') });
    return route(url, init);
  }));
}
/** The app page, and `other` for everything else. */
const withApp = (other: Route): Route => (url, init) => (url.endsWith('/app') ? new Response(APP) : other(url, init));

/** The SAPISID cookie processSession signs with; none by default. */
const sapisid = (value?: string) => {
  vi.spyOn(fakeBrowser.cookies, 'get').mockImplementation((async () => (value ? { value } : null)) as never);
};

beforeEach(() => {
  fakeBrowser.reset();
  calls.length = 0;
  sapisid();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('sign-in tokens', () => {
  it('F-03-AC12 reads them from the app page of the chosen account', async () => {
    network(withApp(() => new Response('')));
    expect(await new GeminiWebClient(() => 2).tokens()).toEqual({ at: 'AT1', bl: 'boq_1', sid: '-42', key: 'AIzaK' });
    expect(calls[0]!.url).toBe('https://gemini.google.com/u/2/app');
  });

  it('F-03-AC12 no token in the page means signed out; a server error does not', async () => {
    network(() => new Response('<html>sign in</html>'));
    await expect(new GeminiWebClient(() => 0).tokens()).rejects.toMatchObject({ error: { code: 'auth' } });
    network(() => new Response('', { status: 503 }));
    await expect(new GeminiWebClient(() => 0).tokens()).rejects.toMatchObject({ error: { code: 'transient' } });
    network(() => new Response('"SNlM0e":"AT1"'));
    await expect(new GeminiWebClient(() => 0).tokens()).rejects.toMatchObject({ error: { code: 'protocol' } });
    // Sent on to a sign-in page: fetch fails as if offline, but it is a missing sign-in (F-03-AC14).
    vi.stubGlobal('fetch', vi.fn(async (_u: string, i?: RequestInit) => {
      if (i?.redirect === 'manual') return { type: 'opaqueredirect' };
      throw new TypeError('Failed to fetch');
    }));
    await expect(new GeminiWebClient(() => 0).tokens()).rejects.toMatchObject({ error: { code: 'auth' } });
  });
});

describe('StreamGenerate', () => {
  // No SAPISID cookie here, so processSession fails with `auth` and the old channel is used.
  const answer = (res: () => Response) => {
    network(withApp(res));
    return new GeminiWebClient(() => 0).generate('p');
  };

  it('F-03-AC10 a summary that talks about CAPTCHAs is a summary, not a block', async () => {
    const text = '{"status":"ok","points":["How a CAPTCHA decides your traffic is unusual traffic"]}';
    await expect(answer(() => new Response(stream(text)))).resolves.toMatchObject({ text, cid: 'c_1' });
  });

  it('F-03-AC10 a CAPTCHA page instead of an answer pauses', async () => {
    await expect(answer(() => new Response('<html>Our systems have detected unusual traffic</html>')))
      .rejects.toMatchObject({ error: { code: 'blocked' } });
  });

  it('F-03-AC10 HTTP 429, an error code in the stream, and an empty answer', async () => {
    await expect(answer(() => new Response('', { status: 429 }))).rejects.toMatchObject({ error: { code: 'blocked' } });
    await expect(answer(() => new Response(")]}'\n31\n[[\"x\",\"BardErrorInfo [1037]\"]]\n"))).rejects.toMatchObject({ error: { code: 'quota' } });
    // Protocol on this channel, auth on the other: the user is told to sign in.
    await expect(answer(() => new Response(")]}'\n"))).rejects.toMatchObject({ error: { code: 'auth' } });
  });
});

describe('processSession', () => {
  /** A server that answers each upstream message on the open downstream. */
  function channel(answerText: string) {
    let down!: ReadableStreamDefaultController<Uint8Array>;
    const push = (items: unknown[]) => down.enqueue(new TextEncoder().encode(chFrame(items)));
    network(withApp((_url, init) => {
      const body = String(init?.body ?? '');
      if (body === 'count=0') return new Response(chFrame([[0, ['c', 'SID-1']]]), { headers: { 'X-HTTP-Session-Id': 'G1' } });
      if (init?.method === 'GET') return new Response(new ReadableStream<Uint8Array>({ start: (c) => { down = c; } }));
      if (body.includes('ofs=0')) setTimeout(() => push([[1, [[[]]]]]), 0);
      if (body.includes('ofs=1')) {
        const reply = [null, ['c_2', 'r_1'], null, null, [['rc', [answerText]]]];
        const candidate = [1, ['r_1'], null, [null, null, null, reply]];
        const payload = [[null, [7, null, null, null, null, null, [candidate]]]];
        setTimeout(() => push([[2, payload]]), 0);
      }
      if (body.includes('ofs=2')) setTimeout(() => push([[3, ['close']]]), 0);
      return new Response('ok');
    }));
  }

  it('F-03-AC7 handshake, the three upstream messages, then the answer', async () => {
    sapisid('sapisid');
    channel('{"points":["a"]}');
    const c = new GeminiWebClient(() => 1);
    await expect(c.generate('the prompt')).resolves.toMatchObject({ text: '{"points":["a"]}', cid: 'c_2' });
    expect(c.lastChannel).toBe('processSession');
    const upstream = calls.map((x) => x.body).filter((b) => b.startsWith('count=1'));
    expect(upstream.map((b) => /ofs=(\d)/.exec(b)![1])).toEqual(['0', '1', '2']);
    expect(decodeURIComponent(upstream[0]!)).not.toContain('the prompt');
    expect(decodeURIComponent(upstream[1]!)).toContain('the prompt');
    expect(calls.some((x) => x.url.includes('SID=SID-1') && x.url.includes('gsessionid=G1'))).toBe(true);
  });
});

describe('deleting the chat', () => {
  it('F-03-AC8 asks batchexecute to delete it; anything but an acknowledgement is a failure', async () => {
    network(withApp(() => new Response(')]}\' [["wrb.fr","GzXR5e","[]"]]')));
    await new GeminiWebClient(() => 0).deleteConversation('c_9');
    const del = calls.at(-1)!;
    expect(del.url).toContain('rpcids=GzXR5e');
    expect(decodeURIComponent(del.body)).toContain('c_9');
    network(withApp(() => new Response('nope')));
    await expect(new GeminiWebClient(() => 0).deleteConversation('c_9')).rejects.toThrow('delete c_9');
  });
});

describe('cached tokens', () => {
  const ok = () => new Response(stream('hi'));
  const pages = () => calls.filter((c) => c.url.endsWith('/app')).length;

  it('F-03-AC16 generating and deleting reuse them for five minutes, per account', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let account = 0;
    network(withApp((url) => (url.includes('GzXR5e') ? new Response('"GzXR5e"') : ok())));
    const c = new GeminiWebClient(() => account);
    await c.generate('p');
    await c.deleteConversation('c_1');
    await c.generate('p');
    expect(pages()).toBe(1);
    account = 1;
    await c.generate('p');
    expect(pages()).toBe(2);
    vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1);
    await c.generate('p');
    expect(pages()).toBe(3);
    await c.tokens();
    expect(pages()).toBe(4);
    vi.useRealTimers();
  });

  it('F-03-AC16 old tokens that are refused are fetched again, once', async () => {
    let refuse = 0;
    network(withApp(() => (refuse-- > 0 ? new Response('', { status: 400 }) : ok())));
    const c = new GeminiWebClient(() => 0);
    await c.generate('p');
    refuse = 1;
    await expect(c.generate('p')).resolves.toMatchObject({ text: 'hi' });
    expect(pages()).toBe(2);
    refuse = 5;
    await expect(c.generate('p')).rejects.toMatchObject({ error: { code: 'auth' } });
    expect(pages()).toBe(3);
  });

  it('F-03-AC16 F-03-AC8 an empty answer says nothing about the tokens: not asked again, and its chat is not forgotten', async () => {
    let text = 'hi';
    network(withApp(() => new Response(stream(text))));
    const c = new GeminiWebClient(() => 0);
    await c.generate('p');
    expect(c.takeStrays()).toEqual([]);
    text = '';
    calls.length = 0;
    await expect(c.generate('p')).rejects.toMatchObject({ message: expect.stringContaining('no SAPISID') });
    expect(calls.map((x) => x.url.split('?')[0]!.split('/').at(-1))).toEqual(['StreamGenerate']);
    expect(c.takeStrays()).toEqual(['c_1']);
    expect(c.takeStrays()).toEqual([]);
  });

  it('F-03-AC16 a delete refused with old tokens is tried again with new ones', async () => {
    let n = 0;
    network(withApp((url) => (url.includes('GzXR5e') ? new Response(n++ === 1 ? 'nope' : '"GzXR5e"') : ok())));
    const c = new GeminiWebClient(() => 0);
    await c.deleteConversation('c_1');
    await c.deleteConversation('c_2');
    expect(pages()).toBe(2);
  });
});

describe('not waiting for ever', () => {
  it('F-03-AC7 StreamGenerate is given three minutes', async () => {
    const limit = vi.spyOn(AbortSignal, 'timeout');
    network(withApp((_u, init) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return new Response(stream('hi'));
    }));
    await new GeminiWebClient(() => 0).generate('p');
    expect(limit).toHaveBeenCalledWith(180_000);
  });

  it('F-03-AC7 nor do the app page and deleting a chat hold the queue up: thirty seconds', async () => {
    const limit = vi.spyOn(AbortSignal, 'timeout');
    network((url, init) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return new Response(url.endsWith('/app') ? APP : '"GzXR5e"');
    });
    await new GeminiWebClient(() => 0).deleteConversation('c_1');
    expect(limit.mock.calls).toEqual([[30_000], [30_000]]);
  });

  it.each([['nothing', ''], ['something', chFrame([[1, ['noop']]])]])('F-03-AC7 a downstream that says %s and closes is reopened a second later', async (_what, said) => {
    sapisid('s');
    const gets: number[] = [];
    network(withApp((_u, init) => {
      if (String(init?.body) === 'count=0') return new Response(chFrame([[0, ['c', 'SID-1']]]), { headers: { 'X-HTTP-Session-Id': 'G1' } });
      if (init?.method === 'GET') return new Response(said, { status: gets.push(Date.now()) < 3 ? 200 : 500 });
      return new Response('ok');
    }));
    await expect(new GeminiWebClient(() => 0).generate('p')).rejects.toMatchObject({ error: { code: 'transient' } });
    expect(gets[2]! - gets[0]!).toBeGreaterThanOrEqual(1900);
  });
});
