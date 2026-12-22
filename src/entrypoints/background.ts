import { coreChecks } from '@/core/core-checks';
import { initLang } from '@/core/i18n';
import { pageCheck, recentYouTubeTab } from '@/core/page-checks';
import { DANMAKU_PAGE_CHECKS } from '@/features/danmaku/consts';
import { PLAYER_PAGE_CHECKS } from '@/features/player/consts';
import { QUEUE_PAGE_CHECKS } from '@/features/queue/consts';
import { removeLegacyKeys } from '@/features/queue/profiles';
import { createLogger, setLogSink } from '@/core/log';
import { LogStore } from '@/core/log-store';
import { isMessage, type SelfCheckResponse } from '@/core/messages';
import { runChecks, type SelfCheck } from '@/core/selfcheck';
import { featureOn, getSettings, onSettingsChanged, withDefaults, type Settings } from '@/core/settings';
import { tldrChecks } from '@/features/tldr/checks';
import { digestChecks } from '@/features/digest/checks';
import { audioStore } from '@/features/digest/audio-store';
import { NotebookClient } from '@/features/digest/client';
import { ASK_PORT, type AskReply, type AskRequest, type DigestMessage, type DigestTabOp } from '@/features/digest/messages';
import { ALARM, DigestService } from '@/features/digest/service';
import { NotebookError, type ListRef, type QueueSnapshot } from '@/features/digest/types';
import { installHeaderRule } from '@/features/tldr/client';
import { TldrService } from '@/features/tldr/service';

export default defineBackground(() => {
  const store = new LogStore(async () => (await getSettings()).storage.logMB * 1024 * 1024);
  setLogSink((entries) => store.add(entries));
  void initLang();

  // Settings cached for synchronous use by the TL;DR service.
  let settings: Settings = withDefaults(undefined);
  void getSettings().then((s) => (settings = s));
  // Toolbar icon: color while the master switch is on, gray while off (F-01).
  // Set on every wake, since Chrome forgets setIcon across restarts.
  const showEnabled = (on: boolean) => {
    const sizes = [16, 32, 48, 128];
    const path = Object.fromEntries(sizes.map((n) => [n, `/icon/${on ? '' : 'gray-'}${n}.png`]));
    browser.action.setIcon({ path }).catch((e) => createLogger('core').warn('setIcon failed', e));
  };
  void getSettings().then((s) => showEnabled(s.enabled));
  browser.action.onClicked.addListener(() => void browser.runtime.openOptionsPage());
  const tldr = new TldrService(() => settings, createLogger('tldr'));
  onSettingsChanged((s) => {
    const limitChanged = s.storage.tldrCacheMB !== settings.storage.tldrCacheMB;
    const accountChanged = s.tldr.account !== settings.tldr.account;
    showEnabled(s.enabled);
    settings = s;
    void store.trim();
    if (limitChanged) void tldr.cache.trim();
    if (accountChanged) tldr.accountChanged();
  });
  // Coming back from signing in: check again without waiting for a click (F-03-AC12).
  browser.tabs.onUpdated.addListener((_id, info, tab) => {
    if (info.status !== 'complete' || !featureOn(settings, 'tldr')) return;
    if (/^https:\/\/(gemini|accounts)\.google\.com\//.test(tab.url ?? '')) tldr.onGeminiPage();
  });
  installHeaderRule().catch((e) => createLogger('tldr').error('header rule failed', e));
  browser.runtime.onConnect.addListener((port) => {
    if (featureOn(settings, 'tldr')) tldr.attach(port);
  });
  const digestLog = createLogger('digest');
  const notebook = new NotebookClient(() => settings.tldr.account);
  const digest = new DigestService({ client: notebook, audio: audioStore, log: digestLog, dequeue: dequeueInTab });
  browser.alarms.onAlarm.addListener((a) => {
    if (a.name === ALARM) void digest.resume().catch((e) => digestLog.error('resume failed', e));
  });
  // Stopped half way (F-27-AC9): waking up for anything carries on.
  void digest.resume().catch((e) => digestLog.error('resume failed', e));
  browser.runtime.onConnect.addListener((port) => {
    if (port.name === ASK_PORT) port.onMessage.addListener((m: AskRequest) => void answer(digest, port, m));
  });
  const log = createLogger('core');

  // Features append their checks here as they land.
  const checks: SelfCheck[] = [
    ...coreChecks,
    ...tldrChecks(tldr),
    ...digestChecks(notebook),
    ...QUEUE_PAGE_CHECKS.map((n) => pageCheck('queue', n)),
    ...PLAYER_PAGE_CHECKS.map((n) => pageCheck('player', n)),
    ...DANMAKU_PAGE_CHECKS.map((n) => pageCheck('danmaku', n)),
  ];
  const dmLog = createLogger('danmaku');

  browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!isMessage(msg)) return;
    switch (msg.type) {
      case 'YouTube+/tldr-status':
        tldr.status().then(sendResponse);
        return true;
      case 'YouTube+/tldr-resume':
        tldr.resume().then(() => sendResponse({}));
        return true;
      case 'YouTube+/tldr-signin':
        tldr.openSignin().then(() => sendResponse({}));
        return true;
      case 'YouTube+/tldr-recheck':
        tldr.probe().then((gemini) => sendResponse({ gemini }));
        return true;
      case 'YouTube+/dm-ask':
        tldr.ask(msg.prompt).then((r) => {
          // The whole raw answer, always (F-12-AC15, after F-03 bug P17).
          if (r.ok) dmLog.info(`Gemini answer for ${msg.videoId} (${(r.ms / 1000).toFixed(1)} s):\n${r.text}`);
          else dmLog.warn(`Gemini request for ${msg.videoId} failed: ${r.code}${r.detail ? ` (${r.detail})` : ''}`);
          sendResponse(r);
        });
        return true;
      case 'YouTube+/digest':
        handleDigest(digest, msg).then(sendResponse, (e) => {
          digestLog.error(`${msg.op} failed`, e);
          sendResponse(undefined);
        });
        return true;
      case 'YouTube+/open-options':
        void browser.tabs.create({ url: browser.runtime.getURL(`/options.html#${msg.hash ?? ''}`) });
        return;
      case 'YouTube+/window-fullscreen':
        void windowFullscreen(sender.tab, msg.on).catch((e) => createLogger('player').warn('window full screen failed', e));
        return;
      case 'YouTube+/log':
        store.add(msg.entries);
        return;
      case 'YouTube+/log-clear':
        store.clear().then(() => sendResponse({}));
        return true;
      case 'YouTube+/selfcheck':
        getSettings()
          .then((s) => runChecks(checks, (f) => f === 'core' || featureOn(s, f), log))
          .then((results) => sendResponse({ results } satisfies SelfCheckResponse));
        return true;
    }
  });

  browser.runtime.onInstalled.addListener(({ reason }) => {
    log.info(`installed (${reason}), version ${browser.runtime.getManifest().version}`);
    // The old queue sync's leftovers (F-05 step 1); harmless when absent.
    if (reason === 'update') removeLegacyKeys().catch((e) => createLogger('queue').warn('removing old queue keys failed', e));
    if (reason === 'install') {
      // The options page runs the full self-check when opened with #install.
      void browser.tabs.create({ url: browser.runtime.getURL('/options.html#install') });
    }
  });
});

/**
 * F-11: full screen from the PiP window (features/player/pip-full.ts). The
 * window's state before is kept in storage.session (the worker may sleep
 * meanwhile) and put back on the way out.
 */
async function windowFullscreen(tab: Browser.tabs.Tab | undefined, on: boolean): Promise<void> {
  if (tab?.id === undefined || tab.windowId === undefined) return;
  const key = `player/windowState/${tab.windowId}`;
  if (on) {
    const w = await browser.windows.get(tab.windowId);
    if (w.state !== 'fullscreen') await browser.storage.session.set({ [key]: w.state ?? 'normal' });
    await browser.tabs.update(tab.id, { active: true });
    await browser.windows.update(tab.windowId, { focused: true, state: 'fullscreen' });
    return;
  }
  const was = (await browser.storage.session.get(key))[key] as Browser.windows.WindowState | undefined;
  await browser.storage.session.remove(key);
  if (was) await browser.windows.update(tab.windowId, { state: was });
}


const toTab = (tab: Browser.tabs.Tab, m: DigestTabOp) =>
  browser.tabs.sendMessage(tab.id!, { type: 'YouTube+/digest-tab', ...m }, { frameId: 0 }).catch(() => undefined) as Promise<unknown>;

/** Any YouTube tab signed in as the list's channel will do (F-27-AC7). */
async function dequeueInTab(from: ListRef, videoIds: string[]): Promise<boolean> {
  for (const tab of await browser.tabs.query({ url: 'https://www.youtube.com/*' })) {
    if (await toTab(tab, { op: 'remove', from, videoIds })) return true;
  }
  return false;
}

async function openDigestPage(): Promise<void> {
  const url = browser.runtime.getURL('/reports.html');
  const [open] = await browser.tabs.query({ url: `${url}*` });
  if (open?.id === undefined) return void (await browser.tabs.create({ url }));
  await browser.tabs.update(open.id, { active: true });
  await browser.windows.update(open.windowId, { focused: true });
}

/** F-27-AC13: the answer goes out as it grows; it is saved even if the page is closed meanwhile. */
async function answer(digest: DigestService, port: Browser.runtime.Port, { id, q }: AskRequest): Promise<void> {
  const send = (m: AskReply) => {
    try {
      port.postMessage(m);
    } catch {
      // the page is gone
    }
  };
  await digest.ask(id, q, (text) => send({ text })).then(
    () => send({ done: true }),
    (e) => send({ error: e instanceof NotebookError ? e.code : 'transient' }),
  );
}

async function handleDigest(digest: DigestService, m: DigestMessage): Promise<unknown> {
  switch (m.op) {
    case 'open': return openDigestPage();
    case 'status': return digest.status();
    case 'start': return digest.start(m.videos, m.from, m.options);
    case 'refresh': {
      const tab = await recentYouTubeTab();
      if (!tab) return { tab: false, ok: false };
      const s = (await toTab(tab, { op: 'read' })) as QueueSnapshot | undefined;
      if (s) await digest.setQueue(s);
      return { tab: true, ok: !!s };
    }
    case 'dequeue': return digest.dequeue(m.from, m.videoIds);
    case 'snapshot': return digest.setQueue(m.snapshot, m.added);
    case 'hello': return { remove: await digest.waiting(m.identity) };
    case 'removed': return digest.removed(m.from, m.videoIds);
    case 'redo': return digest.redo(m.id, m.mode);
    case 'audio': return digest.makeAudio(m.id, m.voice);
    case 'keep': return digest.keep(m.id, m.turn, m.kept);
    case 'unread': return digest.setUnread(m.id, m.unread);
    case 'delete': return digest.remove(m.id);
    case 'undo': return digest.restore(m.id);
  }
}
