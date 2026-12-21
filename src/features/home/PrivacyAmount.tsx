import React from 'react';
import { Money, type MoneyProps } from '@/ui/Money';

export type PrivacyAmountProps = MoneyProps;

/**
 * Wraps displayed monetary values with global hide-amounts privacy support.
 * Delegates to the shared <Money /> component so every screen updates instantly.
 */
export const PrivacyAmount: React.FC<PrivacyAmountProps> = (props) => <Money {...props} />;
