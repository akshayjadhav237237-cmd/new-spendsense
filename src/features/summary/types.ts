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
  'indigo',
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
  indigo: {
    name: 'Primary Accent',
    hex: 'hsl(var(--primary))',
    bgClass: 'bg-primary',
    textClass: 'text-primary',
    borderClass: 'border-primary/20',
    ringClass: 'ring-primary',
    badgeBg: 'bg-primary/10',
  },
  emerald: {
    name: 'Teal Accent',
    hex: 'hsl(var(--accent))',
    bgClass: 'bg-[var(--semantic-success)]',
    textClass: 'text-accent',
    borderClass: 'border-accent/20',
    ringClass: 'ring-accent',
    badgeBg: 'bg-accent/10',
  },
  cyan: {
    name: 'Muted Cyan',
    hex: 'hsl(var(--primary))',
    bgClass: 'bg-[var(--cat-transport)]',
    textClass: 'text-primary',
    borderClass: 'border-primary/20',
    ringClass: 'ring-primary',
    badgeBg: 'bg-primary/10',
  },
  amber: {
    name: 'Warm Neutral',
    hex: 'hsl(var(--muted-foreground))',
    bgClass: 'bg-[var(--semantic-warning)]',
    textClass: 'text-muted-foreground',
    borderClass: 'border-border',
    ringClass: 'ring-ring',
    badgeBg: 'bg-muted/40',
  },
  rose: {
    name: 'Alert Rose',
    hex: 'hsl(var(--destructive))',
    bgClass: 'bg-[var(--semantic-expense)]',
    textClass: 'text-destructive',
    borderClass: 'border-destructive/20',
    ringClass: 'ring-destructive',
    badgeBg: 'bg-destructive/10',
  },
  purple: {
    name: 'Secondary Tone',
    hex: 'hsl(var(--secondary-foreground))',
    bgClass: 'bg-[var(--cat-rent)]',
    textClass: 'text-secondary-foreground',
    borderClass: 'border-border',
    ringClass: 'ring-ring',
    badgeBg: 'bg-secondary/40',
  },
};
