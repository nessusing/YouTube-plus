import { describe, expect, it } from 'vitest';
import { addOf, withAdd } from '@/features/digest/menu';

const add = (videoId: string) => ({ signalServiceEndpoint: { actions: [{ addToPlaylistCommand: { listType: 'PLAYLIST_EDIT_LIST_TYPE_QUEUE', videoId, videoIds: [videoId] } }] } });
const newRow = (title: string, cmd: unknown) => ({ listItemViewModel: { title: { content: title }, rendererContext: { commandContext: { onTap: { innertubeCommand: cmd } } } } });
const oldRow = (title: string, cmd: unknown) => ({ menuServiceItemRenderer: { text: { runs: [{ text: title }] }, serviceEndpoint: cmd } });

describe('the entry in a video\'s ⋮ menu', () => {
  for (const [name, row] of [['new-style', newRow], ['old-style', oldRow]] as const) {
    it(`F-27-AC2 ${name}: right after Add to queue, for the same video, and only once`, () => {
      const menu = [row('Add to queue', add('aaaaaaaaaaa')), row('Share', { shareEndpoint: {} })];
      const got = withAdd(menu, 'Add to Digest later');
      expect(got.map(addOf)).toEqual([undefined, 'aaaaaaaaaaa', undefined]);
      expect(withAdd(got, 'Add to Digest later')).toEqual(got);
      expect(JSON.stringify(got[1])).toContain('Add to Digest later');
    });
  }

  it('F-27-AC2 menus that are not about one video are left alone', () => {
    const menu = [newRow('Clear', { x: 1 })];
    expect(withAdd(menu, 'Add')).toEqual(menu);
  });

  it('F-27-AC1 switched off, the entry is taken out again', () => {
    const menu = [newRow('Add to queue', add('aaaaaaaaaaa'))];
    expect(withAdd(withAdd(menu, 'Add'), '')).toEqual(menu);
  });

  it('F-27-AC2 a reused menu gets the new video, not the last one', () => {
    const got = withAdd([newRow('Add to queue', add('aaaaaaaaaaa'))], 'Add');
    got[0] = newRow('Add to queue', add('bbbbbbbbbbb'));
    expect(withAdd(got, 'Add').map(addOf)).toEqual([undefined, 'bbbbbbbbbbb']);
  });
});
