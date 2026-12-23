// F-25: the "From <channel>" chip, as data YouTube renders itself. The chip is
// one more chipCloudChipRenderer in the sidebar's chip bar; clicking it runs
// YouTube's own relatedChipCommand, which swaps the sidebar list for the
// contents it carries. The channel's videos come from the channel's Videos tab
// (browse), whose items are the same lockupViewModel the sidebar shows, laid out
// for the channel page: here they get the channel name row the sidebar has and
// lose the channel page's hover buttons. Pure; from-chip.ts does the page side.

export interface Lockup {
  contentId?: string;
  contentImage?: unknown;
  metadata?: unknown;
  [k: string]: unknown;
}
export interface LockupItem { lockupViewModel: Lockup }
export interface ContinuationItem {
  continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: string } } } & Record<string, unknown>;
}
export interface Chip {
  chipCloudChipRenderer: { text: { simpleText: string }; isSelected?: boolean; navigationEndpoint?: unknown; [k: string]: unknown };
}
export interface ChipCloud { chips: Chip[]; [k: string]: unknown }

/** The channel's Videos tab (browse params). */
export const VIDEOS_TAB = 'EgZ2aWRlb3PyBgQKAjoA';
/** The sidebar list's section, as YouTube's own chips name it. */
const SECTION = 'sid-wn-chips';
/** Where the sidebar's own "more" answers append to. */
const FEED = 'watch-next-feed';
/** Marks our chip in YouTube's data. */
const OURS = 'ytppFromChip';
/** Marks a whole chip bar we added. */
const OUR_BAR = 'ytppChipBar';

const rec = (o: unknown): Record<string, unknown> | undefined => (o && typeof o === 'object' ? (o as Record<string, unknown>) : undefined);

/** A channel page item as a sidebar item; undefined for anything else, and for the video being watched. */
function asSidebarItem(raw: unknown, current: string, channel: string): LockupItem | undefined {
  const l = rec(rec(rec(rec(raw)?.richItemRenderer)?.content)?.lockupViewModel) ?? rec(rec(raw)?.lockupViewModel);
  if (!l || l.contentId === current) return undefined;
  const out = structuredClone(l) as Lockup;
  const thumb = rec(rec(out.contentImage)?.thumbnailViewModel);
  if (Array.isArray(thumb?.overlays)) thumb.overlays = thumb.overlays.filter((o) => !rec(o)?.thumbnailHoverOverlayToggleActionsViewModel);
  const rows = rec(rec(rec(rec(out.metadata)?.lockupMetadataViewModel)?.metadata)?.contentMetadataViewModel)?.metadataRows;
  if (Array.isArray(rows)) rows.unshift({ metadataParts: [{ text: { content: channel } }] });
  return { lockupViewModel: out };
}

function asContinuationItem(raw: unknown): ContinuationItem | undefined {
  const c = rec(raw)?.continuationItemRenderer as ContinuationItem['continuationItemRenderer'] | undefined;
  return typeof c?.continuationEndpoint?.continuationCommand?.token === 'string' ? { continuationItemRenderer: c } : undefined;
}

function convert(raw: unknown[], current: string, channel: string): { items: LockupItem[]; continuation?: ContinuationItem; token?: string } {
  const items: LockupItem[] = [];
  let continuation: ContinuationItem | undefined;
  for (const r of raw) {
    const i = asSidebarItem(r, current, channel);
    if (i) items.push(i);
    continuation ??= asContinuationItem(r);
  }
  return { items, continuation, token: continuation?.continuationItemRenderer.continuationEndpoint.continuationCommand.token };
}

/** The first page of the channel's videos (a browse answer for VIDEOS_TAB). */
export function channelPage(json: unknown, current: string, channel: string): { items: LockupItem[]; continuation?: ContinuationItem; token?: string } {
  const tabs = rec(rec(rec(json)?.contents)?.twoColumnBrowseResultsRenderer)?.tabs;
  const tab = Array.isArray(tabs) ? tabs.map((t) => rec(rec(t)?.tabRenderer)).find((t) => t?.selected) : undefined;
  const grid = rec(rec(tab?.content)?.richGridRenderer)?.contents;
  return Array.isArray(grid) ? convert(grid, current, channel) : { items: [] };
}

/**
 * A browse answer for one of our continuations, rewritten as the sidebar's own
 * "more" answer (a next continuation), so YouTube appends it to the list.
 */
export function asContinuation(json: unknown, current: string, channel: string): { response: Record<string, unknown>; next?: string } {
  const raw: unknown[] = [];
  const actions = rec(json)?.onResponseReceivedActions;
  if (Array.isArray(actions)) {
    for (const a of actions) {
      const items = rec(rec(a)?.appendContinuationItemsAction)?.continuationItems;
      if (Array.isArray(items)) raw.push(...items);
    }
  }
  const { items, continuation, token } = convert(raw, current, channel);
  const continuationItems: unknown[] = [...items];
  if (continuation) continuationItems.push(continuation);
  return {
    response: { ...rec(json), onResponseReceivedActions: undefined, onResponseReceivedEndpoints: [{ appendContinuationItemsAction: { continuationItems, targetId: FEED } }] },
    next: token,
  };
}

export const isOurChip = (c: unknown): boolean => rec(rec(c)?.chipCloudChipRenderer)?.[OURS] === true;

const label = (template: string, channel: string) => template.replace('{x}', channel);

function chipFor(text: string, contents: unknown[], selected: boolean, ours: boolean): Chip {
  return {
    chipCloudChipRenderer: {
      style: { styleType: 'STYLE_DEFAULT' },
      text: { simpleText: text },
      navigationEndpoint: { relatedChipCommand: { targetSectionIdentifier: SECTION, loadCached: true, contents } },
      isSelected: selected,
      ...(ours ? { [OURS]: true } : {}),
    },
  };
}

export const isOurBar = (header: unknown): boolean => rec(rec(rec(rec(header)?.relatedChipCloudRenderer)?.content)?.chipCloudRenderer)?.[OUR_BAR] === true;

/** The videos in a sidebar list, first few. */
const firstIds = (list: unknown[]) => list.slice(0, 3).map((x) => rec(rec(x)?.lockupViewModel)?.contentId).join();

/** The sidebar without the bar we added; with ours chosen, All's list is put back (F-25-AC7). */
export function withoutOurBar<T extends { header?: unknown; contents?: unknown[] }>(data: T): T {
  const cloud = rec(rec(rec(rec(data.header)?.relatedChipCloudRenderer)?.content)?.chipCloudRenderer) as unknown as ChipCloud;
  const listOf = (c: Chip | undefined) => {
    const contents = rec(rec(c?.chipCloudChipRenderer.navigationEndpoint)?.relatedChipCommand)?.contents;
    return Array.isArray(contents) ? (contents as unknown[]) : [];
  };
  const ours = listOf(cloud.chips.find(isOurChip));
  const all = listOf(cloud.chips.find((c) => !isOurChip(c)));
  const showsOurs = ours.length > 0 && all.length > 0 && firstIds(data.contents ?? []) === firstIds(ours);
  return { ...data, header: undefined, ...(showsOurs ? { contents: all } : {}) };
}

/** YouTube's own "From <channel>" chip, whatever the language: its text holds the channel name. */
export function hasFromChip(cloud: ChipCloud, channel: string): boolean {
  return cloud.chips.some((c) => !isOurChip(c) && (c.chipCloudChipRenderer?.text?.simpleText ?? '').includes(channel));
}

/**
 * The chip bar with our chip right after the first (All); ours replaces an
 * earlier one of ours. Undefined when YouTube has its own (F-25-AC1).
 */
export function withFromChip(cloud: ChipCloud, template: string, channel: string, contents: unknown[]): ChipCloud | undefined {
  if (hasFromChip(cloud, channel)) return undefined;
  const chips = cloud.chips.filter((c) => !isOurChip(c));
  chips.splice(Math.min(1, chips.length), 0, chipFor(label(template, channel), contents, false, true));
  return { ...cloud, chips };
}

/** A whole chip bar for a sidebar that has none: All (what it shows now, selected) and ours. */
export function withChipBar(shown: unknown[], allLabel: string, template: string, channel: string, contents: unknown[]): Record<string, unknown> {
  return {
    relatedChipCloudRenderer: {
      content: {
        chipCloudRenderer: {
          chips: [chipFor(allLabel, shown, true, false), chipFor(label(template, channel), contents, false, true)],
          horizontalScrollable: true,
          [OUR_BAR]: true,
        },
      },
    },
  };
}
