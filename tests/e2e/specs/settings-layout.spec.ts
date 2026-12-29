// F-01 settings page layout (bug P28): in every label/options row the label
// keeps clear of its options — on every tab, in English and Chinese, in a wide
// and a narrow window. Needs no YouTube and no sign-in: its own Chromium with
// a fresh profile, so it can run on its own:
//   npx wxt build && npx playwright test -c tests/e2e/playwright.config.ts specs/settings-layout.spec.ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LAUNCH_ARGS } from '../support/env';
import { pageTip, renderedFonts, textStyle } from '../support/ui';
import { serviceWorker, storageGet, storageSet } from '../support/yt';

/** Least room between a label's text and its options, in px. */
const MIN_GAP = 16;

let ctx: BrowserContext;
let profile: string;

test.beforeAll(async () => {
  profile = mkdtempSync(join(tmpdir(), 'ytpp-layout-'));
  ctx = await chromium.launchPersistentContext(profile, { headless: true, channel: 'chromium', args: LAUNCH_ARGS, viewport: null });
  // Every tab opens (F-01-AC13).
  await serviceWorker(ctx);
  await storageSet(ctx, 'sync', { settings: { features: { danmaku: true, home: true } } });
});
test.afterAll(async () => {
  await ctx?.close();
  rmSync(profile, { recursive: true, force: true });
});

/**
 * Every visible .row on the page that is too tight: wide layout (label left of
 * the options) needs MIN_GAP between the label's longest line and the options;
 * narrow layout (label above) needs the label to end above the options.
 */
function tightRows(page: Page) {
  return page.evaluate((minGap) => {
    const out: string[] = [];
    for (const row of document.querySelectorAll<HTMLElement>('section:not([hidden]) .row')) {
      const label = row.querySelector<HTMLElement>(':scope > .row-label');
      const body = row.querySelector<HTMLElement>(':scope > .row-body');
      if (!label || !body || !label.textContent?.trim() || !row.offsetParent) continue;
      const range = document.createRange();
      range.selectNodeContents(label);
      const lines = [...range.getClientRects()];
      const textRight = Math.max(...lines.map((r) => r.right));
      const textBottom = Math.max(...lines.map((r) => r.bottom));
      const b = body.getBoundingClientRect();
      const beside = b.left > label.getBoundingClientRect().left + 1;
      if (beside ? b.left - textRight < minGap : b.top < textBottom) {
        out.push(`${label.textContent.trim()} (${beside ? `gap ${Math.round(b.left - textRight)}px` : 'overlaps'})`);
      }
    }
    return out;
  }, MIN_GAP);
}

for (const lang of ['en', 'zh'] as const) {
  for (const width of [1400, 700]) {
    test(`F-01 P28 settings rows: labels keep clear of their options (${lang}, ${width}px)`, async () => {
      const sw = await serviceWorker(ctx);
      const extId = new URL(sw.url()).host;
      const settings = ((await storageGet(ctx, 'sync', 'settings')) ?? {}) as Record<string, unknown>;
      await storageSet(ctx, 'sync', { settings: { ...settings, lang } });
      const page = await ctx.newPage();
      try {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto(`chrome-extension://${extId}/options.html`);
        const tabs = page.getByRole('tab');
        await expect(tabs.first()).toBeVisible();
        const tight: string[] = [];
        for (let i = 0; i < (await tabs.count()); i++) {
          await tabs.nth(i).click();
          const name = (await tabs.nth(i).textContent())?.trim();
          for (const r of await tightRows(page)) tight.push(`${name}: ${r}`);
        }
        expect(tight).toEqual([]);
      } finally {
        await page.close();
      }
    });
  }
}

// The switches are drawn like YouTube's own (account settings), whose values
// were read from the real page on 2026-11-30: a 36×14 track, grey on or off,
// and a 20px knob that stays within the track's ends.
const SWITCH = {
  dark: { track: '113, 113, 113', on: 'rgb(62, 166, 255)', off: 'rgb(170, 170, 170)' },
  light: { track: '144, 144, 144', on: 'rgb(6, 95, 212)', off: 'rgb(96, 96, 96)' },
} as const;

for (const scheme of ['dark', 'light'] as const) {
  test(`F-01 settings switches look like YouTube's (${scheme})`, async () => {
    const sw = await serviceWorker(ctx);
    const page = await ctx.newPage();
    try {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`chrome-extension://${new URL(sw.url()).host}/options.html`);
      const input = page.locator('section:not([hidden]) input.switch').first();
      await expect(input).toBeVisible();
      /** Set without a change event, so nothing is saved; read once the knob has slid. */
      const look = async (checked: boolean) => {
        await input.evaluate(async (i: HTMLInputElement, v) => {
          i.checked = v;
          await Promise.all(i.getAnimations({ subtree: true }).map((a) => a.finished));
        }, checked);
        return input.evaluate((i) => {
          const bar = getComputedStyle(i);
          const knob = getComputedStyle(i, '::after');
          const x = parseFloat(knob.left) + new DOMMatrix(knob.transform === 'none' ? undefined : knob.transform).m41;
          return {
            track: [bar.width, bar.height, bar.borderRadius, bar.backgroundColor],
            knob: [knob.width, knob.height, x, knob.top, knob.backgroundColor, knob.boxShadow],
          };
        });
      };
      const c = SWITCH[scheme];
      const shadow = 'rgba(0, 0, 0, 0.6) 0px 1px 5px 0px';
      expect(await look(true)).toEqual({
        track: ['36px', '14px', '8px', `rgba(${c.track}, 0.5)`],
        knob: ['20px', '20px', 16, '-3px', c.on, shadow],
      });
      expect(await look(false)).toEqual({
        track: ['36px', '14px', '8px', `rgba(${c.track}, 0.4)`],
        knob: ['20px', '20px', 0, '-3px', c.off, shadow],
      });
    } finally {
      await page.close();
    }
  });
}

async function openOptions(): Promise<Page> {
  const sw = await serviceWorker(ctx);
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${new URL(sw.url()).host}/options.html`);
  await expect(page.locator('nav button').first()).toBeVisible();
  return page;
}

test('F-01-AC13 a feature that is off: its tab is grey, says why and does not open, by link either', async () => {
  const before = await storageGet(ctx, 'sync', 'settings') as { features?: Record<string, boolean> };
  await storageSet(ctx, 'sync', { settings: { ...before, lang: 'en', features: { ...before.features, queue: false } } });
  const page = await openOptions();
  try {
    const queue = page.getByRole('tab', { name: 'Queue' });
    const general = page.getByRole('tab', { name: 'General' });
    await expect(queue).toHaveCSS('opacity', '0.4');
    await queue.click({ force: true });
    await expect(general).toHaveAttribute('aria-selected', 'true');
    await page.mouse.move(600, 500);
    await queue.hover({ force: true });
    await expect.poll(() => pageTip(page)).toContain('turn it on in General');
    await page.goto(`${page.url().split('#')[0]}#queue`);
    await page.reload();
    await expect(general).toHaveAttribute('aria-selected', 'true');
    await page.locator('input[data-feature="queue"]').first().check({ force: true });
    await queue.click();
    await expect(queue).toHaveAttribute('aria-selected', 'true');
    await expect(queue).toHaveCSS('opacity', '1');
  } finally {
    await page.close();
    await storageSet(ctx, 'sync', { settings: before });
  }
});

test('F-01-AC7 the settings page draws its text with YouTube\'s Roboto (needs Google Fonts)', async () => {
  const page = await openOptions();
  try {
    await expect.poll(() => renderedFonts(page, '.logo span'), { timeout: 20_000 }).toEqual([expect.stringMatching(/^Roboto.*\(web\)$/)]);
    // The log, monospaced: Roboto Mono.
    await page.locator('nav button').last().click();
    await expect(page.locator('#log > div').first()).toBeVisible();
    await expect.poll(() => renderedFonts(page, '#log > div'), { timeout: 20_000 }).toContainEqual(expect.stringMatching(/^Roboto Mono.*\(web\)$/));
  } finally {
    await page.close();
  }
});

test('F-01-AC8 the settings page uses the account settings pages\' sizes and weights', async () => {
  const page = await openOptions();
  try {
    const at = async (selector: string) => {
      const s = await textStyle(page.locator(selector).filter({ visible: true }).first());
      return `${s.size}/${s.line} ${s.weight}`;
    };
    expect(await at('nav h1')).toBe('18px/26px 700');
    expect(await at('nav button[aria-selected="false"]')).toBe('14px/20px 400');
    expect(await at('nav button[aria-selected="true"]')).toBe('14px/20px 500');
    expect(await at('.eyebrow')).toBe('16px/22px 500');
    expect(await at('.title')).toBe('24px/32px 700');
    expect(await at('.group h3')).toBe('20px/28px 700');
    expect(await at('.group .desc')).toBe('12px/18px 400');
    expect(await at('.switch-row .text')).toBe('14px/20px 500');
    expect(await at('.switch-row .text small')).toBe('14px/20px 400');
  } finally {
    await page.close();
  }
});

test('F-01-AC9 the settings page has no native tooltips; a dimmed group says why in YouTube\'s style', async () => {
  const page = await openOptions();
  try {
    expect(await page.locator('[title]:not([title=""])').count()).toBe(0);
    // A fresh profile is not signed in to Gemini: TL;DR's own groups are dimmed.
    const tab = page.locator('nav button', { hasText: 'TL;DR' });
    await tab.click();
    const dim = page.locator('section:not([hidden]) .group.dim').first();
    await expect(dim).toBeVisible({ timeout: 30_000 });
    // Scrolled into view first: scrolling takes a tooltip away.
    await dim.locator('h3').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await dim.locator('h3').hover();
    await expect.poll(() => pageTip(page)).not.toBe('');
    await page.mouse.move(2, 2);
    await expect.poll(() => pageTip(page)).toBe('');
  } finally {
    await page.close();
  }
});

