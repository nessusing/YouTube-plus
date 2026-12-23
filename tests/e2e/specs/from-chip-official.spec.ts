// F-25 with YouTube's own "From <channel>" chip, which it sends only when signed in, and then not on every load.
import { author, chipData, items } from '../support/chips';
import { VIDEOS } from '../support/env';
import { expect, test } from '../support/fixtures';

test('F-25-AC1 YouTube\'s own From chip is there: ours is not added', async ({ page, open }) => {
  let found = false;
  for (const v of [VIDEOS.a, VIDEOS.b, VIDEOS.c, VIDEOS.a]) {
    // The extension decides once it has the channel's videos (undefined: it never asked for them).
    const asked = page.waitForResponse((r) => r.url().includes('/youtubei/v1/browse') && (r.request().postData() ?? '').includes('EgZ2aWRlb3PyBgQKAjoA'), { timeout: 30_000 }).catch(() => undefined);
    await page.setViewportSize({ width: 1400, height: 1000 });
    await open(`/watch?v=${v}`);
    await expect(items(page).nth(3)).toBeVisible({ timeout: 30_000 });
    const name = await author(page);
    await expect.poll(async () => (await chipData(page)).length, { timeout: 20_000 }).toBeGreaterThan(0);
    if (!(await chipData(page)).some((c) => !c.ours && c.text.includes(name))) continue;
    found = true;
    const answer = await asked;
    expect(answer, 'the extension did ask').toBeDefined();
    await answer?.finished();
    await page.waitForTimeout(1500);
    const chips = await chipData(page);
    expect(chips.filter((c) => c.text.includes(name))).toHaveLength(1);
    expect(chips.some((c) => c.ours)).toBe(false);
    break;
  }
  // YouTube decides per load whether to send its own; skipped when it never did (D-022).
  test.skip(!found, 'YouTube showed no From chip of its own on these loads');
});
