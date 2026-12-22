import { createLogger } from '@/core/log';
import { connect } from '@/features/digest/bridge';
import { startDigest } from '@/features/digest/content';

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  runAt: 'document_idle',
  main() {
    const log = createLogger('digest');
    let add: (videoId: string) => void = () => {};
    let markReady!: () => void;
    const ready = new Promise<void>((r) => (markReady = r));
    const rpc = connect((id) => add(id), markReady);
    // The page script ran at document_start and may have said "ready" before we listened.
    void rpc.identity().then(markReady, () => {});
    startDigest(rpc, ready, log, (cb) => (add = cb)).catch((e) => log.error('start failed', e));
  },
});
