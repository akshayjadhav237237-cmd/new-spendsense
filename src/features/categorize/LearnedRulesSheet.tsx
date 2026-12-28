/**
 * SpendSense v2 - LearnedRulesSheet Component
 * 
 * Manage Learned Rules sheet allowing users to view, search, edit,
 * and delete learned merchant category mappings.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Brain,
  Search,
  Trash2,
  Edit2,
  Check,
  X,
  History,
  RotateCcw,
} from '@/ui/icons';
import { BottomSheet } from '@/ui/BottomSheet';
import { Button } from '@/ui/button';
import { Input } from '@/ui/Input';
import { EmptyState } from '@/ui/EmptyState';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { CategoryIcon } from '@/ui/CategoryIcon';
import { cn } from '@/ui/utils';
import {
  getLearnedRules,
  updateLearnedRule,
  deleteLearnedRule,
  clearAllLearnedRules,
} from './categorizerEngine';
import type { LearnedRuleItem, CategoryMeta } from './types';
import { CATEGORY_META_LIST } from './types';
import { logWarn } from '@/core/logging';

export interface LearnedRulesSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onRulesChanged?: () => void;
}

interface RuleItemRowProps {
  rule: LearnedRuleItem;
  isEditing: boolean;
  onStartEdit: (token: string) => void;
  onCancelEdit: () => void;
  onSaveCategory: (token: string, newCategoryId: string) => Promise<void>;
  onDelete: (token: string) => Promise<void>;
}

function formatRelativeDate(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const hours = Math.floor(diff / (1000 * 60 * 60));
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

/**
 * Extracted row component to maintain pure component tree and avoid hooks inside loops
 */
const RuleItemRow: React.FC<RuleItemRowProps> = ({
  rule,
  isEditing,
  onStartEdit,
  onCancelEdit,
  onSaveCategory,
  onDelete,
}) => {
  const [selectedCat, setSelectedCat] = useState<string>(rule.categoryId);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const handleSave = async () => {
    if (selectedCat !== rule.categoryId) {
      await onSaveCategory(rule.token, selectedCat);
    }
    onCancelEdit();
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    await onDelete(rule.token);
    setIsDeleting(false);
  };

  return (
    <div
      className={cn(
        'flex flex-col gap-2 p-3.5 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-all',
        isEditing && 'ring-2 ring-[color:color-mix(in_oklab,var(--accent)_40%,transparent)] border-[var(--accent)]'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {/* Token name & Hits metadata */}
        <div className="flex flex-col min-w-[120px] flex-1">
          <div className="flex items-center gap-2">
            <span className="!font-semibold type-footnote text-[var(--text-primary)] capitalize truncate">
              {rule.token}
            </span>
            <span className="type-caption px-1.5 py-0.5 rounded-full font-tabular bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-secondary)] shrink-0">
              {rule.hits} {rule.hits === 1 ? 'hit' : 'hits'}
            </span>
          </div>
          <span className="type-caption text-[var(--text-secondary)] flex items-center gap-1 mt-0.5">
            <History className="w-3 h-3 stroke-[2] shrink-0" />
            Used {formatRelativeDate(rule.lastUsed)}
          </span>
        </div>

        {/* Current Category Pill & Action buttons */}
        {!isEditing ? (
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="min-w-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-primary)] type-caption !font-medium border border-[var(--border-subtle)]">
              <span className="select-none inline-flex items-center" aria-hidden="true">
                <CategoryIcon category={rule.categoryId || rule.categoryIcon} size={20} />
              </span>
              <span className="truncate">{rule.categoryName}</span>
            </div>

            <button
              type="button"
              aria-label={`Edit category for ${rule.token}`}
              onClick={() => onStartEdit(rule.token)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)] hover:text-[var(--text-primary)] active:scale-95 transition-colors cursor-pointer"
            >
              <Edit2 className="w-4 h-4 stroke-[2]" />
            </button>

            <button
              type="button"
              aria-label={`Delete rule for ${rule.token}`}
              onClick={handleDelete}
              disabled={isDeleting}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--semantic-expense-subtle)] hover:text-[var(--semantic-expense-fg)] active:scale-95 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4 stroke-[2]" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label="Save updated category"
              onClick={handleSave}
              className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-foreground)] hover:opacity-90 active:scale-95 transition-all cursor-pointer shadow-sm"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
            </button>
            <button
              type="button"
              aria-label="Cancel editing"
              onClick={onCancelEdit}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)] hover:text-[var(--text-primary)] active:scale-95 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4 stroke-[2]" />
            </button>
          </div>
        )}
      </div>

      {/* Category picker grid when in edit mode */}
      {isEditing && (
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <label className="type-caption !font-medium text-[var(--text-secondary)] mb-1.5 block">
            Select new category:
          </label>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
            {CATEGORY_META_LIST.map((cat: CategoryMeta) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCat(cat.id)}
                className={cn(
                  'flex items-center gap-1 px-2 py-1.5 min-h-[44px] rounded-lg type-caption !font-medium border text-left transition-all cursor-pointer',
                  selectedCat === cat.id
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-[var(--accent)] shadow-sm font-semibold'
                    : 'bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                )}
              >
                <span className="select-none inline-flex items-center" aria-hidden="true">
                  <CategoryIcon category={cat.id || cat.icon} size={20} />
                </span>
                <span className="truncate">{cat.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const LearnedRulesSheet: React.FC<LearnedRulesSheetProps> = ({
  isOpen,
  onClose,
  onRulesChanged,
}) => {
  const [rules, setRules] = useState<LearnedRuleItem[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [editingToken, setEditingToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isConfirmClearOpen, setIsConfirmClearOpen] = useState<boolean>(false);

  const loadRules = useCallback(async () => {
    setIsLoading(true);
    try {
      const items = await getLearnedRules();
      setRules(items);
    } catch (err) {
      void logWarn('APP', '[LearnedRulesSheet] Failed to load rules:', { where: 'LearnedRulesSheet.LearnedRulesSheet' });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadRules();
      setSearchQuery('');
      setEditingToken(null);
    }
  }, [isOpen, loadRules]);

  const handleSaveCategory = async (token: string, newCategoryId: string) => {
    await updateLearnedRule(token, newCategoryId);
    await loadRules();
    onRulesChanged?.();
  };

  const handleDeleteRule = async (token: string) => {
    await deleteLearnedRule(token);
    await loadRules();
    onRulesChanged?.();
  };

  const handleClearAll = async () => {
    await clearAllLearnedRules();
    await loadRules();
    onRulesChanged?.();
    setIsConfirmClearOpen(false);
  };

  const filteredRules = useMemo(() => {
    if (!searchQuery.trim()) return rules;
    const q = searchQuery.toLowerCase().trim();
    return rules.filter(
      (r) =>
        r.token.toLowerCase().includes(q) ||
        r.categoryName.toLowerCase().includes(q)
    );
  }, [rules, searchQuery]);

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <Brain className="w-5 h-5 text-[var(--accent)] stroke-[2]" />
          <span>Category rules</span>
          <span className="type-caption px-2 py-0.5 rounded-full bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] font-tabular !font-medium">
            {rules.length}
          </span>
        </div>
      }
      description="Made from the categories you pick"
      maxHeight="85vh"
    >
      <div className="flex flex-col gap-4 pb-6">
        {/* Search & Actions Bar */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)] stroke-[2]" />
            <Input
              type="text"
              placeholder="Search"
              aria-label="Search learned rules"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-11 min-h-[44px] type-caption bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)]"
            />
          </div>

          {rules.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsConfirmClearOpen(true)}
              className="h-11 min-h-[44px] px-3 type-caption text-[var(--semantic-expense-fg)] hover:bg-[var(--semantic-expense-subtle)] border-[var(--semantic-expense-border)] shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1 stroke-[2]" />
              Reset all
            </Button>
          )}
        </div>

        {/* List of Rules */}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-12 gap-2 text-[var(--text-secondary)]">
            <div className="w-6 h-6 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
            <span className="type-caption">Loading...</span>
          </div>
        ) : filteredRules.length === 0 ? (
          <EmptyState
            icon={<Brain className="w-8 h-8 text-[var(--text-secondary)] stroke-[1.5]" />}
            title={searchQuery ? 'No matching rules' : 'No learned rules yet'}
            description={
              searchQuery
                ? `No merchant rules matched "${searchQuery}".`
                : 'Sovane learns how you categorize expenses over time.'
            }
            className="py-8"
          />
        ) : (
          <div className="flex flex-col gap-2.5">
            {filteredRules.map((rule) => (
              <RuleItemRow
                key={rule.token}
                rule={rule}
                isEditing={editingToken === rule.token}
                onStartEdit={(t) => setEditingToken(t)}
                onCancelEdit={() => setEditingToken(null)}
                onSaveCategory={handleSaveCategory}
                onDelete={handleDeleteRule}
              />
            ))}
          </div>
        )}
      </div>
      <ConfirmDialog
        isOpen={isConfirmClearOpen}
        onClose={() => setIsConfirmClearOpen(false)}
        onConfirm={handleClearAll}
        title="Reset all learned rules?"
        description="Sovane will forget which merchants go in which category."
        confirmText="Reset"
        isDestructive
      />
    </BottomSheet>
  );
};
