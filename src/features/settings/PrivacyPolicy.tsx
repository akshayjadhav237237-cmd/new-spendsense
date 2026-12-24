import { useState } from 'react';
import policy from '../../../PRIVACY.md?raw';
import { BottomSheet, GroupedRow } from '../../ui';
import { FileText } from '@/ui/icons';

export default function PrivacyPolicy() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <GroupedRow title="Privacy policy" icon={<FileText size={20} />} onClick={() => setOpen(true)} />
      <BottomSheet title="SpendSense privacy policy" isOpen={open} onClose={() => setOpen(false)}>
        <article className="space-y-3 pb-6 type-body text-[var(--text-primary)] [overflow-wrap:anywhere]">
          {policy.trim().split(/\r?\n\r?\n/).slice(1).map((text, index) => text.startsWith('## ')
            ? <h3 key={index} className="type-headline pt-2">{text.slice(3)}</h3>
            : <p key={index}>{text}</p>)}
        </article>
      </BottomSheet>
    </>
  );
}
