import React from 'react';

export type TabId = 'home' | 'expenses' | 'lend' | 'summary' | 'chat';

export interface TabItem {
  id: TabId;
  label: string;
  icon: React.ComponentType<{
    size?: number | string;
    weight?: 'regular' | 'fill' | 'bold' | 'light' | 'thin' | 'duotone';
    className?: string;
  }>;
  badge?: string | number;
}

export type SlideDirection = -1 | 0 | 1;

export const TAB_ORDER: Record<TabId, number> = {
  home: 0,
  expenses: 1,
  lend: 2,
  summary: 3,
  chat: 4,
};
