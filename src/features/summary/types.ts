/**
 * SpendSense v2 - Summary Types & Constants
 */

export type SummaryPeriod = 'this-month' | 'last-month' | 'this-year';

export interface PeriodDateRange {
  startDate: number;
  endDate: number;
  prevStartDate: number;
  prevEndDate: number;
  label: string;
  prevLabel: string;
}

export interface MetricTrend {
  direction: 'up' | 'down' | 'flat' | 'new';
  percentage: number;
  label: string;
}

export const GOAL_ICONS = [
  'Coins',
  'Laptop',
  'Airplane',
  'Car',
  'House',
  'GraduationCap',
  'Gift',
  'DeviceMobile',
  'Bicycle',
  'Diamond',
  'Beach',
  'Lock',
] as const;

export const GOAL_EMOJIS = GOAL_ICONS;
export type GoalEmoji = (typeof GOAL_ICONS)[number];

export const GOAL_COLOR_KEYS = [
  'neutral',
  'emerald',
  'cyan',
  'amber',
  'rose',
  'purple',
] as const;

export type GoalColorKey = (typeof GOAL_COLOR_KEYS)[number];

export interface GoalColorConfig {
  name: string;
  hex: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  ringClass: string;
  badgeBg: string;
}

export const GOAL_COLORS: Record<GoalColorKey, GoalColorConfig> = {
  neutral: {
    name: 'Primary Accent',
    hex: 'var(--accent)',
    bgClass: 'bg-[var(--accent)]',
    textClass: 'text-[var(--accent)]',
    borderClass: 'border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)]',
    ringClass: 'ring-[var(--accent)]',
    badgeBg: 'bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]',
  },
  emerald: {
    name: 'Teal Accent',
    hex: 'var(--accent)',
    bgClass: 'bg-[var(--semantic-success)]',
    textClass: 'text-accent',
    borderClass: 'border-accent/20',
    ringClass: 'ring-accent',
    badgeBg: 'bg-accent/10',
  },
  cyan: {
    name: 'Muted Cyan',
    hex: 'var(--accent)',
    bgClass: 'bg-[var(--cat-transport)]',
    textClass: 'text-[var(--accent)]',
    borderClass: 'border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)]',
    ringClass: 'ring-[var(--accent)]',
    badgeBg: 'bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]',
  },
  amber: {
    name: 'Warm Neutral',
    hex: 'var(--text-secondary)',
    bgClass: 'bg-[var(--semantic-warning)]',
    textClass: 'text-[var(--text-secondary)]',
    borderClass: 'border-[var(--border-subtle)]',
    ringClass: 'ring-[var(--accent)]',
    badgeBg: 'bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)]',
  },
  rose: {
    name: 'Alert Rose',
    hex: 'var(--semantic-expense)',
    bgClass: 'bg-[var(--semantic-expense)]',
    textClass: 'text-[var(--semantic-expense-fg)]',
    borderClass: 'border-[var(--semantic-expense-border)]',
    ringClass: 'ring-[var(--semantic-expense)]',
    badgeBg: 'bg-[var(--semantic-expense-subtle)]',
  },
  purple: {
    name: 'Secondary Tone',
    hex: 'var(--text-primary)',
    bgClass: 'bg-[var(--cat-rent)]',
    textClass: 'text-[var(--text-primary)]',
    borderClass: 'border-[var(--border-subtle)]',
    ringClass: 'ring-[var(--accent)]',
    badgeBg: 'bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)]',
  },
};
