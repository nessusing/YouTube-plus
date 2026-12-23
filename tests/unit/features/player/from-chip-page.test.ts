// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FROM_ALL_ATTR, FROM_LABEL_ATTR } from '@/features/player/consts';
import { startFromChip } from '@/features/player/from-chip';

const call = vi.hoisted(() => vi.fn());
vi.mock('@/features/queue/innertube', () => ({ call, bodyOf: () => undefined, isOwn: () => false }));

type Section = HTMLElement & { data?: { header?: unknown; contents: unknown[] } };
const section = () => document.querySelector<Section>('ytd-item-section-renderer')!;
const chips = () => (section().data!.header as { relatedChipCloudRenderer: { content: { chipCloudRenderer: { chips: { chipCloudChipRenderer: { text: { simpleText: string } } }[] } } } } | undefined)
  ?.relatedChipCloudRenderer.content.chipCloudRenderer.chips.map((c) => c.chipCloudChipRenderer.text.simpleText);
const html = document.documentElement;

beforeAll(() => {
  history.replaceState(null, '', '/watch?v=video000001');
  document.body.innerHTML = '<ytd-watch-flexy></ytd-watch-flexy><div id="secondary-inner"><div id="related"><ytd-item-section-renderer></ytd-item-section-renderer></div></div>';
  Object.assign(document.querySelector('ytd-watch-flexy')!, { playerData: { videoDetails: { videoId: 'video000001', channelId: 'UC1', author: 'Ch' } } });
  section().data = { contents: [{}] };
  call.mockResolvedValue({ contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { selected: true, content: { richGridRenderer: { contents: [{ richItemRenderer: { content: { lockupViewModel: { contentId: 'other000001' } } } }] } } } }] } } });
  startFromChip();
});

describe('a sidebar with no chip bar', () => {
  it('F-25-AC2 gets All and ours', async () => {
    html.setAttribute(FROM_ALL_ATTR, 'All');
    html.setAttribute(FROM_LABEL_ATTR, 'From {x}');
    await vi.waitFor(() => expect(chips()).toEqual(['All', 'From Ch']));
  });

  it('F-25-AC7 turned off, the whole bar we added goes, not only our chip', async () => {
    html.removeAttribute(FROM_LABEL_ATTR);
    await vi.waitFor(() => expect(section().data!.header).toBeUndefined());
  });
});
