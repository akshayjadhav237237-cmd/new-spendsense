import React, { useMemo, useCallback } from 'react';
import { Gear, Eye, EyeSlash, Flame } from '../../ui/icons';
import { Avatar } from '../../ui/Avatar';
import { useSettings } from '../../core/data/useSettings';
import { useExpenses } from '../../core/data/useExpenses';
import { useLendings } from '../../core/data/useLendings';
import { calculateStreak } from '../../core/streak/streakCalculator';
import { hapticImpact } from '../../core/haptics';
import { cn } from '../../ui/utils';

export interface HomeHeaderProps {
  onOpenThemeSettings?: () => void;
  className?: string;
}

export const HomeHeader: React.FC<HomeHeaderProps> = ({
  onOpenThemeSettings,
  className,
}) => {
  const { getSetting, setSetting } = useSettings();
  const { expenses } = useExpenses();
  const { lendings } = useLendings();

  const userName = getSetting('user_name') || getSetting('name') || 'SpendSense';

  const hideSetting = getSetting('hide_amounts');
  const isAmountsHidden = hideSetting === '1' || hideSetting === 'true';

  const toggleHideAmounts = useCallback(async () => {
    hapticImpact('light');
    await setSetting('hide_amounts', isAmountsHidden ? '0' : '1');
  }, [isAmountsHidden, setSetting]);

  // Pure consecutive-day logging streak (zero XP/level dependencies)
  const currentStreak = useMemo(
    () => calculateStreak(expenses, lendings),
    [expenses, lendings]
  );

  return (
    <header
      className={cn(
        'px-3 sm:px-4 pt-[calc(var(--ss-inset-top,env(safe-area-inset-top,0px))+0.875rem)] pb-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-2 border-b border-[var(--border-hairline)] bg-[var(--bg-base)] sticky top-0 z-20',
        className
      )}
    >
      {/* User Avatar & Title */}
      <div className="flex items-center gap-2.5 min-w-[116px] flex-1">
        <Avatar name={userName} size="md" className="shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="type-headline font-bold text-[var(--text-primary)] truncate leading-tight">
            {userName}
          </h1>
        </div>
      </div>

      {/* Streak Counter (single static flame icon + number, muted when 0) & Controls */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          data-testid="home-streak"
          aria-label={`Streak: ${currentStreak}`}
          className={cn(
            'min-h-[44px] h-[44px] px-2.5 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] inline-flex items-center gap-1 font-tabular type-subhead font-semibold select-none shrink-0',
            currentStreak === 0
              ? 'text-[var(--text-tertiary)]'
              : 'text-[var(--accent)]'
          )}
        >
          <Flame size={20} weight="regular" aria-hidden="true" />
          <span>{currentStreak}</span>
        </div>

        {/* Hide Amounts Toggle */}
        <button
          type="button"
          onClick={toggleHideAmounts}
          aria-label={isAmountsHidden ? 'Show amounts' : 'Hide amounts'}
          title={isAmountsHidden ? 'Show amounts' : 'Hide amounts'}
          className={cn(
            'min-w-[44px] min-h-[44px] h-[44px] w-[44px] shrink-0 p-2 rounded-[12px] border transition-colors flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95 select-none',
            isAmountsHidden
              ? 'bg-[var(--semantic-warning-bg)] border-[var(--semantic-warning-border)] text-[var(--semantic-warning-fg)]'
              : 'bg-[var(--bg-glass)] border-[var(--border-hairline)] hover:border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          )}
        >
          {isAmountsHidden ? (
            <EyeSlash size={20} weight="regular" />
          ) : (
            <Eye size={20} weight="regular" />
          )}
        </button>

        {/* Settings Button */}
        <button
          type="button"
          onClick={onOpenThemeSettings}
          aria-label="Settings"
          title="Settings"
          className="min-w-[44px] min-h-[44px] h-[44px] w-[44px] shrink-0 p-2 rounded-[12px] bg-[var(--bg-glass)] border border-[var(--border-hairline)] hover:border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95 select-none"
        >
          <Gear size={20} weight="regular" />
        </button>
      </div>
    </header>
  );
};

export default HomeHeader;
