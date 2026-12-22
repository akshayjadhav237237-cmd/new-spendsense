import { spentAmount } from '@/core/format/spent';
import React, { useMemo, useRef, useState, useCallback, useLayoutEffect } from 'react';
import { HandCoins, ChevronRight, Receipt, Plus } from '../../ui/icons';
import { useExpenses } from '../../core/data/useExpenses';
import { useLendings } from '../../core/data/useLendings';
import { formatIndianDate } from '../../core/format/date';
import { PrivacyAmount } from './PrivacyAmount';
import { cn } from '../../ui/utils';
import { useMoneyText } from '../../core/privacy';
import { Button } from '../../ui';
import { CategoryIcon } from '../../ui/CategoryIcon';

export interface FeedItemData {
  id: string;
  source: 'expense' | 'lending';
  title: string;
  categoryOrType: string;
  amount: number;
  date: number;
  isExpense: boolean;
}

export interface FeedItemRowProps {
  item: FeedItemData;
  onSelect?: (source: 'expense' | 'lending') => void;
}

/**
 * One row in the recent list. Top-level memoized component so no hooks run inside map().
 */
export const FeedItemRow: React.FC<FeedItemRowProps> = React.memo(({ item, onSelect }) => {
  const isLending = item.source === 'lending';
  const money = useMoneyText();
  const handleClick = onSelect ? () => onSelect(item.source) : undefined;

  return (
    <div
      onClick={handleClick}
      role={handleClick ? 'button' : undefined}
      tabIndex={handleClick ? 0 : undefined}
      aria-label={`${item.title}, ${money(item.amount, { showDecimals: false })}, ${item.categoryOrType}, ${formatIndianDate(item.date, 'relative')}. Tap to view details.`}
      onKeyDown={
        handleClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleClick();
              }
            }
          : undefined
      }
      className={cn(
        'flex min-h-[64px] items-center gap-3 px-4 py-2.5 select-none',
        handleClick && 'cursor-pointer active:bg-[var(--accent-subtle)] transition-colors outline-none focus-visible:bg-[var(--accent-subtle)]'
      )}
    >
      <div
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
          isLending
            ? 'bg-[var(--semantic-success-bg)] text-[var(--semantic-success)]'
            : 'bg-[var(--accent-subtle)] text-[var(--accent)]'
        )}
      >
        {isLending ? (
          <HandCoins size={20} weight="regular" />
        ) : (
          <CategoryIcon category={item.categoryOrType} size={20} weight="regular" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="truncate type-subhead font-medium text-[var(--text-primary)]">{item.title}</div>
        <div className="truncate type-caption text-[var(--text-tertiary)]">
          {formatIndianDate(item.date, 'relative')}
        </div>
      </div>

      <div className="shrink-0 pl-2 text-right type-subhead font-semibold font-tabular text-[var(--text-primary)]">
        <PrivacyAmount amount={item.amount} prefix={item.isExpense === false ? "+" : "-"} />
      </div>
    </div>
  );
});
FeedItemRow.displayName = 'FeedItemRow';

export interface HomeFeedProps {
  onNavigateTab?: (tab: 'home' | 'expenses' | 'lend' | 'summary' | 'chat') => void;
  className?: string;
}

export const HomeFeed: React.FC<HomeFeedProps> = ({ onNavigateTab, className }) => {
  const { expenses } = useExpenses();
  const { lendings } = useLendings();
  const listViewportRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [maxListHeight, setMaxListHeight] = useState<number | null>(null);

  // Merged stream of the newest transactions (expenses + lendings); the list scrolls.
  const recentItems = useMemo(() => {
    const feedItems: FeedItemData[] = [];

    expenses.forEach((e) => {
      feedItems.push({
        id: `exp-${e.id}`,
        source: 'expense',
        title: e.note || e.category_name || 'Expense',
        categoryOrType: e.category_name || 'General',
        amount: spentAmount(e),
        date: e.date,
        isExpense: true,
      });
    });

    lendings.forEach((l) => {
      feedItems.push({
        id: `lend-${l.id}`,
        source: 'lending',
        title:
          l.type === 'lent'
            ? `Lent to ${l.borrower_name || 'Someone'}`
            : `Borrowed from ${l.borrower_name || 'Someone'}`,
        categoryOrType: l.type === 'lent' ? 'Lent' : 'Borrowed',
        amount: l.amount,
        date: l.created_at,
        isExpense: l.type === 'lent',
      });
    });

    feedItems.sort((a, b) => b.date - a.date);
    return feedItems.slice(0, 30);
  }, [expenses, lendings]);

  // Size the scrolling list to an exact whole number of rows so the last visible row is never cut off.
  useLayoutEffect(() => {
    const viewport = listViewportRef.current;
    const scroller = scrollRef.current;
    if (!viewport || !scroller || recentItems.length === 0) {
      setMaxListHeight(null);
      return;
    }

    const measure = () => {
      const available = viewport.clientHeight;
      if (available <= 0) return;

      const children = scroller.children;
      if (children.length === 0) return;

      const first = children[0] as HTMLElement;
      const firstRect = first.getBoundingClientRect();
      let rowPitch = firstRect.height;
      if (children.length >= 2) {
        const second = children[1] as HTMLElement;
        const measuredPitch = second.offsetTop - first.offsetTop;
        if (measuredPitch > 0) rowPitch = measuredPitch;
      }
      if (rowPitch <= 0) return;

      // Reserve 2px for the glass card's top and bottom borders.
      const usable = Math.max(rowPitch, available - 2);
      const fitCount = Math.max(1, Math.floor(usable / rowPitch));
      const exactHeight = Math.round(fitCount * rowPitch - (fitCount > 1 ? 1 : 0));
      setMaxListHeight((prev) => (prev === exactHeight ? prev : exactHeight));
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(viewport);
    window.addEventListener('resize', measure);
    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
      void document.fonts.ready.then(measure);
    }

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [recentItems.length]);

  const handleSelectFeedItem = useCallback(
    (source: 'expense' | 'lending') => {
      onNavigateTab?.(source === 'expense' ? 'expenses' : 'lend');
    },
    [onNavigateTab]
  );

  return (
    <section className={cn('relative z-10', className)}>
      <div className="flex shrink-0 items-center justify-between px-1">
        <h2 className="type-headline font-semibold text-[var(--text-primary)]">Recent</h2>
        <button
          type="button"
          onClick={() => onNavigateTab?.('expenses')}
          aria-label="See all expenses"
          className="-mr-2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-0.5 rounded-full px-3 type-subhead font-medium text-[var(--accent)] outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <span>See all</span>
          <ChevronRight size={14} weight="regular" />
        </button>
      </div>

      {recentItems.length === 0 ? (
        <div className="glass flex flex-col items-center justify-center gap-2 rounded-[28px] p-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent)]">
            <Receipt size={24} weight="regular" />
          </div>
          <p className="type-subhead font-semibold text-[var(--text-primary)]">No activity yet</p>
          <Button
            size="sm"
            variant="primary"
            onClick={() => onNavigateTab?.('expenses')}
            aria-label="Add"
            className="mt-2"
          >
            <Plus size={14} weight="bold" className="mr-1.5" />
            Add expense
          </Button>
        </div>
      ) : (
        <div ref={listViewportRef} className="min-h-0 flex-1">
          <div className="glass overflow-hidden rounded-[28px]">
            <div
              ref={scrollRef}
              data-testid="home-recent-scroll"
              style={maxListHeight ? { maxHeight: `${maxListHeight}px` } : undefined}
              className="overflow-y-auto overscroll-contain no-scrollbar divide-y divide-[var(--border-hairline)]"
            >
              {recentItems.map((item) => (
                <FeedItemRow
                  key={item.id}
                  item={item}
                  onSelect={handleSelectFeedItem}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
