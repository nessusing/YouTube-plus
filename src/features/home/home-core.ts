// F-26: the compact home page's style, built from the settings. Pure.
// Everything is scoped to the home page while it is shown (F-26-AC2): YouTube
// keeps the home page in the DOM, hidden, when another page is open.

import type { HomeSettings } from '@/core/settings';
import { PAGE_FONT } from '@/core/fonts';

/** Card width the automatic per-row count aims for (F-26-AC6). */
export const HOME_AUTO_WIDTH = 320;
/** On <html> while the feature is on; the page script acts only then. */
export const HOME_ATTR = 'data-ytpp-home';
/** On <html> while hover previews are to have sound (F-26-AC10, D-043). */
export const HOME_SOUND_ATTR = 'data-ytpp-home-sound';
/** On <html> while the side guide is to be hidden on the home page (F-26-AC8). */
export const HOME_GUIDE_ATTR = 'data-ytpp-home-guide';
/** On the card the mouse is over, kept while it is over YouTube's preview (F-26-AC4). */
export const HOME_HOVER_ATTR = 'data-ytpp-hover';
/** Our title / ⋮ overlay over the hovered card (F-26-AC4). */
export const HOVER_TAG = 'ytpp-home-hover';
/** Videos per row, set on <html> by layout.ts (F-26-AC6). */
export const PER_ROW_VAR = '--ytpp-home-per-row';

/** How many cards a Shorts shelf draws, set on the shelf by home-main.ts (F-26-AC14). */
export const SHELF_COUNT_VAR = '--ytpp-home-shorts';

/** The home page, shown. */
export const HOME_SHOWN = 'ytd-browse[page-subtype="home"]:not([hidden])';
/** Rules for things outside the home page itself (top bar, side guide, preview). */
const APP = `html[${HOME_ATTR}] ytd-app:has(${HOME_SHOWN})`;
/** Our own elements, outside ytd-app. */
const PAGE = `html[${HOME_ATTR}]:has(${HOME_SHOWN})`;
const GRID = `html[${HOME_ATTR}] ${HOME_SHOWN} ytd-rich-grid-renderer`;
const ITEM = `${GRID} ytd-rich-item-renderer`;

export function autoPerRow(width: number): number {
  return Math.max(1, Math.round(width / HOME_AUTO_WIDTH));
}

export function perRowFor(s: HomeSettings, width: number): number {
  return s.perRow > 0 ? s.perRow : autoPerRow(width);
}

/** A grid child: a video, a full-width block, "load more", or not shown. */
export type RowKind = 'card' | 'break' | 'tail' | 'gone';

/** CSS order for children not placed yet (just loaded): after the placed ones. */
const UNPLACED = 1_000_000;

/**
 * F-26-AC9: each child's CSS order, so that a full-width block waits until the
 * row before it is full. Nothing moves in the page itself.
 */
export function rowOrder(kinds: RowKind[], perRow: number): number[] {
  const order = new Array<number>(kinds.length).fill(0);
  let next = 0;
  let inRow = 0;
  let waiting: number[] = [];
  const place = (i: number) => { order[i] = next++; };
  const flush = () => {
    waiting.forEach(place);
    waiting = [];
    inRow = 0;
  };
  kinds.forEach((kind, i) => {
    if (kind === 'break') {
      waiting.push(i);
      if (!inRow) flush();
    } else if (kind === 'tail') {
      flush();
      place(i);
    } else {
      place(i);
      if (kind === 'card') inRow = (inRow + 1) % perRow;
      if (!inRow && waiting.length) flush();
    }
  });
  flush();
  return order;
}

/** Space the title overlay leaves on the right: YouTube's mute / captions buttons, then ⋮ (D-042). */
const PREVIEW_BUTTONS_PX = 56;
const MENU_PX = 40;
const OVERLAY_INSET_PX = 4;

export function homeCss(s: HomeSettings): string {
  const g = s.gap;
  const rg = s.rowGap;
  const out: string[] = [];

  // Grid (F-26-AC6, AC7, AC9): our count and gaps; sections keep their own rows.
  out.push(`${GRID} {
  --ytd-rich-grid-items-per-row: var(${PER_ROW_VAR}, 4) !important;
  --ytd-rich-grid-item-margin: ${g}px !important;
  --ytd-rich-grid-row-margin: ${rg}px !important;
  --ytd-rich-grid-shelf-margin: ${Math.max(rg, 8)}px !important;
}`);
  out.push(`${GRID} > #contents {
  width: calc(100% - ${g}px) !important;
  max-width: none !important;
  margin-left: ${g / 2}px !important;
  margin-right: ${g / 2}px !important;
  padding-top: ${rg}px !important;
}`);
  out.push(`${GRID} > #contents > * { order: ${UNPLACED}; }`);
  out.push(`${ITEM}[rendered-from-rich-grid] { width: calc(100% / var(${PER_ROW_VAR}, 4) - ${g}px) !important; min-width: 0 !important; max-width: none !important; margin-bottom: ${rg}px !important; }`);
  // YouTube's grey hover box spills 12 px around the card: it would cover the neighbours.
  out.push(`${ITEM} yt-lockup-view-model yt-touch-feedback-shape { display: none !important; }`);
  out.push(`${GRID} ytd-rich-section-renderer { margin-top: 0 !important; margin-bottom: 0 !important; }`);

  // Card parts (F-26-AC3).
  if (!s.avatar) out.push(`${ITEM} .ytLockupMetadataViewModelAvatar { display: none !important; }`);
  const row1 = '.ytContentMetadataViewModelMetadataRow:first-child';
  const first = `${row1} > .ytContentMetadataViewModelMetadataText:first-child`;
  if (!s.channel && !s.stats) out.push(`${ITEM} .ytLockupMetadataViewModelMetadata { display: none !important; }`);
  else if (!s.channel) out.push(`${ITEM} ${first}, ${ITEM} ${first} + .ytContentMetadataViewModelDelimiter { display: none !important; }`);
  else if (!s.stats) out.push(`${ITEM} ${first} ~ *, ${ITEM} .ytContentMetadataViewModelMetadataRow ~ .ytContentMetadataViewModelMetadataRow { display: none !important; }`);
  if (!s.title && !s.channel && !s.stats && !s.avatar) {
    out.push(`${ITEM} .ytLockupViewModelMetadata { height: 0 !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; }`);
  }

  // Title off: on hover, one line over the top of the thumbnail and ⋮ next to
  // the preview's mute button, clear of the preview's controls (F-26-AC4, D-042).
  // YouTube's preview sits above the whole card, so the overlay is our own
  // element (layout.ts); its ⋮ clicks the card's own ⋮, kept here, invisible,
  // under it so YouTube's menu opens in the right place.
  if (!s.title) {
    out.push(`${ITEM} .ytLockupMetadataViewModelHeadingReset { display: none !important; }`);
    out.push(`${ITEM} .ytLockupViewModelHost { position: relative !important; }`);
    out.push(`${ITEM} .ytLockupViewModelMetadata, ${ITEM} yt-lockup-metadata-view-model { position: static !important; }`);
    out.push(`${ITEM} .ytLockupMetadataViewModelMenuButton {
  position: absolute !important;
  top: ${OVERLAY_INSET_PX}px; right: ${PREVIEW_BUTTONS_PX}px;
  width: ${MENU_PX}px; height: ${MENU_PX}px;
  margin: 0 !important;
  opacity: 0 !important;
  pointer-events: none !important;
}`);
    const OVERLAY = `${PAGE} ${HOVER_TAG}`;
    out.push(`${OVERLAY} {
  position: absolute;
  z-index: 2019;
  display: block;
  pointer-events: none;
  font-family: ${PAGE_FONT};
}`);
    out.push(`${OVERLAY}[hidden] { display: none; }`);
    out.push(`${OVERLAY} .title {
  box-sizing: border-box;
  padding: 10px ${PREVIEW_BUTTONS_PX + MENU_PX + 4}px 18px 10px;
  background: linear-gradient(rgba(0, 0, 0, 0.72), rgba(0, 0, 0, 0));
  color: #fff;
  font-size: 16px;
  line-height: 22px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}`);
    out.push(`${OVERLAY} button {
  position: absolute;
  top: ${OVERLAY_INSET_PX}px; right: ${PREVIEW_BUTTONS_PX}px;
  width: ${MENU_PX}px; height: ${MENU_PX}px;
  display: flex; align-items: center; justify-content: center;
  padding: 0; border: 0; border-radius: 50%;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  cursor: pointer;
  pointer-events: auto;
}`);
    out.push(`${OVERLAY} button:hover { background: rgba(0, 0, 0, 0.8); }`);
    out.push(`${OVERLAY} button svg { width: 24px; height: 24px; fill: currentColor; }`);
  }

  // Shorts (F-26-AC14, D-043): hidden, or twice the videos per row, cards
  // trimmed like the videos. Single Shorts mixed into the grid go with the section.
  const SHELF = `${GRID} ytd-rich-shelf-renderer[is-shorts]`;
  const SHORT = `${GRID} ytm-shorts-lockup-view-model`;
  if (!s.shorts) {
    out.push(`${GRID} > #contents > ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]), ${SHELF}, ${GRID} > #contents > ytd-rich-item-renderer:has(ytm-shorts-lockup-view-model) { display: none !important; }`);
  } else {
    out.push(`${SHELF} {
  --ytd-rich-grid-slim-items-per-row: calc(var(${PER_ROW_VAR}, 4) * 2) !important;
  --ytd-rich-grid-items-per-row: calc(var(${PER_ROW_VAR}, 4) * 2) !important;
}`);
    out.push(`${SHELF} ytd-rich-item-renderer {
  width: calc(100% / var(${SHELF_COUNT_VAR}, calc(var(${PER_ROW_VAR}, 4) * 2)) - ${g}px) !important;
  min-width: 0 !important; max-width: none !important;
  margin: 0 ${g / 2}px ${rg}px !important;
}`);
    out.push(`${SHELF} yt-interaction { display: none !important; }`);
    if (!s.title) out.push(`${SHORT} .shortsLockupViewModelHostOutsideMetadataTitle { display: none !important; }`);
    if (!s.stats) out.push(`${SHORT} .shortsLockupViewModelHostOutsideMetadataSubhead { display: none !important; }`);
    if (!s.title && !s.stats) {
      // Nothing under the thumbnail: its ⋮ goes over the top right, on hover.
      out.push(`${SHORT} { position: relative !important; }`);
      out.push(`${SHORT} .shortsLockupViewModelHostOutsideMetadata {
  position: absolute !important;
  top: ${OVERLAY_INSET_PX}px; right: ${OVERLAY_INSET_PX}px;
  margin: 0 !important; padding: 0 !important;
  opacity: 0;
  transition: opacity 150ms;
}`);
      out.push(`${SHORT} .shortsLockupViewModelHostOutsideMetadataMenu { border-radius: 50%; background: rgba(0, 0, 0, 0.6); color: #fff; }`);
      out.push(`${SHORT} .shortsLockupViewModelHostOutsideMetadataMenu button { color: #fff !important; }`);
      out.push(`${SHORT}:hover .shortsLockupViewModelHostOutsideMetadata { opacity: 1; }`);
    }
    if (!s.rounded) out.push(`${SHORT} .shortsLockupViewModelHostThumbnailParentContainer, ${SHORT} yt-thumbnail-view-model, ${SHORT} .ytThumbnailViewModelImage { border-radius: 0 !important; }`);
  }

  // Corners (F-26-AC7): the thumbnail and YouTube's preview over it.
  if (!s.rounded) {
    out.push(`${ITEM} yt-thumbnail-view-model, ${ITEM} .ytThumbnailViewModelImage, ${ITEM} .ytThumbnailViewModelImage img { border-radius: 0 !important; }`);
    out.push([
      'ytd-video-preview', '.ytdVideoPreviewVideoPreviewContainer', '.ytdVideoPreviewMediaContainer',
      '.ytdVideoPreviewPlayerContainerWrapper', '.ytdVideoPreviewPlayerContainer', 'ytd-player', '#inline-preview-player',
    ].map((x) => `${APP} #video-preview ${x}`).join(', ') + ' { border-radius: 0 !important; }');
  }

  // Bars (F-26-AC8). The guide becomes a drawer ☰ pulls out over the page (home-main.ts).
  // #frosted-glass: the blurred band behind the top bar and the chips under it.
  const bar = 'var(--ytd-toolbar-height, 56px)';
  if (s.hideMasthead) {
    out.push(`${APP} #masthead-container { display: none !important; }`);
    out.push(`${APP} ytd-page-manager { margin-top: 0 !important; }`);
  }
  if (s.hideChips) out.push(`${GRID} > #header { display: none !important; }`);
  if (s.hideMasthead && s.hideChips) out.push(`${APP} #frosted-glass { display: none !important; }`);
  else if (s.hideMasthead || s.hideChips) out.push(`${APP} #frosted-glass { height: ${bar} !important; }`);
  // The chips are fixed under the top bar: move them up into its place.
  if (s.hideMasthead && !s.hideChips) out.push(`${GRID} > #header #chips-wrapper { top: 0 !important; }`);
  if (s.hideGuide) {
    out.push(`${APP} ytd-mini-guide-renderer, ${APP} tp-yt-app-drawer#guide[persistent] { display: none !important; }`);
    out.push(`${APP} ytd-page-manager { margin-left: 0 !important; }`);
  }
  return out.join('\n');
}
