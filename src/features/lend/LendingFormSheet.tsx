/**
 * SpendSense v2.2.0 - LendingFormSheet Component (W1-8)
 * Add and Edit bottom sheet with native Contact Picker integration,
 * quick-select chips from past borrowers, phone number sanitization,
 * remaining balance recalculation, and custom ConfirmDialog deletion.
 */

import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useState, useEffect, useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  User,
  Phone,
  Calendar,
  Note,
  Trash,
  Check,
  AddressBook,
  ArrowUpRight,
  ArrowDownLeft,
  WarningCircle,
  X,
} from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Input } from '../../ui/Input';
import { Button } from '../../ui/button';
import { Chip } from '../../ui/Chip';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/useToast';
import { cleanPhoneNumber } from './reminders';
import { toLocalDateInputValue } from '../../core/format/date';
import {
  isContactPickerAvailable,
  openContactPickerAppSettings,
  pickContactWithFlow,
  type ContactNumberDetail,
} from './contactPicker';
import { borrowersRepo } from '../../db/repositories/borrowers';
import { useLendings } from '../../core/data/useLendings';
import { useErrorInjection } from '../../core/test/errorInjection';
import type { LendingWithDetails, LendingType, Borrower } from '../../db/types';
import { logError, logWarn } from '@/core/logging';

export interface LendingFormSheetProps {
  isOpen: boolean;
  onClose: () => void;
  lending?: LendingWithDetails | null;
  onSuccess?: () => void;
  defaultType?: LendingType;
}

export const LendingFormSheet: React.FC<LendingFormSheetProps> = ({
  isOpen,
  onClose,
  lending,
  onSuccess,
  defaultType = 'lent',
}) => {
  useErrorInjection('LendingFormSheet', isOpen);
  const isEditMode = !!lending;
  const { addLending, updateLending, deleteLending } = useLendings();

  const [type, setType] = useState<LendingType>(defaultType);
  const [name, setName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [amountStr, setAmountStr] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [dateStr, setDateStr] = useState<string>('');
  const [dueDateStr, setDueDateStr] = useState<string>('');

  const [pastBorrowers, setPastBorrowers] = useState<Borrower[]>([]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isPickingContact, setIsPickingContact] = useState<boolean>(false);
  const [pendingContactNumbers, setPendingContactNumbers] = useState<{
    contactName: string;
    numbers: ContactNumberDetail[];
  } | null>(null);
  const [contactPickerNotice, setContactPickerNotice] = useState<{
    tone: 'info' | 'warning' | 'error';
    message: string;
    showOpenSettings?: boolean;
  } | null>(null);

  // Check if native Android Capacitor ContactPicker or Web Contact Picker API is supported
  const hasContactPicker = useMemo(() => isContactPickerAvailable(), []);

  // Fetch past borrowers for quick-select chips
  useEffect(() => {
    if (isOpen) {
      borrowersRepo
        .getAll()
        .then((list) => setPastBorrowers(list))
        .catch(() => { void logWarn('APP', '[LendingFormSheet] Failed to load borrowers:', { where: 'LendingFormSheet.LendingFormSheet' }); });
    }
  }, [isOpen]);

  // Pre-fill form when editing or opening
  useEffect(() => {
    if (isOpen) {
      setPendingContactNumbers(null);
      setContactPickerNotice(null);
      setIsPickingContact(false);

      if (lending) {
        setType(lending.type === 'borrowed' ? 'borrowed' : 'lent');
        setName(lending.borrower_name || '');
        setPhone(cleanPhoneNumber(lending.borrower_phone));
        setAmountStr(String(lending.amount));
        setNote(lending.note || '');

        const createdDate = toLocalDateInputValue(lending.created_at);
        setDateStr(createdDate);

        const dueDate = lending.due_date
          ? toLocalDateInputValue(lending.due_date)
          : '';
        setDueDateStr(dueDate);
      } else {
        setType(defaultType);
        setName('');
        setPhone('');
        setAmountStr('');
        setNote('');
        setDateStr(toLocalDateInputValue());
        setDueDateStr('');
      }
    }
  }, [isOpen, lending, defaultType]);

  // Handle native Android Capacitor or Web Contact Picker
  const handlePickContact = async () => {
    if (!hasContactPicker) {
      toast.info('Contacts unavailable');
      return;
    }
    if (isPickingContact) return;

    setIsPickingContact(true);
    setPendingContactNumbers(null);
    setContactPickerNotice(null);

    try {
      const outcome = await pickContactWithFlow();

      switch (outcome.status) {
        case 'picked': {
          if (outcome.name) {
            setName(outcome.name);
          }
          setPhone(cleanPhoneNumber(outcome.phone));
          toast.success(`Picked: ${outcome.name || 'Contact'}`);
          break;
        }
        case 'multiple_numbers': {
          if (outcome.name) {
            setName(outcome.name);
          }
          setPhone('');
          setPendingContactNumbers({
            contactName: outcome.name || 'Selected contact',
            numbers: outcome.details,
          });
          toast.info(`Select a phone number for ${outcome.name || 'this contact'}`);
          break;
        }
        case 'no_number': {
          if (outcome.name) {
            setName(outcome.name);
          }
          setPhone('');
          setContactPickerNotice({
            tone: 'warning',
            message: outcome.message,
          });
          toast.info(outcome.message);
          break;
        }
        case 'permission_denied': {
          setContactPickerNotice({
            tone: outcome.permanentlyDenied ? 'error' : 'warning',
            message: outcome.message,
            showOpenSettings: outcome.permanentlyDenied && Capacitor.isNativePlatform(),
          });
          toast.error(outcome.message);
          break;
        }
        case 'unavailable': {
          setContactPickerNotice({
            tone: 'info',
            message: outcome.message,
          });
          toast.info(outcome.message);
          break;
        }
        case 'error': {
          void logWarn('APP', '[ContactPicker] Error:', { where: 'LendingFormSheet.handlePickContact' });
          setContactPickerNotice({
            tone: 'error',
            message: outcome.message,
          });
          toast.error(outcome.message);
          break;
        }
        case 'cancelled':
        default:
          break;
      }
    } catch (err) {
      void logWarn('APP', '[ContactPicker] Unexpected error:', { where: 'LendingFormSheet.handlePickContact' });
      toast.error("Couldn't access contacts");
    } finally {
      setIsPickingContact(false);
    }
  };

  const handleSelectPickedNumber = (entry: ContactNumberDetail) => {
    setPhone(cleanPhoneNumber(entry.number));
    setPendingContactNumbers(null);
    setContactPickerNotice(null);
    toast.success(`Selected ${entry.number}`);
  };

  const handleOpenContactSettings = async () => {
    const opened = await openContactPickerAppSettings();
    if (!opened) {
      toast.info('Type the number instead');
    }
  };

  const handleSelectPastBorrower = (borrower: Borrower) => {
    setName(borrower.name);
    setPendingContactNumbers(null);
    setContactPickerNotice(null);
    if (borrower.phone) {
      setPhone(cleanPhoneNumber(borrower.phone));
    }
  };

  const parsedAmount = parseFloat(amountStr) || 0;
  const isAmountInvalid = parsedAmount <= 0 || isNaN(parsedAmount);
  const isNameEmpty = !name.trim();
  const isFormInvalid = isAmountInvalid || isNameEmpty;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isFormInvalid || isSubmitting) return;

    if (phone.trim() && !cleanPhoneNumber(phone)) {
      toast.error('That phone number looks incomplete. Fix it or leave it empty.');
      return;
    }

    try {
      setIsSubmitting(true);

      const trimmedName = name.trim();
      const cleanedPhone = cleanPhoneNumber(phone) || null;
      const createdTimestamp = dateStr
        ? new Date(dateStr + 'T12:00:00').getTime()
        : Date.now();
      const dueTimestamp = dueDateStr
        ? new Date(dueDateStr + 'T12:00:00').getTime()
        : null;

      // Find or create the person. A borrower record is shared by all of that
      // person's loans, so editing one loan must never rename the person: if
      // the name changed, this loan moves to the person with the new name.
      const sameName = (a?: string | null) =>
        (a || '').trim().toLowerCase() === trimmedName.toLowerCase();
      let borrowerId = lending?.borrower_id;
      if (!borrowerId || !sameName(lending?.borrower_name)) {
        const existing = pastBorrowers.find((b) => sameName(b.name));
        if (existing) {
          borrowerId = existing.id;
          if (cleanedPhone && cleanedPhone !== existing.phone) {
            await borrowersRepo.update({ id: existing.id, phone: cleanedPhone });
          }
        } else {
          const newBorrower = await borrowersRepo.create({
            name: trimmedName,
            phone: cleanedPhone,
          });
          borrowerId = newBorrower.id;
        }
      } else if (cleanedPhone && cleanedPhone !== cleanPhoneNumber(lending?.borrower_phone)) {
        // Same person, new number: that's their number for every loan.
        await borrowersRepo.update({ id: borrowerId, phone: cleanedPhone });
      }

      if (isEditMode && lending) {
        await updateLending({
          id: lending.id,
          borrower_id: borrowerId,
          amount: parsedAmount,
          type,
          due_date: dueTimestamp,
          note: note.trim() || null,
        });
        toast.success('Loan updated');
      } else {
        await addLending({
          borrower_id: borrowerId,
          amount: parsedAmount,
          type,
          due_date: dueTimestamp,
          status: 'pending',
          note: note.trim() || null,
          created_at: createdTimestamp,
        });
        toast.success(type === 'lent' ? 'Loan added' : 'Borrowing added');
      }

      onSuccess?.();
      onClose();
    } catch (err: any) {
      void logError('APP', err, { where: 'LendingFormSheet.handleSubmit' });
      toast.error(err.message || 'Save failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!lending) return;
    try {
      setIsDeleting(true);
      await deleteLending(lending.id);
      toast.success('Loan deleted');
      setShowDeleteConfirm(false);
      onSuccess?.();
      onClose();
    } catch (err: any) {
      void logError('APP', err, { where: 'LendingFormSheet.handleDelete' });
      toast.error(err.message || 'Delete failed');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={onClose}
        title={isEditMode ? 'Edit loan' : 'Add loan'}
        description={isEditMode ? 'Update loan details and repayment terms' : 'Track money lent to or borrowed from contacts'}
        footer={
          <div className="flex items-center gap-3">
            {isEditMode && (
              <Button
                type="button"
                variant="destructive"
                onClick={() => setShowDeleteConfirm(true)}
                className="h-11 min-h-[44px] px-4 type-caption font-semibold rounded-[12px]"
                leftIcon={<Trash size={16} weight="regular" />}
              >
                Delete loan
              </Button>
            )}

            <Button
              type="submit"
              form="lending-form-sheet"
              variant="primary"
              className="flex-1 h-11 min-h-[44px] type-headline font-semibold rounded-[12px]"
              disabled={isFormInvalid || isSubmitting}
              isLoading={isSubmitting}
              leftIcon={<Check size={16} weight="bold" />}
            >
              {isEditMode ? 'Save' : 'Add loan'}
            </Button>
          </div>
        }
      >
        <form id="lending-form-sheet" onSubmit={handleSubmit} className="space-y-3 pt-1 pb-3">
          {/* Lent vs Borrowed Switcher with Section Label */}
          <div>
            <label className="type-footnote font-medium text-[var(--text-secondary)] block mb-1.5">
              Who paid?
            </label>
            <div className="flex flex-wrap gap-2 p-1 rounded-[16px] glass-flat select-none">
              <button
                type="button"
                onClick={() => setType('lent')}
                className={`flex-1 min-h-[44px] py-2 type-caption font-semibold rounded-[12px] flex items-center justify-center gap-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  type === 'lent'
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <ArrowUpRight size={14} weight="bold" />
                <span>Lent (I gave)</span>
              </button>
              <button
                type="button"
                onClick={() => setType('borrowed')}
                className={`flex-1 min-h-[44px] py-2 type-caption font-semibold rounded-[12px] flex items-center justify-center gap-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  type === 'borrowed'
                    ? 'bg-[var(--semantic-warning)] text-[var(--semantic-warning-foreground)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <ArrowDownLeft size={14} weight="bold" />
                <span>Borrowed (I received)</span>
              </button>
            </div>
          </div>

          {/* Quick-Select Chips from Past Borrowers with 44px min touch targets */}
          {pastBorrowers.length > 0 && (
            <div>
              <div className="type-footnote font-medium text-[var(--text-secondary)] mb-1.5">
                Recent
              </div>
              <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
                {pastBorrowers.slice(0, 8).map((b) => (
                  <Chip
                    key={b.id}
                    variant="outline"
                    selected={name.trim().toLowerCase() === b.name.toLowerCase()}
                    onSelect={() => handleSelectPastBorrower(b)}
                    className="type-caption min-h-[44px] py-2 px-3.5 rounded-[12px] font-medium"
                  >
                    {b.name}
                  </Chip>
                ))}
              </div>
            </div>
          )}

          {/* Borrower Name */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="type-footnote font-medium text-[var(--text-secondary)]">
                Name *
              </label>
              {hasContactPicker && (
                <button
                  type="button"
                  onClick={handlePickContact}
                  disabled={isPickingContact}
                  className="min-h-[44px] type-caption font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1.5 px-2 py-1 rounded-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-50"
                >
                  <AddressBook size={14} weight="regular" />
                  <span>{isPickingContact ? 'Opening contacts...' : 'Pick contact'}</span>
                </button>
              )}
            </div>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              prefixIcon={<User size={16} weight="regular" className="text-[var(--text-secondary)]" />}
              placeholder="e.g. Priya Kapoor"
              required
            />
          </div>

          {/* Contact Picker Notice (permission denied / permanently denied / no phone number) */}
          {contactPickerNotice && (
            <div
              role="status"
              className={`rounded-[12px] border p-3 flex items-start gap-2.5 ${
                contactPickerNotice.tone === 'error'
                  ? 'bg-[var(--semantic-expense-subtle)] border-[var(--semantic-expense-border)] text-[var(--text-primary)]'
                  : contactPickerNotice.tone === 'warning'
                    ? 'bg-[var(--semantic-warning-subtle)] border-[var(--semantic-warning-border)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)]'
              }`}
            >
              <WarningCircle
                size={18}
                weight="fill"
                className={`shrink-0 mt-0.5 ${
                  contactPickerNotice.tone === 'error'
                    ? 'text-[var(--semantic-expense-fg)]'
                    : contactPickerNotice.tone === 'warning'
                      ? 'text-[var(--semantic-warning)]'
                      : 'text-[var(--accent)]'
                }`}
              />
              <div className="flex-1 min-w-0 space-y-2">
                <p className="type-caption text-[var(--text-primary)] leading-snug">
                  {contactPickerNotice.message}
                </p>
                {contactPickerNotice.showOpenSettings && (
                  <button
                    type="button"
                    onClick={handleOpenContactSettings}
                    className="min-h-[44px] px-3 py-1.5 rounded-[10px] glass-flat type-caption font-semibold text-[var(--accent)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    Open settings
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-label="Dismiss contact notice"
                onClick={() => setContactPickerNotice(null)}
                className="min-h-[44px] min-w-[44px] -my-2 -mr-2 flex items-center justify-center rounded-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <X size={16} weight="bold" />
              </button>
            </div>
          )}

          {/* Inline Multiple-Number Selector when contact has > 1 distinct number */}
          {pendingContactNumbers && pendingContactNumbers.numbers.length > 1 && (
            <div
              role="region"
              aria-label={`Choose phone number for ${pendingContactNumbers.contactName}`}
              className="rounded-[16px] glass-flat p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption font-semibold text-[var(--text-primary)]">
                  Select a number for {pendingContactNumbers.contactName}
                </span>
                <button
                  type="button"
                  aria-label="Dismiss number selector"
                  onClick={() => setPendingContactNumbers(null)}
                  className="min-h-[44px] min-w-[44px] -my-2 -mr-2 flex items-center justify-center rounded-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <X size={16} weight="bold" />
                </button>
              </div>
              <div className="space-y-1.5">
                {pendingContactNumbers.numbers.map((entry) => (
                  <button
                    key={entry.number}
                    type="button"
                    onClick={() => handleSelectPickedNumber(entry)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-[12px] bg-[var(--bg-base,transparent)] border border-[var(--border-hairline)] hover:border-[var(--accent)] flex items-center justify-between gap-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <span className="inline-flex items-center gap-2 type-caption font-semibold text-[var(--text-primary)]">
                      <Phone size={14} weight="regular" className="text-[var(--accent)]" />
                      <span>{entry.number}</span>
                    </span>
                    {entry.label && (
                      <span className="type-caption px-2 py-0.5 rounded-full bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] font-medium">
                        {entry.label}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Phone Number */}
          <div>
            <Input
              label="Phone (for reminders)"
              type="tel"
              value={phone}
              onChange={(e) => {
                // Keep what's typed; it's cleaned and checked on save.
                setPhone(e.target.value.replace(/[^\d+\s()-]/g, '').slice(0, 20));
                if (pendingContactNumbers) setPendingContactNumbers(null);
                if (contactPickerNotice) setContactPickerNotice(null);
              }}
              prefixIcon={<Phone size={16} weight="regular" className="text-[var(--text-secondary)]" />}
              placeholder="e.g. 9876543210"
              helperText="Used to send reminders"
            />
          </div>

          {/* Amount */}
          <div>
            <Input
              label={`Amount (${getActiveCurrencySymbol()})`}
              type="number"
              step="any"
              min="0"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              prefixIcon={
                <span className="type-subhead font-bold text-[var(--text-secondary)]">
                  {getActiveCurrencySymbol()}
                </span>
              }
              placeholder="0.00"
              helperText="How much?"
              required
            />
          </div>

          {/* Reason / Note */}
          <div>
            <Input
              label="What for? (optional)"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              prefixIcon={<Note size={16} weight="regular" className="text-[var(--text-secondary)]" />}
              placeholder="e.g. Goa trip, concert tickets"
            />
          </div>

          {/* Dates Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="loan-date-given"
                className="type-footnote font-medium text-[var(--text-secondary)] flex items-center gap-1 mb-1.5"
              >
                <Calendar size={12} weight="regular" />
                <span>Date</span>
              </label>
              <input
                id="loan-date-given"
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 type-body glass-flat rounded-[12px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="loan-due-date"
                className="type-footnote font-medium text-[var(--text-secondary)] flex items-center gap-1 mb-1.5"
              >
                <Calendar size={12} weight="regular" />
                <span>Due date (optional)</span>
              </label>
              <input
                id="loan-due-date"
                type="date"
                value={dueDateStr}
                onChange={(e) => setDueDateStr(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 type-body glass-flat rounded-[12px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
          </div>
        </form>
      </BottomSheet>

      {/* Custom ConfirmDialog for Delete */}
      <ConfirmDialog
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Delete loan?"
        description="Its payments will be deleted too."
        confirmText="Delete"
        cancelText="Cancel"
        isDestructive
        isLoading={isDeleting}
      />
    </>
  );
};
