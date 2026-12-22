// How other features' content scripts add a video (the TL;DR tooltip,
// F-27-AC2). The bundles are separate but share one isolated world, as in
// core/notify.ts. Absent while the feature is off.

const HOOK = Symbol.for('ytpp.digest.add');
type Add = (videoId: string) => void;

export const digestAdd = (): Add | undefined => (globalThis as { [HOOK]?: Add })[HOOK];
export function provideDigestAdd(add: Add | undefined): void {
  (globalThis as { [HOOK]?: Add })[HOOK] = add;
}
