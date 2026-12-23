// F-01-AC7 / AC9, read off the sources: only YouTube's own fonts, and no
// native (browser-drawn) tooltips. What actually renders is checked on L4.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MONO_FONT, PAGE_FONT, PLAYER_FONT } from '@/core/fonts';

const SRC = fileURLToPath(new URL('../../../src', import.meta.url));
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.(ts|css|html)$/.test(f))
  .map((f) => ({ name: relative(SRC, join(SRC, f)), text: readFileSync(join(SRC, f), 'utf8') }));

// `@PAGE` / `@PLAYER`: the shared constant interpolated into a stylesheet.
const ALLOWED = [PAGE_FONT, PLAYER_FONT, MONO_FONT, '@PAGE', '@PLAYER', 'inherit'];

// The one exception: the Digest page's reading pane (F-27-AC19, D-070).
const READING = { file: 'entrypoints/reports/style.css', v: 'Roboto, "LXGW WenKai Screen", Arial, sans-serif' };

/** Every font family set in CSS: `font-family:`, the `font:` shorthand, `.fontFamily =`. */
function families(source: string): string[] {
  // The braces of an interpolation would end the CSS value early.
  const text = source.replaceAll('${PAGE_FONT}', '@PAGE').replaceAll('${PLAYER_FONT}', '@PLAYER');
  const out = [...text.matchAll(/(?<![\w-])font-family:\s*([^;}\n]+?)\s*(?:!important)?\s*[;}\n]/g)].map((m) => m[1]!);
  // The shorthand: the family is what follows the size (and line height).
  for (const m of text.matchAll(/(?<![\w-])font:\s*(?:[a-z]+\s+|\d{3}\s+)*[\d.]+(?:px|em|rem)(?:\/[\d.]+(?:px|em|rem)?)?\s+([^;}\n]+?)\s*[;}]/g)) out.push(m[1]!);
  out.push(...[...text.matchAll(/\.fontFamily\s*=\s*(.+?);/g)].map((m) => m[1]!));
  return out;
}

describe('fonts and tooltips', () => {
  it('F-01-AC7 the three stacks are the ones measured on YouTube', () => {
    expect(PAGE_FONT).toBe('Roboto, Arial, sans-serif');
    expect(PLAYER_FONT).toBe('"YouTube Noto", Roboto, Arial, Helvetica, sans-serif');
    expect(MONO_FONT).toBe('"Roboto Mono", monospace');
  });

  it('F-01-AC7 no source sets any other font family', () => {
    const all = files.flatMap((f) => families(f.text).map((v) => ({ file: f.name, v })));
    expect(all.length).toBeGreaterThan(10); // the scan finds them
    expect(all.filter((x) => !ALLOWED.includes(x.v))).toEqual([READING]);
  });

  it('F-01-AC7 the settings page loads YouTube\'s Roboto and Roboto Mono', () => {
    const html = files.find((f) => f.name === 'entrypoints/options/index.html')!.text;
    const href = html.match(/href="(https:\/\/fonts\.googleapis\.com\/css2\?[^"]+)"/)?.[1] ?? '';
    expect(href).toContain('family=Roboto:wght@400;500;700');
    expect(href).toContain('family=Roboto+Mono');
  });

  it('F-01-AC9 nothing sets a native tooltip (only title="" to keep an inherited one away)', () => {
    const found = files.flatMap((f) => f.text.split('\n').flatMap((line, i) => {
      // `document.title` / `doc.title` name a window; they draw no tooltip.
      const native = /(?<!\b(?:document|doc))\.title\s*=(?!=)/.test(line)
        || /setAttribute\(\s*['"]title['"]\s*,(?!\s*(?:''|""))/.test(line)
        || /<[a-z][^<>]*\stitle="(?!")/.test(line);
      return native ? [`${f.name}:${i + 1} ${line.trim()}`] : [];
    }));
    expect(found).toEqual([]);
  });
});
