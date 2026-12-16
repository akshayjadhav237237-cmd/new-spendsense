/**
 * SpendSense v2 - Account Stroke Icons Map
 * Phosphor icons following strict design system rules:
 * - 100% stroke icons (Regular weight inactive, Fill weight active)
 * - Zero solid glyphs or emoji
 * - Dark mode compatible
 */

import React from 'react';
import {
  Money,
  Bank,
  Buildings,
  Wallet,
  CreditCard,
  PiggyBank,
  TrendUp,
  CurrencyCircleDollar,
  CurrencyInr,
  Coins,
  Receipt,
  Lock,
  Stack,
  ArrowsLeftRight,
  type Icon,
  type IconProps,
} from '@/ui/icons';

export const ACCOUNT_ICON_MAP: Record<string, Icon> = {
  Banknote: Money,
  Money,
  Landmark: Bank,
  Bank,
  Building2: Buildings,
  Buildings,
  Wallet,
  CreditCard,
  PiggyBank,
  TrendingUp: TrendUp,
  TrendUp,
  CircleDollarSign: CurrencyInr,
  CurrencyCircleDollar,
  CurrencyInr,
  Coins,
  Receipt,
  Shield: Lock,
  ShieldCheck: Lock,
  Lock,
  Layers: Stack,
  Stack,
  ArrowRightLeft: ArrowsLeftRight,
  ArrowsLeftRight,
};

export const AVAILABLE_ACCOUNT_ICONS: Array<{ name: string; label: string; icon: Icon }> = [
  { name: 'Money', label: 'Cash / Bill', icon: Money },
  { name: 'Bank', label: 'Bank / Branch', icon: Bank },
  { name: 'Buildings', label: 'Financial Institution', icon: Buildings },
  { name: 'Wallet', label: 'Wallet', icon: Wallet },
  { name: 'CreditCard', label: 'Credit / Debit Card', icon: CreditCard },
  { name: 'PiggyBank', label: 'Savings Reserve', icon: PiggyBank },
  { name: 'TrendUp', label: 'Investment', icon: TrendUp },
  { name: 'Coins', label: 'Coins', icon: Coins },
  { name: 'CurrencyInr', label: 'Currency', icon: CurrencyInr },
  { name: 'Lock', label: 'Emergency Reserve', icon: Lock },
];

export interface AccountIconProps extends IconProps {
  name?: string;
  type?: string;
}

/**
 * Renders stroke Phosphor icon with fallback based on account icon name or account type.
 */
export const AccountIcon: React.FC<AccountIconProps> = ({
  name,
  type,
  className = 'w-4 h-4',
  weight = 'regular',
  ...props
}) => {
  // If specific icon name provided and exists in map
  if (name && ACCOUNT_ICON_MAP[name]) {
    const Component = ACCOUNT_ICON_MAP[name];
    return <Component className={className} weight={weight} {...props} />;
  }

  // Fallback by account type
  const lowerType = (type || 'other').toLowerCase();
  switch (lowerType) {
    case 'cash':
      return <Money className={className} weight={weight} {...props} />;
    case 'bank':
      return <Bank className={className} weight={weight} {...props} />;
    case 'wallet':
      return <Wallet className={className} weight={weight} {...props} />;
    case 'credit':
      return <CreditCard className={className} weight={weight} {...props} />;
    case 'savings':
      return <PiggyBank className={className} weight={weight} {...props} />;
    case 'investment':
      return <TrendUp className={className} weight={weight} {...props} />;
    default:
      return <CurrencyInr className={className} weight={weight} {...props} />;
  }
};
