// "Add to Digest later" in the videos' own ⋮ menus (F-27-AC2), pure parts.
// The menus that carry an Add to queue are the ones about a video, and that
// entry's command says which.

import { isQueueCommand, parseQueueAction, QUEUE_LIST_TYPE } from '@/features/queue/core';

/** Marks our entry's command: `{ [ADD_KEY]: { videoId } }`. */
export const ADD_KEY = 'ytppDigestAdd';

/** Not one of YouTube's: it leaves the space empty and main-world.ts draws ours there. */
const ICON_NAME = 'YTPP_DIGEST';

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj | undefined => (x && typeof x === 'object' ? (x as Obj) : undefined);

function queueAdd(cmd: unknown, depth = 0): unknown {
  const c = obj(cmd);
  if (!c || depth > 10) return undefined;
  if (obj(c.addToPlaylistCommand)?.listType === QUEUE_LIST_TYPE) return c;
  for (const v of Object.values(c)) {
    const hit = queueAdd(v, depth + 1);
    if (hit) return hit;
  }
  return undefined;
}

function queuedVideo(cmd: unknown): string | undefined {
  if (!isQueueCommand(cmd)) return undefined;
  const p = parseQueueAction({ actionName: 'yt-add-to-playlist-command', args: [queueAdd(cmd)] });
  return p.kind === 'queue' && p.videoIds.length === 1 ? p.videoIds[0] : undefined;
}

const newCommand = (x: unknown) => obj(obj(obj(obj(obj(x)?.listItemViewModel)?.rendererContext)?.commandContext)?.onTap)?.innertubeCommand;
const oldCommand = (x: unknown) => obj(obj(x)?.menuServiceItemRenderer)?.serviceEndpoint;
const commandOf = (x: unknown) => newCommand(x) ?? oldCommand(x);

/** The video of our own entry, if it is one. */
export function addOf(item: unknown): string | undefined {
  const v = obj(obj(commandOf(item))?.[ADD_KEY])?.videoId;
  return typeof v === 'string' ? v : undefined;
}

const command = (videoId: string) => ({ [ADD_KEY]: { videoId } });
const newItem = (label: string, videoId: string) => ({
  listItemViewModel: {
    title: { content: label },
    leadingImage: { sources: [{ clientResource: { imageName: ICON_NAME } }] },
    rendererContext: { commandContext: { onTap: { innertubeCommand: command(videoId) } } },
  },
});
const oldItem = (label: string, videoId: string) => ({
  menuServiceItemRenderer: { text: { runs: [{ text: label }] }, icon: { iconType: ICON_NAME }, serviceEndpoint: command(videoId), trackingParams: '' },
});

/** The video a menu is about: the one its Add to queue would add. */
export function menuVideo(items: unknown[]): string | undefined {
  for (const x of items) {
    const v = queuedVideo(obj(obj(x)?.listItemViewModel)?.rendererContext ?? oldCommand(x));
    if (v) return v;
  }
  return undefined;
}

/** A menu's items with ours right after Add to queue; no label, or no such entry: without ours. */
export function withAdd(items: unknown[], label: string): unknown[] {
  const rest = items.filter((x) => !addOf(x));
  if (!label) return rest;
  for (const [i, x] of rest.entries()) {
    const isNew = !!obj(x)?.listItemViewModel;
    const videoId = queuedVideo(isNew ? obj(obj(x)!.listItemViewModel)?.rendererContext : oldCommand(x));
    if (videoId) return [...rest.slice(0, i + 1), (isNew ? newItem : oldItem)(label, videoId), ...rest.slice(i + 1)];
  }
  return rest;
}
