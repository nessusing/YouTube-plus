// Where things live for the e2e suite. Nothing here is inside the repo except
// the built extension.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROFILE_DIR = process.env.YTPP_E2E_PROFILE ?? join(homedir(), '.cache', 'ytpp-e2e-profile');
export const BUILD_DIR = fileURLToPath(new URL('../../../.output/chrome-mv3', import.meta.url));
export const COPIES_DIR = fileURLToPath(new URL('../.out/extension', import.meta.url));

function buildHash(): string {
  if (!existsSync(join(BUILD_DIR, 'manifest.json'))) return 'none';
  const hash = createHash('sha256');
  const files = readdirSync(BUILD_DIR, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort();
  for (const f of files) hash.update(f).update(readFileSync(f));
  return hash.digest('hex').slice(0, 12);
}
/**
 * The build as the browser loads it: a copy at a path of its own per build
 * (global-setup.ts makes it). The profile keeps an extension's service worker
 * script by extension ID, which follows from the path, and goes on running it
 * after a rebuild, whatever the version says (measured 2026-12-22, D-057).
 */
export const EXTENSION_DIR = join(COPIES_DIR, buildHash());

/** Every list the suite creates starts with this; nothing else may be edited or deleted. */
export const LIST_PREFIX = 'YouTube+ e2e';

export const LAUNCH_ARGS = [
  `--disable-extensions-except=${EXTENSION_DIR}`,
  `--load-extension=${EXTENSION_DIR}`,
  '--autoplay-policy=no-user-gesture-required',
  // Silent: the browser plays no sound; the player's own mute state and volume are untouched.
  '--mute-audio',
  '--lang=en-US',
  '--window-size=1400,1000',
];

/**
 * Public videos that have been up for years. Any will do as long as it is
 * not age-restricted or a live stream; replace one here if it disappears.
 */
export const VIDEOS = {
  zoo: 'jNQXAC9IVRw', // 0:19
  a: 'dQw4w9WgXcQ',
  b: '9bZkp7q19f0',
  c: 'kJQP7kiw5Fk',
  d: 'JGwWNGJdvx8',
  e: 'OPf0YbXqDm0',
};

/** Someone else's public playlist, short and years old; replace it if it disappears. */
export const PUBLIC_LIST = 'PLlaN88a7y2_oBUxLd3j23dkAFNtM-P24e';

/**
 * The browser window while the suite runs (YTPP_E2E_WINDOW):
 * normal: an ordinary window; minimized: minimised as soon as it opens;
 * headless (default): no window at all.
 */
export const WINDOW = (process.env.YTPP_E2E_WINDOW ?? 'headless') as 'normal' | 'minimized' | 'headless';
