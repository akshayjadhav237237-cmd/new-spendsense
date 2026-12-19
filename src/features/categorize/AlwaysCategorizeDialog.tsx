/**
 * SpendSense v2 - AlwaysCategorizeDialog Component
 * 
 * Prompt dialog presented when a user manually changes a transaction category,
 * asking if future transactions from this merchant should automatically use the new category.
 */

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BookmarkSimple, Tag, X, Check } from '@/ui/icons';
import { Button } from '@/ui/button';
import { CategoryIcon } from '@/ui';
import { cn } from '@/ui/utils';
import { recordCategoryMapping } from './categorizerEngine';
import { CATEGORY_MAP } from './types';

export interface AlwaysCategorizeDialogProps {
  isOpen: boolean;
  onClose: () => void;
  merchantName: string;
  categoryId: string;
  onRuleSaved?: (merchantToken: string, categoryId: string) => void;
}

export const AlwaysCategorizeDialog: React.FC<AlwaysCategorizeDialogProps> = ({
  isOpen,
  onClose,
  merchantName,
  categoryId,
  onRuleSaved,
}) => {
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const category = CATEGORY_MAP[categoryId] || {
    id: categoryId,
    name: 'Selected Category',
    icon: 'Tag',
  };

  const handleAlwaysRemember = async () => {
    setIsSaving(true);
    try {
      await recordCategoryMapping(merchantName, categoryId);
      if (onRuleSaved) {
        onRuleSaved(merchantName, categoryId);
      }
      onClose();
    } catch (err) {
      console.warn('[AlwaysCategorizeDialog] Failed to save mapping rule:', err);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleOnlyThisTime = () => {
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="always-cat-title"
          aria-describedby="always-cat-desc"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45"
          />

          {/* Modal Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className={cn(
              'relative w-full max-w-sm rounded-[24px] border border-border bg-card p-6 text-card-foreground shadow-2xl',
              'flex flex-col gap-5 z-10'
            )}
          >
            {/* Header / Icon */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-primary/10 text-primary border border-primary/20">
                  <BookmarkSimple className="h-6 w-6" />
                </div>
                <div>
                  <h3 id="always-cat-title" className="text-base font-semibold text-foreground">
                    Save as rule?
                  </h3>
                  <p className="text-xs text-muted-foreground">Use this category every time</p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close dialog"
                onClick={onClose}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Prompt details */}
            <div id="always-cat-desc" className="space-y-3">
              <p className="text-sm text-foreground/90 leading-relaxed">
                Always categorize transactions from{' '}
                <span className="font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-2">
                  &ldquo;{merchantName}&rdquo;
                </span>{' '}
                as:
              </p>

              {/* Target Category Preview */}
              <div className="flex items-center gap-3 p-3 rounded-[16px] bg-secondary/60 border border-border/80">
                <span className="select-none shrink-0" aria-hidden="true">
                  <CategoryIcon category={category.id || category.name} size={20} />
                </span>
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-foreground">
                    {category.name}
                  </span>
                  <span className="text-[12px] text-muted-foreground flex items-center gap-1">
                    <Tag size={20} className="text-primary" />
                    Applies to future entries
                  </span>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={handleOnlyThisTime}
                className="w-full min-h-[44px] order-2 sm:order-1 text-xs font-medium cursor-pointer"
              >
                Only this time
              </Button>

              <Button
                type="button"
                variant="primary"
                onClick={handleAlwaysRemember}
                disabled={isSaving}
                className="w-full min-h-[44px] order-1 sm:order-2 text-xs font-semibold gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                {isSaving ? 'Saving...' : 'Always remember'}
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
