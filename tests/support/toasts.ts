// Notices the controller showed. Test files mock the notify module with
// `vi.mock('@/core/notify', () => import('../../../support/toasts'))`.

import type { NotifyOptions } from '@/core/notify';

export interface ToastCall { text: string; action?: string; error?: boolean }

export const toasts: ToastCall[] = [];
/** What each notice's action does, for those that have one. */
export const actions: (() => void)[] = [];

export function notify(text: string, opts: NotifyOptions = {}): void {
  if (opts.action) actions.push(opts.action.run);
  toasts.push({ text, action: opts.action?.label, ...(opts.error ? { error: true } : {}) });
}
