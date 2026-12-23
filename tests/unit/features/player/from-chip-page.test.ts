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
    const { contents } = section().data!;
    html.removeAttribute(FROM_LABEL_ATTR);
    await vi.waitFor(() => expect(section().data!.header).toBeUndefined());
    expect(section().data!.contents).toBe(contents);
  });

  it('F-25-AC7 turned off with ours chosen, YouTube\'s own list is back', async () => {
    const own = [{ lockupViewModel: { contentId: 'rec00000001' } }];
    section().data = { contents: own };
    html.setAttribute(FROM_LABEL_ATTR, 'From {x}');
    await vi.waitFor(() => expect(chips()).toHaveLength(2));
    // YouTube, on a click on our chip: its list instead of the sidebar's.
    const all = section().data!.header as { relatedChipCloudRenderer: { content: { chipCloudRenderer: { chips: { chipCloudChipRenderer: { navigationEndpoint: { relatedChipCommand: { contents: unknown[] } } } }[] } } } };
    const { contents } = all.relatedChipCloudRenderer.content.chipCloudRenderer.chips[1]!.chipCloudChipRenderer.navigationEndpoint.relatedChipCommand;
    expect(contents).toMatchObject([{ lockupViewModel: { contentId: 'other000001' } }]);
    section().data = { ...section().data!, contents: structuredClone(contents) };
    html.removeAttribute(FROM_LABEL_ATTR);
    await vi.waitFor(() => expect(section().data).toEqual({ contents: own, header: undefined }));
  });
});
