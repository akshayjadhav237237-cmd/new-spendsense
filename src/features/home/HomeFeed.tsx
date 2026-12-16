import React, { useMemo } from 'react';
import {
  HandCoins,
  ChevronRight,
  Receipt,
  Plus,
} from '../../ui/icons';
import { useExpenses } from '../../core/data/useExpenses';
import { useLendings } from '../../core/data/useLendings';
import { formatIndianDate } from '../../core/format/date';
import { PrivacyAmount } from './PrivacyAmount';
import {
  GLASS_CARD_BASE_CLASS,
  GLASS_CARD_INTERACTIVE_CLASS,
  GLASS_INNER_HIGHLIGHT_STYLE,
} from './homeStyles';
import { cn } from '../../ui/utils';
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
  iconEmoji?: string;
}

export interface FeedItemRowProps {
  item: FeedItemData;
  onClick?: () => void;
}

/**
 * Child component for each feed row.
 * Extracted as a top-level component to ensure zero hook calls inside map().
 */
export const FeedItemRow: React.FC<FeedItemRowProps> = ({ item, onClick }) => {
  const isLending = item.source === 'lending';

  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={`${item.title}, ${item.categoryOrType}, ${formatIndianDate(item.date, 'relative')}. Tap to view details.`}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={cn(
        GLASS_CARD_BASE_CLASS,
        onClick && GLASS_CARD_INTERACTIVE_CLASS,
        'rounded-[16px] px-3.5 py-2 flex items-center justify-between select-none min-h-[52px]'
      )}
      style={GLASS_INNER_HIGHLIGHT_STYLE}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={cn(
            'w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 border',
            isLending
              ? 'bg-[var(--accent-subtle)] text-[var(--accent)] border-[var(--border-hairline)]'
              : 'bg-[var(--semantic-expense-bg)] text-[var(--semantic-expense)] border-[var(--semantic-expense-border)]'
          )}
        >
          {isLending ? (
            <HandCoins size={18} weight="regular" />
          ) : (
            <CategoryIcon category={item.categoryOrType} size={18} weight="regular" />
          )}
        </div>

        <div className="min-w-0">
          <div className="type-subhead font-medium text-[var(--text-primary)] truncate">
            {item.title}
          </div>
          <div className="type-caption text-[var(--text-tertiary)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span>{item.categoryOrType}</span>
            <span>•</span>
            <span>{formatIndianDate(item.date, 'relative')}</span>
          </div>
        </div>
      </div>

      <div
        className={cn(
          'type-subhead font-semibold text-right shrink-0 ml-3 font-tabular',
          isLending ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
        )}
      >
        <PrivacyAmount amount={item.amount} prefix="- " />
      </div>
    </div>
  );
};

export interface HomeFeedProps {
  onNavigateTab?: (tab: 'home' | 'expenses' | 'lend' | 'summary' | 'chat') => void;
  className?: string;
}

export const HomeFeed: React.FC<HomeFeedProps> = ({ onNavigateTab, className }) => {
  const { expenses } = useExpenses();
  const { lendings } = useLendings();

  // Merged stream of newest 5 transactions (expenses + lendings)
  const recentItems = useMemo(() => {
    const feedItems: FeedItemData[] = [];

    expenses.forEach((e) => {
      feedItems.push({
        id: `exp-${e.id}`,
        source: 'expense',
        title: e.note || e.category_name || 'Expense',
        categoryOrType: e.category_name || 'General',
        amount: e.amount,
        date: e.date,
        isExpense: true,
        iconEmoji: e.category_icon,
      });
    });

    lendings.forEach((l) => {
      feedItems.push({
        id: `lend-${l.id}`,
        source: 'lending',
        title:
          l.type === 'lent'
            ? `Lent to ${l.borrower_name || 'Borrower'}`
            : `Borrowed from ${l.borrower_name || 'Lender'}`,
        categoryOrType: l.type === 'lent' ? 'Money Lent' : 'Money Borrowed',
        amount: l.amount,
        date: l.created_at,
        isExpense: l.type === 'lent',
      });
    });

    // Sort descending by date
    feedItems.sort((a, b) => b.date - a.date);

    // Newest 5
    return feedItems.slice(0, 5);
  }, [expenses, lendings]);

  return (
    <section className={cn('space-y-3 relative z-10', className)}>
      {/* Feed Header */}
      <div className="flex items-center justify-between">
        <h2 className="type-headline font-semibold text-[var(--text-primary)]">
          Recent Activity
        </h2>

        <button
          type="button"
          onClick={() => onNavigateTab?.('expenses')}
          aria-label="See all expenses and transactions"
          className="min-h-[44px] min-w-[44px] px-3 py-2 type-subhead font-medium text-[var(--accent)] hover:opacity-80 flex items-center justify-center gap-1 transition-opacity outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-[12px]"
        >
          <span>See All Transactions</span>
          <ChevronRight size={14} weight="regular" />
        </button>
      </div>

      {/* Feed List or Empty State */}
      {recentItems.length === 0 ? (
        <div
          className={cn(
            GLASS_CARD_BASE_CLASS,
            'p-6 border-dashed border-[var(--border-hairline)] flex flex-col items-center justify-center text-center space-y-2'
          )}
          style={GLASS_INNER_HIGHLIGHT_STYLE}
        >
          <div className="w-12 h-12 rounded-[16px] bg-[var(--bg-glass)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-tertiary)] mb-1">
            <Receipt size={24} weight="regular" />
          </div>
          <p className="type-subhead font-semibold text-[var(--text-primary)]">
            No transactions yet
          </p>
          <p className="type-caption text-[var(--text-secondary)] max-w-[240px]">
            Your daily expenses and peer loans will appear here.
          </p>
          <Button
            size="sm"
            variant="primary"
            onClick={() => onNavigateTab?.('expenses')}
            aria-label="Record transaction"
            className="mt-2 rounded-[12px] min-h-[44px]"
          >
            <Plus size={14} weight="bold" className="mr-1.5" />
            Record Transaction
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {recentItems.map((item) => (
            <FeedItemRow
              key={item.id}
              item={item}
              onClick={() => onNavigateTab?.(item.source === 'expense' ? 'expenses' : 'lend')}
            />
          ))}
        </div>
      )}
    </section>
  );
};
