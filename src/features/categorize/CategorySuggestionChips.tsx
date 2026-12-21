/**
 * SpendSense v2 - CategorySuggestionChips Component
 * 
 * Renders quick, accessible (44px touch target) category suggestion chips
 * powered by the SpendSense Categorizer Engine.
 */

import React from 'react';
import { Check } from '@/ui/icons';
import { CategoryIcon } from '@/ui';
import { HorizontalScrollFade } from '@/ui/HorizontalScrollFade';
import { cn } from '@/ui/utils';
import type { CategorySuggestion } from './types';

export interface CategorySuggestionChipsProps {
  suggestions: CategorySuggestion[];
  selectedCategoryId?: string;
  onSelectCategory: (categoryId: string) => void;
  isLoading?: boolean;
  className?: string;
  showConfidence?: boolean;
  showReason?: boolean;
  label?: string;
}

interface SuggestionChipItemProps {
  suggestion: CategorySuggestion;
  isSelected: boolean;
  showConfidence?: boolean;
  onSelect: (categoryId: string) => void;
}

/**
 * Extracted chip item to ensure clean separation and compliance with regression checks
 */
const SuggestionChipItem: React.FC<SuggestionChipItemProps> = ({
  suggestion,
  isSelected,
  showConfidence = true,
  onSelect,
}) => {
  const percentage = Math.round(suggestion.confidence * 100);

  return (
    <button
      type="button"
      role="button"
      aria-pressed={isSelected}
      aria-label={`Select category ${suggestion.categoryName} (${percentage}% match)`}
      onClick={() => onSelect(suggestion.categoryId)}
      className={cn(
        // Min 44px touch target height for mobile ergonomics and WCAG compliance
        'inline-flex shrink-0 items-center gap-2 px-3.5 py-2 min-h-[44px] rounded-full type-caption !font-medium transition-all select-none border',
        'cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-base)]',
        isSelected
          ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-[var(--accent)]'
          : 'bg-[var(--bg-glass)] hover:bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border-[var(--border-hairline)]'
      )}
    >
      <span className="leading-none select-none inline-flex items-center" aria-hidden="true">
        <CategoryIcon category={suggestion.categoryId || suggestion.categoryIcon} size={20} />
      </span>
      <span className="font-medium">{suggestion.categoryName}</span>

      {showConfidence && (
        <span
          className={cn(
            'type-caption px-1.5 py-0.5 rounded-full font-tabular !font-semibold',
            isSelected
              ? 'bg-[color-mix(in_oklab,currentColor_18%,transparent)] text-inherit'
              : 'bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)]'
          )}
        >
          {percentage}%
        </span>
      )}

      {isSelected && <Check size={20} className="ml-0.5 shrink-0" />}
    </button>
  );
};

export const CategorySuggestionChips: React.FC<CategorySuggestionChipsProps> = ({
  suggestions,
  selectedCategoryId,
  onSelectCategory,
  isLoading = false,
  className,
  showConfidence = true,
  showReason = false,
  label = 'Suggested categories',
}) => {
  if (suggestions.length === 0 && !isLoading) {
    return null;
  }

  return (
    <div className={cn('flex flex-col gap-1.5 py-1', className)}>
      <div className="flex items-center justify-between type-caption text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="truncate">{label}</span>
        </span>
        {isLoading && (
          <span className="type-caption text-[var(--text-secondary)] animate-pulse">
            Thinking...
          </span>
        )}
      </div>

      <HorizontalScrollFade
        scrollerClassName="gap-2 pb-1 pt-0.5 scroll-px-1"
        role="group"
        aria-label="Category suggestions"
      >
        {suggestions.map((suggestion) => (
          <SuggestionChipItem
            key={suggestion.categoryId}
            suggestion={suggestion}
            isSelected={selectedCategoryId === suggestion.categoryId}
            showConfidence={showConfidence}
            onSelect={onSelectCategory}
          />
        ))}
      </HorizontalScrollFade>

      {showReason && suggestions[0]?.reason && (
        <p className="type-caption text-[var(--text-secondary)] italic truncate">
          Why: {suggestions[0].reason}
        </p>
      )}
    </div>
  );
};
