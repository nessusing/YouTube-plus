import { describe, expect, it } from 'vitest';
import { asContinuation, channelPage, hasFromChip, isOurChip, withFromChip, withChipBar, type Lockup } from '@/features/player/from-chip-core';

// Shapes as YouTube sends them (trimmed). IDs are made up.
const gridLockup = (id: string): { richItemRenderer: { content: { lockupViewModel: Lockup } } } => ({
  richItemRenderer: {
    content: {
      lockupViewModel: {
        contentId: id,
        contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
        contentImage: {
          thumbnailViewModel: {
            image: { sources: [{ url: `https://i.ytimg.com/vi/${id}/hq720.jpg`, width: 360, height: 202 }] },
            overlays: [
              { thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: '4:37' } }] } },
              { thumbnailHoverOverlayToggleActionsViewModel: { buttons: [] } },
            ],
          },
        },
        metadata: {
          lockupMetadataViewModel: {
            title: { content: `title ${id}` },
            metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: '17K' } }, { text: { content: '3d ago' } }] }] } },
            menuButton: { buttonViewModel: { iconName: 'MORE_VERT' } },
          },
        },
      },
    },
  },
});
const cont = (token: string, api = '/youtubei/v1/browse') => ({
  continuationItemRenderer: { trigger: 'CONTINUATION_TRIGGER_ON_ITEM_SHOWN', continuationEndpoint: { commandMetadata: { webCommandMetadata: { apiUrl: api } }, continuationCommand: { token } } },
});
const browse = (items: unknown[]) => ({
  contents: { twoColumnBrowseResultsRenderer: { tabs: [
    { tabRenderer: { title: 'Home' } },
    { tabRenderer: { selected: true, content: { richGridRenderer: { contents: items } } } },
  ] } },
});
const browseMore = (items: unknown[]) => ({
  onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: items, targetId: 'browse-feedUCxvideos' } }],
});

const chip = (text: string, extra: Record<string, unknown> = {}) => ({ chipCloudChipRenderer: { text: { simpleText: text }, isSelected: false, ...extra } });
const cloud = (...texts: string[]) => ({ chips: texts.map((t) => chip(t)), horizontalScrollable: true });

describe('channel videos as sidebar items (F-25)', () => {
  it('F-25-AC3 leaves out the video being watched and keeps the continuation', () => {
    const p = channelPage(browse([gridLockup('vidAAAAAAA1'), gridLockup('vidNOWWATCH'), gridLockup('vidAAAAAAA2'), cont('tok1')]), 'vidNOWWATCH', 'Some Channel');
    expect(p.items.map((i) => i.lockupViewModel.contentId)).toEqual(['vidAAAAAAA1', 'vidAAAAAAA2']);
    expect(p.token).toBe('tok1');
    expect(p.continuation?.continuationItemRenderer.continuationEndpoint.continuationCommand.token).toBe('tok1');
  });

  it('F-25-AC3 each item shows the channel name above views and date, like the sidebar', () => {
    const p = channelPage(browse([gridLockup('vidAAAAAAA1')]), 'x', 'Some Channel');
    const rows = (p.items[0]!.lockupViewModel.metadata as { lockupMetadataViewModel: { metadata: { contentMetadataViewModel: { metadataRows: { metadataParts: { text: { content: string } }[] }[] } } } })
      .lockupMetadataViewModel.metadata.contentMetadataViewModel.metadataRows;
    expect(rows.map((r) => r.metadataParts.map((x) => x.text.content))).toEqual([['Some Channel'], ['17K', '3d ago']]);
  });

  it('F-25-AC3 keeps the ⋮ menu and the thumbnail, drops the channel page hover buttons', () => {
    const p = channelPage(browse([gridLockup('vidAAAAAAA1')]), 'x', 'C');
    const l = p.items[0]!.lockupViewModel as unknown as { metadata: { lockupMetadataViewModel: { menuButton: unknown } }; contentImage: { thumbnailViewModel: { overlays: Record<string, unknown>[]; image: unknown } } };
    expect(l.metadata.lockupMetadataViewModel.menuButton).toBeTruthy();
    expect(l.contentImage.thumbnailViewModel.overlays.map((o) => Object.keys(o)[0])).toEqual(['thumbnailBottomOverlayViewModel']);
    expect(l.contentImage.thumbnailViewModel.image).toEqual({ sources: [{ url: 'https://i.ytimg.com/vi/vidAAAAAAA1/hq720.jpg', width: 360, height: 202 }] });
  });

  it('F-25-AC5 a channel with only this video gives nothing', () => {
    const p = channelPage(browse([gridLockup('vidNOWWATCH')]), 'vidNOWWATCH', 'C');
    expect(p.items).toEqual([]);
  });

  it('F-25-AC6 an answer without the videos tab gives nothing (not a crash)', () => {
    expect(channelPage({}, 'x', 'C').items).toEqual([]);
    expect(channelPage({ contents: { twoColumnBrowseResultsRenderer: { tabs: [] } } }, 'x', 'C').items).toEqual([]);
  });

  it('F-25-AC3 more videos come back the way the sidebar\'s own "more" answers do', () => {
    const r = asContinuation(browseMore([gridLockup('vidAAAAAAA3'), gridLockup('vidNOWWATCH'), cont('tok2')]), 'vidNOWWATCH', 'C');
    expect(r.next).toBe('tok2');
    const a = (r.response.onResponseReceivedEndpoints as { appendContinuationItemsAction: { targetId: string; continuationItems: Record<string, { contentId?: string }>[] } }[])[0]!.appendContinuationItemsAction;
    expect(a.targetId).toBe('watch-next-feed');
    expect(a.continuationItems.map((i) => Object.keys(i)[0])).toEqual(['lockupViewModel', 'continuationItemRenderer']);
    expect(a.continuationItems[0]!.lockupViewModel!.contentId).toBe('vidAAAAAAA3');
  });

  it('F-25-AC3 the last page has no continuation', () => {
    const r = asContinuation(browseMore([gridLockup('vidAAAAAAA3')]), 'x', 'C');
    expect(r.next).toBeUndefined();
  });
});

describe('the "From channel" chip (F-25)', () => {
  const contents = [{ lockupViewModel: { contentId: 'a' } }];

  it('F-25-AC1 sees YouTube\'s own "From" chip by the channel name, in any language', () => {
    expect(hasFromChip(cloud('All', 'From Some Channel', 'Related'), 'Some Channel')).toBe(true);
    expect(hasFromChip(cloud('全部', '来自Some Channel', '相关'), 'Some Channel')).toBe(true);
    expect(hasFromChip(cloud('All', 'Related', 'For you'), 'Some Channel')).toBe(false);
  });

  it('F-25-AC1 adds nothing when YouTube has its own', () => {
    expect(withFromChip(cloud('All', 'From Some Channel'), 'From {x}', 'Some Channel', contents)).toBeUndefined();
  });

  it('F-25-AC2 goes right after All, not selected, in YouTube\'s language', () => {
    const d = withFromChip(cloud('All', 'Related', 'For you'), '来自{x}', 'Some Channel', contents)!;
    expect(d.chips.map((c) => c.chipCloudChipRenderer.text.simpleText)).toEqual(['All', '来自Some Channel', 'Related', 'For you']);
    expect(d.chips[1]!.chipCloudChipRenderer.isSelected).toBe(false);
    expect(isOurChip(d.chips[1]!)).toBe(true);
    expect(d.horizontalScrollable).toBe(true);
  });

  it('F-25-AC3 clicking it shows the channel videos in the sidebar list (YouTube\'s related chip command)', () => {
    const d = withFromChip(cloud('All'), 'From {x}', 'C', contents)!;
    const cmd = (d.chips[1]!.chipCloudChipRenderer.navigationEndpoint as { relatedChipCommand: { targetSectionIdentifier: string; contents: unknown[] } }).relatedChipCommand;
    expect(cmd.targetSectionIdentifier).toBe('sid-wn-chips');
    expect(cmd.contents).toEqual(contents);
  });

  it('F-25-AC2 adding it again replaces ours instead of adding a second one', () => {
    const once = withFromChip(cloud('All', 'Related'), 'From {x}', 'C', contents)!;
    const twice = withFromChip(once, 'From {x}', 'C', contents)!;
    expect(twice.chips.filter(isOurChip)).toHaveLength(1);
    expect(twice.chips).toHaveLength(3);
  });

  it('F-25-AC2 with no chip bar at all: one with All (the list as it is) and ours', () => {
    const shown = [{ lockupViewModel: { contentId: 'r1' } }];
    const h = withChipBar(shown, 'All', 'From {x}', 'C', contents) as { relatedChipCloudRenderer: { content: { chipCloudRenderer: { chips: { chipCloudChipRenderer: { text: { simpleText: string }; isSelected: boolean; navigationEndpoint: { relatedChipCommand: { contents: unknown[]; loadCached?: boolean } } } }[] } } } };
    const chips = h.relatedChipCloudRenderer.content.chipCloudRenderer.chips;
    expect(chips.map((c) => c.chipCloudChipRenderer.text.simpleText)).toEqual(['All', 'From C']);
    expect(chips[0]!.chipCloudChipRenderer.isSelected).toBe(true);
    expect(chips[0]!.chipCloudChipRenderer.navigationEndpoint.relatedChipCommand.contents).toEqual(shown);
  });
});
