/**
 * SpendSense v2 - ManageAccountsSheet Component
 * Comprehensive management sheet for user accounts:
 * - List accounts with stroke icons, color indicators, live balances
 * - Set default account
 * - Add new account with opening balance, type, color, and icon selection
 * - Edit existing account name, type, and color
 * - Delete account safely
 * 
 * Complies with:
 * - Liquid Glass look with Light and Dark mode
 * - Tokens only (CSS variables)
 * - Phosphor icons only
 * - 7-step typography scale + .font-tabular
 */

import React, { useState } from 'react';
import {
  Plus,
  Star,
  PencilSimple,
  Trash,
  Check,
  WarningCircle,
} from '@/ui/icons';
import { BottomSheet, Button, Input, toast } from '../../ui';
import { AccountIcon, AVAILABLE_ACCOUNT_ICONS } from './accountIcons';
import { useAccountBalances } from './useAccountBalances';
import {
  ACCOUNT_PALETTE_COLORS,
  ACCOUNT_TYPE_CONFIG,
  type AccountWithBalance,
} from './types';
import { formatINR } from '../../core/format';
import { hapticNotification, hapticSelection } from '../../core/haptics';
import { cn } from '../../ui/utils';

export interface ManageAccountsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onAccountCreated?: (account: AccountWithBalance) => void;
}

type SheetView = 'list' | 'add' | 'edit';

export const ManageAccountsSheet: React.FC<ManageAccountsSheetProps> = ({
  isOpen,
  onClose,
  onAccountCreated,
}) => {
  const {
    accounts,
    createAccount,
    updateAccountDetails,
    deleteAccount,
    setDefaultAccount,
  } = useAccountBalances();

  const [view, setView] = useState<SheetView>('list');
  const [editingAccount, setEditingAccount] = useState<AccountWithBalance | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [type, setType] = useState('bank');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [selectedColor, setSelectedColor] = useState<string>(ACCOUNT_PALETTE_COLORS[0].hex);
  const [selectedIcon, setSelectedIcon] = useState('Bank');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const resetForm = () => {
    setName('');
    setType('bank');
    setOpeningBalance('0');
    setSelectedColor(ACCOUNT_PALETTE_COLORS[0].hex);
    setSelectedIcon('Bank');
    setFormError(null);
    setEditingAccount(null);
  };

  const handleOpenAdd = () => {
    hapticSelection();
    resetForm();
    setView('add');
  };

  const handleOpenEdit = (acc: AccountWithBalance) => {
    hapticSelection();
    setEditingAccount(acc);
    setName(acc.name);
    setType(acc.type);
    setSelectedColor(acc.color || ACCOUNT_PALETTE_COLORS[0].hex);
    setSelectedIcon(acc.icon || 'Bank');
    setFormError(null);
    setView('edit');
  };

  const handleSetDefault = async (acc: AccountWithBalance) => {
    if (acc.is_default === 1) return;
    hapticSelection();
    try {
      await setDefaultAccount(acc.id);
      hapticNotification('success');
      toast.success(`${acc.name} set as default`);
    } catch (err: any) {
      toast.error('Failed to set default');
    }
  };

  const handleDelete = async (acc: AccountWithBalance) => {
    if (acc.is_default === 1) {
      toast.error('Cannot delete default account');
      return;
    }
    if (accounts.length <= 1) {
      toast.error('Must keep at least one account');
      return;
    }

    if (window.confirm(`Delete ${acc.name}?`)) {
      try {
        await deleteAccount(acc.id);
        hapticNotification('success');
        toast.success(`Deleted ${acc.name}`);
      } catch (err: any) {
        toast.error('Failed to delete account');
      }
    }
  };

  const handleSubmitForm = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!name.trim()) {
      setFormError('Name is required');
      return;
    }

    setIsSubmitting(true);
    setFormError(null);

    try {
      if (view === 'add') {
        const parsedOpening = parseFloat(openingBalance) || 0;
        const newAcc = await createAccount(
          name.trim(),
          type,
          parsedOpening,
          selectedColor,
          selectedIcon
        );

        hapticNotification('success');
        toast.success(`Created ${newAcc.name}`);
        onAccountCreated?.(newAcc);
        setView('list');
      } else if (view === 'edit' && editingAccount) {
        await updateAccountDetails(
          editingAccount.id,
          name.trim(),
          type,
          selectedColor,
          selectedIcon
        );

        hapticNotification('success');
        toast.success(`Updated ${name}`);
        setView('list');
      }
    } catch (err: any) {
      console.error('[ManageAccountsSheet] Submit failed:', err);
      setFormError(err?.message || 'Action failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={() => {
        if (view !== 'list') {
          setView('list');
        } else {
          onClose();
        }
      }}
      title={view === 'list' ? 'Accounts' : view === 'add' ? 'New Account' : 'Edit Account'}
      description={
        view === 'list'
          ? 'Manage balances and accounts'
          : view === 'add'
          ? 'Add a financial account'
          : 'Update account details'
      }
      maxHeight="92vh"
      footer={
        view === 'list' ? (
          <div className="w-full">
            <Button
              type="button"
              variant="primary"
              size="lg"
              fullWidth
              onClick={handleOpenAdd}
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Add Account
            </Button>
          </div>
        ) : (
          <div className="w-full flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="flex-1"
              onClick={() => setView('list')}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="lg"
              className="flex-1"
              isLoading={isSubmitting}
              onClick={() => handleSubmitForm()}
            >
              {view === 'add' ? 'Create' : 'Save'}
            </Button>
          </div>
        )
      }
    >
      {view === 'list' ? (
        // ------------------ Accounts List View ------------------
        <div className="space-y-2.5">
          {accounts.map((acc) => {
            const isDefault = acc.is_default === 1;
            const balance = acc.live_balance ?? acc.balance ?? 0;
            const color = acc.color || 'var(--accent)';
            const icon = acc.icon || 'Bank';

            return (
              <div
                key={acc.id}
                className={cn(
                  'p-3.5 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] transition-all',
                  'flex items-center justify-between gap-3'
                )}
              >
                {/* Account Icon & Info */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: 'var(--accent-subtle)',
                      color: color,
                    }}
                  >
                    <AccountIcon name={icon} type={acc.type} className="w-5 h-5" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="type-body font-semibold truncate text-[var(--text-primary)]">
                        {acc.name}
                      </span>
                      {isDefault && (
                        <span className="inline-flex items-center gap-1 type-caption font-medium uppercase tracking-wider px-2 py-0.5 rounded-md bg-[var(--accent-subtle)] text-[var(--accent)]">
                          <Star className="w-2.5 h-2.5" weight="fill" />
                          Default
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 type-footnote text-[var(--text-secondary)] mt-0.5">
                      <span className="capitalize">
                        {ACCOUNT_TYPE_CONFIG[acc.type]?.label || acc.type}
                      </span>
                      <span>•</span>
                      <span className="font-tabular font-medium text-[var(--text-primary)]">
                        {formatINR(balance, { showDecimals: false })}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Account Actions */}
                <div className="flex items-center gap-1 shrink-0">
                  {/* Set as default button */}
                  <button
                    type="button"
                    title={isDefault ? 'Default' : 'Set as default'}
                    disabled={isDefault}
                    onClick={() => handleSetDefault(acc)}
                    className={cn(
                      'w-9 h-9 min-h-[36px] rounded-xl flex items-center justify-center transition-all',
                      isDefault
                        ? 'text-[var(--semantic-warning)] cursor-default'
                        : 'text-[var(--text-tertiary)] hover:text-[var(--semantic-warning)] hover:bg-[var(--bg-glass-elevated)] active:scale-95'
                    )}
                  >
                    <Star
                      className="w-4 h-4"
                      weight={isDefault ? 'fill' : 'regular'}
                    />
                  </button>

                  {/* Edit button */}
                  <button
                    type="button"
                    title="Edit account"
                    onClick={() => handleOpenEdit(acc)}
                    className="w-9 h-9 min-h-[36px] rounded-xl flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)] transition-all active:scale-95"
                  >
                    <PencilSimple className="w-4 h-4" />
                  </button>

                  {/* Delete button */}
                  <button
                    type="button"
                    title="Delete account"
                    disabled={isDefault || accounts.length <= 1}
                    onClick={() => handleDelete(acc)}
                    className={cn(
                      'w-9 h-9 min-h-[36px] rounded-xl flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)] transition-all active:scale-95',
                      (isDefault || accounts.length <= 1) &&
                        'opacity-30 pointer-events-none cursor-not-allowed'
                    )}
                  >
                    <Trash className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        // ------------------ Add / Edit Form View ------------------
        <form onSubmit={handleSubmitForm} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-[var(--semantic-expense-subtle)] border border-[var(--semantic-expense)] text-[var(--semantic-expense)] flex items-center gap-2 type-footnote">
              <WarningCircle className="w-4 h-4 shrink-0" weight="regular" />
              <span>{formError}</span>
            </div>
          )}

          {/* Account Name */}
          <div>
            <Input
              label="Name"
              placeholder="e.g. HDFC Salary, Cash, Paytm"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </div>

          {/* Account Type Selector */}
          <div className="space-y-1.5">
            <label className="type-caption uppercase tracking-wider text-[var(--text-secondary)] select-none">
              Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(ACCOUNT_TYPE_CONFIG).map(([typeKey, cfg]) => {
                const isSelected = type === typeKey;
                return (
                  <button
                    key={typeKey}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setType(typeKey);
                      if (view === 'add') {
                        setSelectedIcon(cfg.defaultIcon);
                        setSelectedColor(cfg.defaultColor);
                      }
                    }}
                    className={cn(
                      'p-2.5 min-h-[40px] rounded-xl border type-caption font-medium flex items-center gap-2 text-left transition-all',
                      isSelected
                        ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent shadow-xs'
                        : 'bg-[var(--bg-glass)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-glass-elevated)]'
                    )}
                  >
                    <AccountIcon
                      name={cfg.defaultIcon}
                      type={typeKey}
                      weight={isSelected ? 'fill' : 'regular'}
                      className="w-4 h-4 shrink-0"
                    />
                    <span className="truncate">{cfg.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Opening Balance (Only shown during Add) */}
          {view === 'add' && (
            <div>
              <Input
                label="Opening Balance"
                type="number"
                step="any"
                placeholder="0.00"
                prefixText="₹"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                helperText="Initial balance in this account"
              />
            </div>
          )}

          {/* Color Picker Chips */}
          <div className="space-y-1.5">
            <label className="type-caption uppercase tracking-wider text-[var(--text-secondary)] select-none">
              Color Token
            </label>
            <div className="flex flex-wrap gap-2.5">
              {ACCOUNT_PALETTE_COLORS.map((c) => {
                const isSelected = selectedColor.toLowerCase() === c.hex.toLowerCase();
                return (
                  <button
                    key={c.hex}
                    type="button"
                    title={c.name}
                    onClick={() => {
                      hapticSelection();
                      setSelectedColor(c.hex);
                    }}
                    className={cn(
                      'w-8 h-8 min-h-[32px] rounded-full flex items-center justify-center transition-all relative',
                      'ring-2 ring-offset-2 ring-offset-[var(--bg-base)]',
                      isSelected ? 'ring-[var(--accent)] scale-110' : 'ring-transparent hover:scale-105'
                    )}
                    style={{ backgroundColor: c.hex }}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5 text-[var(--accent-foreground)]" weight="bold" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Icon Picker Chips */}
          <div className="space-y-1.5">
            <label className="type-caption uppercase tracking-wider text-[var(--text-secondary)] select-none">
              Icon
            </label>
            <div className="grid grid-cols-5 gap-2">
              {AVAILABLE_ACCOUNT_ICONS.map((item) => {
                const isSelected = selectedIcon === item.name;
                const IconComponent = item.icon;

                return (
                  <button
                    key={item.name}
                    type="button"
                    title={item.label}
                    onClick={() => {
                      hapticSelection();
                      setSelectedIcon(item.name);
                    }}
                    className={cn(
                      'h-10 min-h-[40px] rounded-xl border flex items-center justify-center transition-all',
                      isSelected
                        ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent shadow-xs'
                        : 'bg-[var(--bg-glass)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-glass-elevated)]'
                    )}
                  >
                    <IconComponent className="w-4 h-4" weight={isSelected ? 'fill' : 'regular'} />
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      )}
    </BottomSheet>
  );
};
