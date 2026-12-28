/**
 * Paste a bank message: the same check as SMS import, for one message, without SMS
 * access. The text is cleared after the check and never stored.
 */

import React, { useId, useState } from 'react';
import { Button } from '../../../ui/button';
import { toast } from '../../../ui/useToast';
import { logError } from '@/core/logging';
import type { PasteResult } from '../smsQueueSync';

interface PasteMessageBoxProps {
  onCheck: (text: string) => Promise<PasteResult>;
}

export const PasteMessageBox: React.FC<PasteMessageBoxProps> = ({ onCheck }) => {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [isChecking, setIsChecking] = useState(false);

  const handleCheck = async () => {
    setIsChecking(true);
    setError('');
    try {
      const result = await onCheck(text);
      if (result.status === 'not_found') {
        setError('No payment found in that message.');
        return;
      }
      setText('');
      if (result.status === 'added') {
        toast.show('Found a payment. Check it in the list.', { variant: 'success' });
      } else {
        toast.show(result.reviewed ? 'You already added this one.' : 'This one is already in your list.', {
          variant: 'info',
        });
      }
    } catch (err) {
      void logError('PLUGIN_SMS', err, { where: 'PasteMessageBox.handleCheck' });
      setError("Couldn't check that message. Try again.");
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <div className="p-4 rounded-[24px] glass-flat space-y-2.5">
      <label htmlFor={id} className="type-subhead font-semibold text-[var(--text-primary)] block">
        Paste a bank message
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={2000}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setError('');
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-help`}
        className="w-full p-3 rounded-[16px] glass-flat text-[var(--text-primary)] type-subhead leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          id={`${id}-help`}
          role={error ? 'alert' : undefined}
          className={`type-caption flex-1 min-w-[140px] ${error ? 'text-[var(--semantic-expense)]' : 'text-[var(--text-secondary)]'}`}
        >
          {error || "Works without SMS access. The text isn't saved."}
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={handleCheck}
          disabled={!text.trim()}
          isLoading={isChecking}
          className="min-h-[44px] px-4 rounded-[16px] type-footnote"
        >
          Check
        </Button>
      </div>
    </div>
  );
};
