import { useReviewMilestone } from '../pro/Pro';
import React, { useMemo, useCallback } from 'react';
import { Gear, Eye, EyeSlash, Flame } from '../../ui/icons';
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

const ICON_BTN =
  'glass-flat h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 rounded-full flex items-center justify-center text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95 select-none';

export const HomeHeader: React.FC<HomeHeaderProps> = ({ onOpenThemeSettings, className }) => {
  const { getSetting, setSetting } = useSettings();
  const { expenses } = useExpenses();
  const { lendings } = useLendings();

  const userName = (getSetting('user_name') || getSetting('name') || '').trim();
  const firstName = userName.split(/\s+/)[0] || '';
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });

  const hideSetting = getSetting('hide_amounts');
  const isAmountsHidden = hideSetting === '1' || hideSetting === 'true';

  const toggleHideAmounts = useCallback(async () => {
    hapticImpact('light');
    await setSetting('hide_amounts', isAmountsHidden ? '0' : '1');
  }, [isAmountsHidden, setSetting]);

  const currentStreak = useMemo(() => calculateStreak(expenses, lendings), [expenses, lendings]);

  useReviewMilestone(currentStreak);
  return (
    <header
      className={cn(
        'px-4 pt-[calc(var(--ss-inset-top,env(safe-area-inset-top,0px))+0.75rem)] pb-2 flex items-center justify-between gap-3 relative z-20',
        className
      )}
    >
      {/* Plain text: today's date, and a short hello (no avatar). */}
      <div className="min-w-0 flex-1">
        <p className="truncate type-caption text-[var(--text-tertiary)]">{today}</p>
        <h1 className="truncate type-headline font-semibold leading-tight text-[var(--text-primary)]">
          {firstName ? `Hi, ${firstName}` : 'SpendSense'}
        </h1>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div
          data-testid="home-streak"
          aria-label={`Streak: ${currentStreak}`}
          className={cn(
            'glass-flat h-11 min-h-[44px] shrink-0 rounded-full px-3 inline-flex items-center gap-1 font-tabular type-subhead font-semibold select-none',
            currentStreak === 0 ? 'text-[var(--text-tertiary)]' : 'text-[var(--semantic-warning)]'
          )}
        >
          <Flame size={20} weight={currentStreak === 0 ? 'regular' : 'fill'} aria-hidden="true" />
          <span>{currentStreak}</span>
        </div>

        <button
          type="button"
          onClick={toggleHideAmounts}
          aria-label={isAmountsHidden ? 'Show amounts' : 'Hide amounts'}
          title={isAmountsHidden ? 'Show amounts' : 'Hide amounts'}
          className={cn(ICON_BTN, isAmountsHidden && 'text-[var(--semantic-warning)]')}
        >
          {isAmountsHidden ? <EyeSlash size={20} weight="regular" /> : <Eye size={20} weight="regular" />}
        </button>

        <button type="button" onClick={onOpenThemeSettings} aria-label="Settings" title="Settings" className={ICON_BTN}>
          <Gear size={20} weight="regular" />
        </button>
      </div>
    </header>
  );
};

export default HomeHeader;
