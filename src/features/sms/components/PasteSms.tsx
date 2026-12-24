import React, { useRef, useState } from 'react';
import { runInTransaction } from '../../../db';
import { Button } from '../../../ui/button';
import { toast } from '../../../ui/useToast';
import { MAX_PASTE_LENGTH, parsePastedSms } from '../pasteSms';
import { smsInboxRepo } from '../smsInboxRepo';

export function PasteSms({ refresh }: { refresh: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const busy = useRef(false);
  const close = () => {
    setText('');
    setOpen(false);
  };

  const review = async () => {
    if (busy.current) return;
    const item = parsePastedSms(text);
    if (!item) {
      toast.error('Could not read a transaction. Check the message or add it manually.');
      return;
    }
    busy.current = true;
    try {
      // Never run a native inbox scan or auto-add a pasted transaction.
      const added = await runInTransaction(async (db) => {
        if (await smsInboxRepo.findDuplicate({ ...item, hasRawBody: false }, db)) return false;
        return smsInboxRepo.insert(item, 'pending', db);
      });
      close();
      await refresh();
      toast.show(added ? 'Review the transaction below.' : 'Already in your SMS history.', { variant: 'info' });
    } catch {
      toast.error('Could not refresh the inbox. Check it before trying again.');
    } finally {
      busy.current = false;
    }
  };

  if (!open) return (
    <Button variant="ghost" className="w-full min-h-[44px]" onClick={() => setOpen(true)}>
      Paste bank SMS
    </Button>
  );

  return (
    <div className="space-y-2">
      <label className="block type-subhead text-[var(--text-primary)]">
        Paste one payment alert. Leave out passwords and one-time codes.
        <textarea
          className="w-full mt-2 p-3 rounded-[16px] type-body bg-[var(--bg-elevated)]"
          rows={4} autoComplete="off" spellCheck={false} value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {text.length > MAX_PASTE_LENGTH && <p role="alert" className="type-caption">Use one short alert.</p>}
      <div className="flex gap-2">
        <Button variant="ghost" className="min-h-[44px]" onClick={close}>Cancel</Button>
        <Button variant="primary" className="min-h-[44px] flex-1" onClick={review}
          disabled={!text.trim() || text.length > MAX_PASTE_LENGTH}>Review</Button>
      </div>
    </div>
  );
}
