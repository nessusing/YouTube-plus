import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, withDefaults, type HomeSettings } from '@/core/settings';
import { autoPerRow, homeCss, perRowFor, rowOrder, type RowKind } from '@/features/home/home-core';

const home = (h: Partial<HomeSettings> = {}): HomeSettings => ({ ...DEFAULT_SETTINGS.home, ...h });

describe('F-26 settings', () => {
  it('F-26-AC1 the compact home page is off by default', () => {
    expect(withDefaults(undefined).features.home).toBe(false);
  });

  it('F-26-AC3 only the thumbnail and its duration by default', () => {
    const h = withDefaults(undefined).home;
    expect([h.title, h.channel, h.stats, h.avatar]).toEqual([false, false, false, false]);
  });

  it('F-26-AC6 per row: auto by default; 3–10 kept, anything else back to auto', () => {
    expect(withDefaults(undefined).home.perRow).toBe(0);
    expect(withDefaults({ home: { perRow: 7 } }).home.perRow).toBe(7);
    for (const bad of [2, 11, 4.5, '5' as never, -1]) expect(withDefaults({ home: { perRow: bad } }).home.perRow).toBe(0);
  });

  it('F-26-AC7 row gap 0–16 px of its own, default 4', () => {
    expect(withDefaults(undefined).home.rowGap).toBe(4);
    expect(withDefaults({ home: { rowGap: 0 } }).home.rowGap).toBe(0);
    expect(withDefaults({ home: { rowGap: 16, gap: 2 } }).home).toMatchObject({ rowGap: 16, gap: 2 });
    expect(withDefaults({ home: { rowGap: 20 } }).home.rowGap).toBe(4);
  });

  it('F-26-AC10 sound on hover is off by default', () => {
    expect(withDefaults(undefined).home.sound).toBe(false);
    expect(withDefaults({ home: { sound: true } }).home.sound).toBe(true);
  });

  it('F-26-AC14 Shorts hidden by default', () => {
    expect(withDefaults(undefined).home.shorts).toBe(false);
    expect(withDefaults({ home: { shorts: true } }).home.shorts).toBe(true);
  });

  it('F-26-AC7 gap 0–16 px, default 4; rounded corners off by default', () => {
    const h = withDefaults(undefined).home;
    expect(h.gap).toBe(4);
    expect(h.rounded).toBe(false);
    expect(withDefaults({ home: { gap: 0 } }).home.gap).toBe(0);
    expect(withDefaults({ home: { gap: 16 } }).home.gap).toBe(16);
    expect(withDefaults({ home: { gap: 17 } }).home.gap).toBe(4);
  });

  it('F-26-AC8 keeps the top bar, hides the chips and the side guide by default', () => {
    const h = withDefaults(undefined).home;
    expect(h.hideMasthead).toBe(false);
    expect(h.hideChips).toBe(true);
    expect(h.hideGuide).toBe(true);
    expect(withDefaults({ home: { hideGuide: false, hideMasthead: true } }).home).toMatchObject({ hideGuide: false, hideMasthead: true, hideChips: true });
  });
});

describe('F-26 grid', () => {
  it('F-26-AC6 auto: about 320 px a card, 7–8 across a 2560 px window', () => {
    expect(autoPerRow(2540)).toBeGreaterThanOrEqual(7);
    expect(autoPerRow(2540)).toBeLessThanOrEqual(8);
    expect(autoPerRow(1328)).toBe(4);
    expect(autoPerRow(320)).toBe(1);
    expect(autoPerRow(0)).toBe(1);
  });

  it('F-26-AC6 a fixed number wins over the width', () => {
    expect(perRowFor(home({ perRow: 3 }), 2540)).toBe(3);
    expect(perRowFor(home({ perRow: 10 }), 800)).toBe(10);
    expect(perRowFor(home({ perRow: 0 }), 2540)).toBe(autoPerRow(2540));
  });
});

describe('F-26 page style', () => {
  /** Every rule is scoped to the home page while it is shown (F-26-AC2). */
  const rules = (css: string) => css.split('}').map((r) => r.trim()).filter((r) => r.includes('{'));

  it('F-26-AC2 every rule only applies while the home page is shown', () => {
    for (const h of [home(), home({ hideMasthead: true, rounded: true, title: true, channel: true, stats: true, avatar: true })]) {
      for (const r of rules(homeCss(h))) {
        const sel = r.slice(0, r.indexOf('{'));
        for (const part of sel.split(',')) expect(part, r).toContain('ytd-browse[page-subtype="home"]:not([hidden])');
      }
    }
  });

  it('F-26-AC3 hides the parts that are off, keeps the ones that are on', () => {
    const off = homeCss(home());
    expect(off).toContain('ytLockupMetadataViewModelAvatar');
    expect(homeCss(home({ avatar: true }))).not.toMatch(/ytLockupMetadataViewModelAvatar[^{]*\{[^}]*display:\s*none/);
  });

  it('F-26-AC7 the gap and the corners follow the settings', () => {
    expect(homeCss(home({ gap: 0 }))).toContain('--ytd-rich-grid-item-margin: 0px');
    expect(homeCss(home({ gap: 12 }))).toContain('--ytd-rich-grid-item-margin: 12px');
    expect(homeCss(home({ gap: 12, rowGap: 3 }))).toContain('--ytd-rich-grid-row-margin: 3px');
    expect(homeCss(home({ rounded: false }))).toContain('border-radius: 0');
    expect(homeCss(home({ rounded: true }))).not.toContain('border-radius: 0');
  });

  it('F-26-AC14 Shorts: hidden unless turned on; shown at twice the videos per row', () => {
    const hide = /ytd-rich-section-renderer:has\(ytd-rich-shelf-renderer\[is-shorts\]\)[^{]*\{[^}]*display:\s*none/;
    expect(homeCss(home())).toMatch(hide);
    const on = homeCss(home({ shorts: true }));
    expect(on).not.toMatch(hide);
    expect(on).toContain('--ytd-rich-grid-slim-items-per-row: calc(var(--ytpp-home-per-row, 4) * 2)');
    // As wide as the share of the row each drawn card has (fewer than twice: a little wider).
    expect(on).toContain('width: calc(100% / var(--ytpp-home-shorts, calc(var(--ytpp-home-per-row, 4) * 2)) - 4px)');
  });

  it('F-26-AC14 shown Shorts follow the card switches and the corners', () => {
    const off = homeCss(home({ shorts: true }));
    expect(off).toMatch(/shortsLockupViewModelHostOutsideMetadataTitle[^{]*\{[^}]*display:\s*none/);
    expect(off).toMatch(/shortsLockupViewModelHostOutsideMetadataSubhead[^{]*\{[^}]*display:\s*none/);
    expect(off).toMatch(/shortsLockupViewModelHostThumbnailParentContainer[^{]*\{[^}]*border-radius: 0/);
    const on = homeCss(home({ shorts: true, title: true, stats: true, rounded: true }));
    expect(on).not.toMatch(/shortsLockupViewModelHostOutsideMetadataTitle[^{]*\{[^}]*display:\s*none/);
    expect(on).not.toMatch(/shortsLockupViewModelHostOutsideMetadataSubhead[^{]*\{[^}]*display:\s*none/);
    expect(on).not.toContain('border-radius: 0');
  });

  it('F-26-AC8 each bar is hidden only when its switch is on', () => {
    expect(homeCss(home({ hideMasthead: true }))).toContain('#masthead-container');
    expect(homeCss(home({ hideMasthead: false }))).not.toContain('#masthead-container');
    expect(homeCss(home({ hideChips: true }))).toContain('ytd-rich-grid-renderer > #header');
    expect(homeCss(home({ hideChips: false }))).not.toContain('ytd-rich-grid-renderer > #header');
    expect(homeCss(home({ hideGuide: true }))).toContain('ytd-mini-guide-renderer');
    expect(homeCss(home({ hideGuide: false }))).not.toContain('ytd-mini-guide-renderer');
  });
});

describe('F-26-AC9 the row before a section', () => {
  const c = 'card', s = 'break', g = 'gone', t = 'tail';
  const seen = (kinds: RowKind[], per: number) => {
    const order = rowOrder(kinds, per);
    return kinds.map((k, i) => ({ name: `${k[0]}${i}`, at: order[i]! })).sort((a, b) => a.at - b.at).map((x) => x.name);
  };

  it('F-26-AC9 is filled with videos from after it', () => {
    expect(seen([c, c, c, s, c, c, c], 5)).toEqual(['c0', 'c1', 'c2', 'c4', 'c5', 'b3', 'c6']);
  });

  it('F-26-AC9 a full row stays as it is, and hidden items do not count', () => {
    expect(seen([c, c, s, c], 2)).toEqual(['c0', 'c1', 'b2', 'c3']);
    expect(seen([c, g, s, g, c], 2)).toEqual(['c0', 'g1', 'g3', 'c4', 'b2']);
  });

  it('F-26-AC9 sections wait in turn; "load more" stays last', () => {
    expect(seen([c, s, s, c, c, t], 2)).toEqual(['c0', 'c3', 'b1', 'b2', 'c4', 't5']);
    expect(seen([c, s, t], 4)).toEqual(['c0', 'b1', 't2']);
  });
});
