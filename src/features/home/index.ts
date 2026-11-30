// F-26 compact home page, isolated side: follows the settings.

import { createLogger } from '@/core/log';
import { featureOn, getSettings, onSettingsChanged, type Settings } from '@/core/settings';
import { homeLayout } from './layout';

export async function startHome(): Promise<void> {
  const log = createLogger('home');
  const layout = homeLayout();
  const apply = (s: Settings) => {
    try {
      layout.apply(featureOn(s, 'home') ? s.home : undefined);
    } catch (e) {
      log.error('apply failed', e);
    }
  };
  apply(await getSettings());
  onSettingsChanged(apply);
}
