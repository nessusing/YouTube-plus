// Before any test: stop at once if another Chromium holds the signed-in
// profile (another e2e run, or e2e:login left open). Otherwise every test
// fails on its own launch with the same ProcessSingleton error.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { BUILD_DIR, EXTENSION_DIR, PROFILE_DIR } from './env';

/** The pid in PROFILE_DIR/SingletonLock (a symlink to `<host>-<pid>`) if it is alive on this host. */
function lockHolder(): number | undefined {
  let target: string;
  try {
    target = readlinkSync(join(PROFILE_DIR, 'SingletonLock'));
  } catch {
    return undefined; // no lock
  }
  const m = /^(.*)-(\d+)$/.exec(target);
  if (!m || m[1] !== hostname()) return undefined;
  const pid = Number(m[2]);
  try {
    process.kill(pid, 0);
    return pid;
  } catch (e) {
    // EPERM: alive but someone else's; ESRCH: a stale lock Chromium takes over.
    return (e as NodeJS.ErrnoException).code === 'EPERM' ? pid : undefined;
  }
}

/**
 * The profile keeps the extension's service worker script, and Chrome replaces
 * it only when the version changes: with the build's fixed version the tests
 * ran an old background (found 2026-12-22). So load a copy whose version
 * follows from its contents.
 */
function copyBuild(): void {
  if (!existsSync(join(BUILD_DIR, 'manifest.json'))) throw new Error(`no build at ${BUILD_DIR}: run wxt build (npm run test:e2e does)`);
  rmSync(EXTENSION_DIR, { recursive: true, force: true });
  cpSync(BUILD_DIR, EXTENSION_DIR, { recursive: true });
  const hash = createHash('sha256');
  for (const f of readdirSync(BUILD_DIR, { recursive: true, withFileTypes: true })) {
    if (f.isFile()) hash.update(f.name).update(readFileSync(join(f.parentPath, f.name)));
  }
  const h = hash.digest();
  const path = join(EXTENSION_DIR, 'manifest.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as { version: string };
  manifest.version = `0.${h.readUInt16BE(0)}.${h.readUInt16BE(2)}.${h.readUInt16BE(4)}`;
  writeFileSync(path, JSON.stringify(manifest));
}

export default function globalSetup(): void {
  const pid = lockHolder();
  if (pid !== undefined) {
    throw new Error(`e2e profile ${PROFILE_DIR} is in use by pid ${pid} (another e2e run, or e2e:login still open); stop it first`);
  }
  copyBuild();
}
