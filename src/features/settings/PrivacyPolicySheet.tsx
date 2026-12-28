import React from 'react';
import { BottomSheet } from '../../ui/BottomSheet';
import { PRIVACY_POLICY } from './privacyPolicy';

export interface PrivacyPolicySheetProps {
  isOpen: boolean;
  onClose: () => void;
}

/** The whole policy, bundled with the app so it opens offline. */
export const PrivacyPolicySheet: React.FC<PrivacyPolicySheetProps> = ({ isOpen, onClose }) => (
  <BottomSheet isOpen={isOpen} onClose={onClose} title={PRIVACY_POLICY.title} maxHeight="92vh">
    <article className="space-y-5 pb-6 select-text">
      <div className="space-y-2">
        <p className="type-caption text-[var(--text-tertiary)]">Last updated {PRIVACY_POLICY.updated}</p>
        <p className="type-subhead text-[var(--text-primary)]">{PRIVACY_POLICY.summary}</p>
      </div>
      {PRIVACY_POLICY.sections.map((section) => (
        <section key={section.heading} className="space-y-1.5">
          <h3 className="type-subhead font-semibold text-[var(--text-primary)]">{section.heading}</h3>
          {section.paragraphs.map((text) => (
            <p key={text} className="break-words type-footnote leading-relaxed text-[var(--text-secondary)]">
              {text}
            </p>
          ))}
        </section>
      ))}
    </article>
  </BottomSheet>
);
