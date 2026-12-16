/**
 * SpendSense v2.3.0 - CategoryIcon
 *
 * Renders consistent Material Symbols Outlined icons for categories.
 */

import React from 'react';
import {
  type Icon,
  type IconWeight,
  getCategoryIconComponent,
  ForkKnife,
  Bus,
  BookOpen,
  ShoppingBag,
  GameController,
  Lightning,
  House,
  Barbell,
  Coffee,
  DeviceMobile,
  DotsThree,
  Tag,
} from './icons';
import { PillIcon as Pill } from './icons';

export interface CategoryIconProps extends React.SVGProps<SVGSVGElement> {
  category?: string;
  size?: number;
  weight?: IconWeight;
  className?: string;
  showDot?: boolean;
}

const CATEGORY_MAP: Record<string, Icon> = {
  // By name (lowercase)
  food: ForkKnife,
  transport: Bus,
  study: BookOpen,
  health: Pill,
  shopping: ShoppingBag,
  entertainment: GameController,
  utilities: Lightning,
  rent: House,
  gym: Barbell,
  coffee: Coffee,
  recharge: DeviceMobile,
  other: DotsThree,

  // By ID
  cat_food: ForkKnife,
  cat_transport: Bus,
  cat_study: BookOpen,
  cat_health: Pill,
  cat_shopping: ShoppingBag,
  cat_entertainment: GameController,
  cat_utilities: Lightning,
  cat_rent: House,
  cat_gym: Barbell,
  cat_coffee: Coffee,
  cat_recharge: DeviceMobile,
  cat_other: DotsThree,
};

const CATEGORY_DOT_CSS_VAR: Record<string, string> = {
  food: 'var(--cat-food)',
  transport: 'var(--cat-transport)',
  study: 'var(--cat-study)',
  health: 'var(--cat-health)',
  shopping: 'var(--cat-shopping)',
  entertainment: 'var(--cat-entertainment)',
  utilities: 'var(--cat-utilities)',
  rent: 'var(--cat-rent)',
  gym: 'var(--cat-gym)',
  coffee: 'var(--cat-coffee)',
  recharge: 'var(--cat-recharge)',
  other: 'var(--cat-other)',

  cat_food: 'var(--cat-food)',
  cat_transport: 'var(--cat-transport)',
  cat_study: 'var(--cat-study)',
  cat_health: 'var(--cat-health)',
  cat_shopping: 'var(--cat-shopping)',
  cat_entertainment: 'var(--cat-entertainment)',
  cat_utilities: 'var(--cat-utilities)',
  cat_rent: 'var(--cat-rent)',
  cat_gym: 'var(--cat-gym)',
  cat_coffee: 'var(--cat-coffee)',
  cat_recharge: 'var(--cat-recharge)',
  cat_other: 'var(--cat-other)',
};

export const getCategoryIcon = (categoryKey?: string): Icon => {
  if (!categoryKey) return Tag;
  const normalized = categoryKey.toLowerCase().trim();
  return CATEGORY_MAP[normalized] || CATEGORY_MAP[categoryKey] || getCategoryIconComponent(categoryKey) || Tag;
};

export const getCategoryDotColor = (categoryKey?: string): string => {
  if (!categoryKey) return 'var(--cat-other)';
  const normalized = categoryKey.toLowerCase().trim();
  return CATEGORY_DOT_CSS_VAR[normalized] || CATEGORY_DOT_CSS_VAR[categoryKey] || 'var(--cat-other)';
};

export const CategoryIcon: React.FC<CategoryIconProps> = ({
  category,
  size = 20,
  weight = 'regular',
  className = '',
  showDot = false,
  ...props
}) => {
  const IconComponent = getCategoryIcon(category);

  if (showDot) {
    const dotColor = getCategoryDotColor(category);
    return (
      <span className="inline-flex items-center gap-1.5" aria-hidden="true">
        <span
          className="w-1.5 h-1.5 rounded-full flex-shrink-0"
          style={{ backgroundColor: dotColor }}
        />
        <IconComponent
          size={size}
          weight={weight}
          className={`flex-shrink-0 ${className}`}
          {...(props as any)}
        />
      </span>
    );
  }

  return (
    <IconComponent
      size={size}
      weight={weight}
      className={`flex-shrink-0 ${className}`}
      {...(props as any)}
    />
  );
};

export default CategoryIcon;
