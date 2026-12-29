import { toast } from '../../ui/useToast';
import { SmsActionError } from './smsActivityService';

/** Runs a change to an SMS entry and says how it went. Rethrows, so the caller can stay open. */
export async function withSmsNotice(run: () => Promise<void>, done?: string): Promise<void> {
  try {
    await run();
  } catch (err) {
    toast.show(err instanceof SmsActionError ? err.message : 'That didn\u2019t save. Try again.', { variant: 'error' });
    throw err;
  }
  if (done) toast.show(done, { variant: 'success' });
}
