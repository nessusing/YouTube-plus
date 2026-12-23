// Queue feature (design part 3), isolated world side.

import { initLang, t } from '@/core/i18n';
import { createLogger } from '@/core/log';
import { servePageChecks } from '@/core/page-checks';
import { featureOn, getSettings, onSettingsChanged, type Settings } from '@/core/settings';
import { QUEUE_PAGE_CHECKS } from './consts';
import { QueueController } from './controller';
import { isQueueRequest, type QueueRequest } from './messages';
import { playButton } from './play-button';
import { playlistTools } from './playlist-tools';
import { connect } from './rpc';

export async function startQueue(): Promise<void> {
  await initLang();
  const log = createLogger('queue');
  const bridge = connect();
  const { rpc } = bridge;
  let settings: Settings = await getSettings();
  const tools = playlistTools(rpc, log, (listId, before, removed, playing) => ctl.noteRemoved(listId, before, removed, playing));
  const ctl = new QueueController(
    rpc,
    log,
    () => featureOn(settings, 'queue'),
    tools,
    playButton(() => void ctl.play()),
  );

  bridge.onAdd((ids) => void ctl.onAdd(ids));
  bridge.onNativeAdd(() => ctl.onNativeAdd());
  bridge.onWarn((msg) => log.warn(msg));
  bridge.onTakeoverFailed((menu, command) => ctl.onTakeoverFailed(menu, command));
  bridge.onChecked((missing, absent) => ctl.onChecked(missing, absent));
  bridge.onPlayer((e) => ctl.onPlayer(e));
  bridge.onEdited((e) => ctl.onEdited(e));
  bridge.onPanel((id, snap) => ctl.onPanel(id, snap));
  bridge.onTool((op, listId) => void tools.run(op, listId));
  bridge.onDropped((d) => void ctl.onDropped(d));

  servePageChecks('queue', {
    [QUEUE_PAGE_CHECKS[0]]: async () => {
      await bridge.ready;
      const h = await rpc.health();
      if (!h.app || !h.ytcfg) return { status: 'fail', detail: t('check.notFound', { x: !h.app ? 'ytd-app' : 'ytcfg' }) };
      const id = await rpc.identity();
      if (!id.loggedIn) return { status: 'fail', detail: t('check.queue.notLoggedIn') };
      const lists = await rpc.editablePlaylists();
      if (!lists.length) return { status: 'fail', detail: t('check.queue.noLists') };
      const who = id.name ? t('check.queue.as', { name: id.name }) : '';
      return { status: 'pass', detail: id.brand ? `${who} ${t('check.queue.brand')}`.trim() : who || undefined };
    },
    [QUEUE_PAGE_CHECKS[1]]: async () => {
      await bridge.ready;
      await ctl.refresh();
      const p = ctl.profile;
      if (!ctl.me?.loggedIn) return { status: 'skip', detail: t('check.queue.notLoggedIn') };
      if (p.mode !== 'playlist') return { status: 'skip', detail: t('check.queue.nativeMode') };
      if (!p.listId) return { status: 'fail', detail: t('check.queue.noList') };
      const data = await rpc.readPlaylist(p.listId);
      if (!data.exists) return { status: 'fail', detail: t('check.queue.gone', { id: p.listId }) };
      if (ctl.decision === 'notEditable') return { status: 'fail', detail: t('check.queue.notEditable', { id: p.listId }) };
      return { status: 'pass', detail: t('check.queue.listOk', { name: ctl.listName(), n: data.items.length }) };
    },
    [QUEUE_PAGE_CHECKS[2]]: async () => {
      await bridge.ready;
      const h = await rpc.health();
      return h.takeover ? { status: 'pass' } : { status: 'fail', detail: t('check.queue.noTakeover') };
    },
  });

  // The settings page works through this tab (F-05).
  const handle = async (m: QueueRequest): Promise<unknown> => {
    await bridge.ready;
    switch (m.op) {
      case 'whoami':
        return rpc.identity();
      case 'lists':
        return rpc.editablePlaylists();
      case 'create':
        return rpc.createPrivatePlaylist(m.title);
    }
  };
  browser.runtime.onMessage.addListener((msg: unknown, _s, sendResponse) => {
    if (!isQueueRequest(msg)) return;
    handle(msg)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    return true;
  });

  onSettingsChanged((s) => {
    const was = featureOn(settings, 'queue');
    settings = s;
    if (featureOn(s, 'queue') !== was) void ctl.refresh().catch((e) => log.error('refresh failed', e));
  });
  await bridge.ready;
  await ctl.refresh();
}
