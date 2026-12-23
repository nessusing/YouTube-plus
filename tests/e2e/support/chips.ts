// The watch page's sidebar with its filter chips (F-25).
import type { Page } from '@playwright/test';

export const SIDEBAR = 'ytd-watch-flexy #secondary-inner > #related';
export const items = (page: Page) => page.locator(`${SIDEBAR} ytd-item-section-renderer #contents > yt-lockup-view-model`);
/** The video's channel. */
export const author = (page: Page) => page.evaluate(() => (document.querySelector('ytd-watch-flexy') as unknown as { playerData: { videoDetails: { author: string } } }).playerData.videoDetails.author);

/** The chip bar's data (main world): YouTube's chips and ours. */
export const chipData = (page: Page) => page.evaluate((sel) => {
  const d = (document.querySelector(`${sel} yt-chip-cloud-renderer`) as unknown as { data?: { chips?: { chipCloudChipRenderer?: { text?: { simpleText?: string }; ytppFromChip?: boolean } }[] } } | null)?.data;
  return (d?.chips ?? []).map((c) => ({ text: c.chipCloudChipRenderer?.text?.simpleText ?? '', ours: !!c.chipCloudChipRenderer?.ytppFromChip }));
}, SIDEBAR);
