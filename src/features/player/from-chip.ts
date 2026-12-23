// F-25, page side (MAIN world): YouTube's data lives here. On a watch page
// whose sidebar chip bar has no "From <channel>" chip, fetch the channel's
// videos and put our chip into the bar's data; YouTube draws it, selects it and
// shows the videos as its own sidebar items (⋮ menu included). Their "more"
// requests are browse continuations: answered here in the sidebar's own shape.
// Acts only while the isolated side sets html[FROM_LABEL_ATTR] (player feature on).

import { bodyOf, call, isOwn } from '@/features/queue/innertube';
import { FROM_ALL_ATTR, FROM_FAILED_EVENT, FROM_LABEL_ATTR } from './consts';
import { asContinuation, channelPage, isOurBar, isOurChip, VIDEOS_TAB, withChipBar, withFromChip, withoutOurBar, type ChipCloud, type LockupItem, type ContinuationItem } from './from-chip-core';

interface Data<T> extends HTMLElement { data?: T }
interface VideoDetails { videoId?: string; channelId?: string; author?: string }
interface Section { contents?: unknown[]; header?: unknown; [k: string]: unknown }

const SEL = {
  flexy: 'ytd-watch-flexy',
  section: '#secondary-inner > #related ytd-item-section-renderer',
  cloud: 'yt-chip-cloud-renderer',
} as const;

/** One video's channel videos, fetched once. */
interface Page { videoId: string; channel: string; contents: (LockupItem | ContinuationItem)[] }
let page: Promise<Page | undefined> | undefined;
let pageFor = '';
/** Our continuation tokens → the video they are for. */
const tokens = new Map<string, { current: string; channel: string }>();

const failed = (kind: 'load' | 'more', detail: string) =>
  document.dispatchEvent(new CustomEvent(FROM_FAILED_EVENT, { detail: JSON.stringify({ kind, detail }) }));

function details(): VideoDetails | undefined {
  const d = document.querySelector<Data<never> & { playerData?: { videoDetails?: VideoDetails } }>(SEL.flexy)?.playerData?.videoDetails;
  const v = new URLSearchParams(location.search).get('v');
  // Right after an in-page navigation it can still be the previous video's.
  return d?.videoId && d.videoId === v && d.channelId && d.author ? d : undefined;
}

function load(d: VideoDetails): Promise<Page | undefined> {
  if (pageFor === d.videoId && page) return page;
  pageFor = d.videoId!;
  page = call('browse', { browseId: d.channelId, params: VIDEOS_TAB }, { anonymous: true }).then((json) => {
    const p = channelPage(json, d.videoId!, d.author!);
    if (p.token) tokens.set(p.token, { current: d.videoId!, channel: d.author! });
    // F-25-AC5: no other videos, no chip.
    if (!p.items.length) return undefined;
    return { videoId: d.videoId!, channel: d.author!, contents: p.continuation ? [...p.items, p.continuation] : p.items };
  }).catch((e: unknown) => {
    // F-25-AC6: no chip; nothing was clicked, so no notice (D-037).
    failed('load', String(e));
    return undefined;
  });
  return page;
}

/** Put our chip in (or take it out when off). Safe to call often. */
async function apply(): Promise<void> {
  const html = document.documentElement;
  const template = html.getAttribute(FROM_LABEL_ATTR);
  const section = document.querySelector<Data<Section>>(SEL.section);
  const cloud = section?.querySelector<Data<ChipCloud>>(SEL.cloud);
  if (!template) {
    if (section?.data && isOurBar(section.data.header)) section.data = withoutOurBar(section.data);
    else if (cloud?.data?.chips?.some(isOurChip)) cloud.data = { ...cloud.data, chips: cloud.data.chips.filter((c) => !isOurChip(c)) };
    return;
  }
  if (location.pathname !== '/watch' || !section?.data) return;
  const d = details();
  if (!d) return;
  const p = await load(d);
  if (!p || p.videoId !== details()?.videoId) return;
  // Look again: the page may have changed while we waited.
  const sec = document.querySelector<Data<Section>>(SEL.section);
  if (!sec?.data) return;
  const cl = sec.querySelector<Data<ChipCloud>>(SEL.cloud);
  if (cl?.data?.chips) {
    // Ours is there with this label (the language may have changed): done.
    const text = template.replace('{x}', p.channel);
    if (cl.data.chips.some((c) => isOurChip(c) && c.chipCloudChipRenderer.text.simpleText === text)) return;
    const next = withFromChip(cl.data, template, p.channel, p.contents);
    if (next) cl.data = next;
  } else if (!sec.data.header && Array.isArray(sec.data.contents)) {
    // No chip bar at all (F-25-AC2): All + ours.
    sec.data = { ...sec.data, header: withChipBar(sec.data.contents, html.getAttribute(FROM_ALL_ATTR) ?? 'All', template, p.channel, p.contents) };
  }
}

/** Our "more" requests: the browse answer, reshaped as the sidebar's own (F-25-AC3). */
function installFetch(): void {
  const orig = window.fetch;
  window.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    let body: Promise<unknown> | undefined;
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (tokens.size && url.includes('/youtubei/v1/browse') && !url.includes('/browse/') && !isOwn(init)) body = bodyOf(input, init);
    } catch {
      body = undefined;
    }
    if (!body) return orig.call(this, input, init);
    return (async () => {
      const b = (await body.catch(() => undefined)) as { continuation?: string } | undefined;
      const ours = b?.continuation ? tokens.get(b.continuation) : undefined;
      if (!ours) return orig.call(this, input, init);
      try {
        const res = await orig.call(this, input, init);
        if (!res.ok) throw new Error(`browse: ${res.status}`);
        const { response, next } = asContinuation(await res.json(), ours.current, ours.channel);
        if (next) tokens.set(next, ours);
        return new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } });
      } catch (e) {
        failed('more', String(e));
        throw e;
      }
    })();
  } as typeof window.fetch;
}

export function startFromChip(): void {
  installFetch();
  let timer = 0;
  const soon = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => void apply(), 200);
  };
  for (const e of ['yt-navigate-finish', 'yt-page-data-updated']) document.addEventListener(e, soon);
  // The bar is redrawn when YouTube answers a chip; the setting comes and goes.
  new MutationObserver(soon).observe(document.documentElement, { attributes: true, attributeFilter: [FROM_LABEL_ATTR] });
  // The sidebar's own changes (one observer, moved along if YouTube replaces it).
  const relMo = new MutationObserver(soon);
  let rel: Element | null = null;
  const watchSidebar = () => {
    const now = document.querySelector('#secondary-inner > #related');
    if (!now) return false;
    if (now !== rel) {
      rel = now;
      relMo.disconnect();
      relMo.observe(now, { childList: true, subtree: true });
    }
    return true;
  };
  document.addEventListener('yt-navigate-finish', watchSidebar);
  if (!watchSidebar()) {
    const mo = new MutationObserver(() => {
      if (watchSidebar()) mo.disconnect();
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  }
  soon();
}
