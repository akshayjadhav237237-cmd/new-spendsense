/**
 * SpendSense v2 - BorrowerProfileView
 *
 * Full borrower profile view featuring:
 * - Deterministic avatar with hash-colored initials
 * - Quick WhatsApp reminder trigger
 * - Reliability score badge (Green >=80, Yellow 50-79, Red <50) with formula breakdown tooltip
 * - Financial stat cards: Total Lent, Returned, Outstanding
 * - Editable borrower details (phone, email, notes)
 * - Unified chronological timeline with running balances
 * - Statement generation integration
 */

import React, { useState } from 'react';
import {
  Phone,
  Mail,
  FileText,
  Bell,
  Edit2,
  Check,
  X,
  CheckCircle,
  Clock,
  ArrowUpRight,
  ArrowDownLeft,
  Calendar,
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  ExternalLink,
} from '@/ui/icons';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/button';
import { IconButton } from '../../ui/IconButton';
import { Chip } from '../../ui/Chip';
import { Input } from '../../ui/Input';
import { Skeleton } from '../../ui/Skeleton';
import { EmptyState } from '../../ui/EmptyState';
import { toast } from '../../ui/useToast';
import { formatIndianDate } from '../../core/format/date';
import { formatINR } from '../../core/format/currency';
import {
  normalizeStoredPhone,
  sendWhatsAppMessage,
} from '../lend/reminders';
import { useBorrowerProfile } from './useBorrowerProfile';
import { BorrowerStatementSheet } from './BorrowerStatementSheet';
import type { BorrowerProfileViewProps } from './types';

export const BorrowerProfileView: React.FC<BorrowerProfileViewProps> = ({
  borrowerId,
  borrowerName,
  onClose,
  onGenerateStatement,
}) => {
  const {
    borrower,
    stats,
    timeline,
    statement,
    loading,
    error,
    updateBorrower,
  } = useBorrowerProfile(borrowerId, borrowerName);

  // UI state
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [showFormulaInfo, setShowFormulaInfo] = useState<boolean>(false);
  const [showStatementSheet, setShowStatementSheet] = useState<boolean>(false);

  // Edit form state
  const [editName, setEditName] = useState<string>('');
  const [editPhone, setEditPhone] = useState<string>('');
  const [editEmail, setEditEmail] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isReminding, setIsReminding] = useState<boolean>(false);

  const startEditing = () => {
    if (!borrower) return;
    setEditName(borrower.name);
    setEditPhone(borrower.phone || '');
    setEditEmail(borrower.email || '');
    setEditNotes(borrower.notes || '');
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!editName.trim()) {
      toast.error('Borrower name cannot be empty');
      return;
    }

    const trimmedPhone = editPhone.trim();
    const normalizedPhone = trimmedPhone ? normalizeStoredPhone(trimmedPhone) : '';
    if (trimmedPhone && !normalizedPhone) {
      toast.error('Please enter a valid phone number');
      return;
    }

    try {
      setIsSaving(true);
      await updateBorrower({
        name: editName.trim(),
        phone: normalizedPhone || null,
        email: editEmail.trim() || null,
        notes: editNotes.trim() || null,
      });
      setIsEditing(false);
      toast.success('Borrower details updated successfully');
    } catch (err: any) {
      console.error('[BorrowerProfileView] Update failed:', err);
      toast.error(err.message || 'Failed to update borrower details');
    } finally {
      setIsSaving(false);
    }
  };

  // Quick WhatsApp reminder
  const handleQuickRemind = async () => {
    if (!borrower || isReminding) return;
    const outstanding = stats?.outstandingBalance || 0;
    const formattedOutstanding = formatINR(outstanding);
    const message = `Hi ${borrower.name}, friendly reminder about the outstanding balance of ${formattedOutstanding} with SpendSense. Please settle when convenient!`;

    try {
      setIsReminding(true);
      await sendWhatsAppMessage({
        phone: borrower.phone,
        message,
        successToast: `Opening WhatsApp reminder for ${borrower.name}`,
        fallbackToast: 'WhatsApp unavailable — reminder message copied to clipboard!',
        noPhoneToast: 'Reminder message copied to clipboard!',
      });
    } finally {
      setIsReminding(false);
    }
  };

  const handleOpenStatement = () => {
    if (statement && onGenerateStatement) {
      onGenerateStatement(statement);
    }
    setShowStatementSheet(true);
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-5 p-4 animate-pulse">
        <div className="flex items-center gap-4">
          <Skeleton className="w-16 h-16 rounded-full" />
          <div className="flex flex-col gap-2 flex-1">
            <Skeleton className="w-48 h-6 rounded-md" />
            <Skeleton className="w-32 h-4 rounded-md" />
          </div>
        </div>
        <Skeleton className="w-full h-24 rounded-2xl" />
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </div>
        <Skeleton className="w-full h-48 rounded-xl" />
      </div>
    );
  }

  if (error || !borrower) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<AlertCircle className="w-10 h-10 text-destructive" />}
          title="Borrower Not Found"
          description={error?.message || "Could not retrieve the requested borrower's profile."}
          action={
            onClose
              ? {
                  label: 'Close',
                  onClick: onClose,
                  variant: 'outline',
                }
              : undefined
          }
        />
      </div>
    );
  }

  const score = stats?.reliabilityScore ?? 100;
  const grade = stats?.reliabilityGrade ?? 'excellent';
  const breakdown = stats?.reliabilityBreakdown;

  // Grade color tokens
  const scoreColors = {
    excellent: {
      badge: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30',
      label: 'Excellent',
    },
    fair: {
      badge: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
      label: 'Fair',
    },
    poor: {
      badge: 'bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/30',
      label: 'At Risk',
    },
  }[grade];

  return (
    <div className="flex flex-col gap-5 pb-6 text-foreground">
      {/* 1. Header with Avatar, Details & Quick Remind */}
      <div className="flex flex-col gap-3 p-4 rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={borrower.name} size="xl" className="shadow-sm" />
            <div className="flex flex-col min-w-0">
              <h2 className="text-xl font-bold truncate text-foreground">
                {borrower.name}
              </h2>
              {borrower.phone ? (
                <a
                  href={`tel:${borrower.phone.replace(/[^\d+]/g, '')}`}
                  className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors min-h-[44px] py-1"
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  <span>{borrower.phone}</span>
                </a>
              ) : (
                <span className="text-xs text-muted-foreground">No phone recorded</span>
              )}
              {borrower.email && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground py-0.5">
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{borrower.email}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1">
            <IconButton
              aria-label="Edit Borrower"
              variant="ghost"
              size="md"
              onClick={() => (isEditing ? setIsEditing(false) : startEditing())}
              className="min-h-[44px] min-w-[44px]"
            >
              <Edit2 className="w-4 h-4 text-muted-foreground" />
            </IconButton>
          </div>
        </div>

        {borrower.notes && !isEditing && (
          <div className="p-2.5 rounded-xl bg-secondary/50 text-xs text-muted-foreground italic border border-border/50">
            "{borrower.notes}"
          </div>
        )}

        {/* Quick Action: Remind Button */}
        <div className="pt-2 flex items-center gap-2">
          {stats && stats.outstandingBalance > 0 ? (
            <Button
              variant="primary"
              size="md"
              fullWidth
              onClick={handleQuickRemind}
              disabled={isReminding}
              isLoading={isReminding}
              className="min-h-[44px]"
              leftIcon={<Bell className="w-4 h-4" />}
            >
              Remind Borrower ({formatINR(stats.outstandingBalance)})
            </Button>
          ) : (
            <div className="w-full py-2.5 px-3 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 flex items-center justify-center gap-2 text-xs font-medium">
              <CheckCircle2 className="w-4 h-4" />
              <span>All loans settled • No outstanding balance</span>
            </div>
          )}
        </div>
      </div>

      {/* Inline Edit Form Drawer */}
      {isEditing && (
        <div className="p-4 rounded-2xl border border-primary/30 bg-primary/5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-primary uppercase">
              Edit Borrower Details
            </span>
            <button
              onClick={() => setIsEditing(false)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
          </div>

          <Input
            label="Full Name"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            placeholder="Borrower name"
          />

          <Input
            label="Phone (WhatsApp)"
            value={editPhone}
            onChange={(e) => setEditPhone(e.target.value)}
            placeholder="10-digit mobile number"
            prefixIcon={<Phone className="w-4 h-4 text-muted-foreground" />}
          />

          <Input
            label="Email Address (Optional)"
            type="email"
            value={editEmail}
            onChange={(e) => setEditEmail(e.target.value)}
            placeholder="name@example.com"
            prefixIcon={<Mail className="w-4 h-4 text-muted-foreground" />}
          />

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">Notes</label>
            <textarea
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="e.g. Colleague, reliable, prefer UPI"
              rows={2}
              className="w-full rounded-xl border border-input bg-background p-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="flex gap-2 pt-1">
            <Button
              variant="outline"
              size="md"
              onClick={() => setIsEditing(false)}
              className="flex-1 min-h-[44px]"
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              isLoading={isSaving}
              onClick={handleSaveEdit}
              className="flex-1 min-h-[44px]"
              leftIcon={<Check className="w-4 h-4" />}
            >
              Save Changes
            </Button>
          </div>
        </div>
      )}

      {/* 2. Reliability Score Badge & Metric Chips */}
      <div className="p-4 rounded-2xl border border-border bg-card shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle size={20} className="text-primary" />
            <span className="font-semibold text-sm text-foreground">
              Borrower Reliability
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowFormulaInfo(!showFormulaInfo)}
            className="min-h-[44px] min-w-[44px] px-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors inline-flex items-center justify-center gap-1 text-xs"
            aria-label="Score calculation formula info"
          >
            <HelpCircle className="w-4 h-4" />
            <span className="text-[12px] underline">Formula</span>
          </button>
        </div>

        {/* Score Display Card */}
        <div className="flex items-center justify-between p-3.5 rounded-xl border border-border bg-secondary/20">
          <div className="flex items-center gap-3">
            <div
              className={`px-3 py-1.5 rounded-xl border font-bold text-xl flex items-center gap-1.5 ${scoreColors.badge}`}
            >
              <span>{score}</span>
              <span className="text-xs font-medium opacity-95">/100</span>
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-foreground">
                {scoreColors.label} Credit Profile
              </span>
              <span className="text-xs text-muted-foreground">
                {score >= 80
                  ? 'Consistent on-time repayments'
                  : score >= 50
                  ? 'Moderate repayment delays observed'
                  : 'High delay / unpaid loans detected'}
              </span>
            </div>
          </div>
        </div>

        {/* Formula Explainer Info Tooltip Box */}
        {showFormulaInfo && (
          <div className="p-3.5 rounded-xl border border-primary/25 bg-primary/5 text-xs flex flex-col gap-2">
            <div className="flex items-center justify-between font-semibold text-foreground">
              <span>Deterministic Reliability Formula</span>
              <button
                type="button"
                aria-label="Close formula info"
                onClick={() => setShowFormulaInfo(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="text-muted-foreground leading-relaxed flex flex-col gap-1">
              <div>
                • <strong>Base Score:</strong> Starts at 100 points
              </div>
              <div>
                • <strong>On-Time Settlement:</strong> +5 points per loan settled on/before due date
              </div>
              <div>
                • <strong>Overdue Days:</strong> -10 points per overdue day
              </div>
              <div>
                • <strong>Unpaid Overdue Loan:</strong> -15 points per active overdue loan
              </div>
              <div>• Clamped strictly between 0 and 100 points</div>
            </div>

            {breakdown && (
              <div className="mt-1 pt-2 border-t border-border/60 text-[12px] flex flex-col gap-1 text-foreground">
                <span className="font-semibold text-muted-foreground uppercase text-[12px]">
                  Breakdown for {borrower.name}:
                </span>
                <div className="flex justify-between">
                  <span>Base Score:</span>
                  <span className="font-mono">100 pts</span>
                </div>
                {breakdown.onTimeSettlementBonus > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>
                      On-Time Settlements ({breakdown.onTimeSettlementsCount}):
                    </span>
                    <span className="font-mono">+{breakdown.onTimeSettlementBonus} pts</span>
                  </div>
                )}
                {breakdown.overdueDaysPenalty > 0 && (
                  <div className="flex justify-between text-rose-600 dark:text-rose-400">
                    <span>
                      Overdue Days ({breakdown.totalOverdueDays} days):
                    </span>
                    <span className="font-mono">-{breakdown.overdueDaysPenalty} pts</span>
                  </div>
                )}
                {breakdown.unpaidOverduePenalty > 0 && (
                  <div className="flex justify-between text-rose-600 dark:text-rose-400">
                    <span>
                      Unpaid Overdue Loans ({breakdown.unpaidOverdueLoansCount}):
                    </span>
                    <span className="font-mono">-{breakdown.unpaidOverduePenalty} pts</span>
                  </div>
                )}
                <div className="flex justify-between font-bold pt-1 border-t border-border/40">
                  <span>Final Clamped Score:</span>
                  <span className="font-mono">{score}/100</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Metric Chips Row */}
        <div className="flex flex-wrap gap-2 pt-1">
          <Chip
            variant="default"
            className="bg-card"
            icon={<CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
          >
            On-Time: {stats?.onTimePercentage ?? 100}%
          </Chip>

          <Chip
            variant="default"
            className="bg-card"
            icon={<Clock className="w-3.5 h-3.5 text-blue-500" />}
          >
            Avg Repay:{' '}
            {stats?.averageDaysToRepay !== null && stats?.averageDaysToRepay !== undefined
              ? `${stats.averageDaysToRepay}d`
              : 'N/A'}
          </Chip>

          <Chip variant="default" className="bg-card">
            Active: {breakdown?.activeLoansCount ?? 0}
          </Chip>

          <Chip variant="default" className="bg-card">
            Settled: {breakdown?.settledLoansCount ?? 0}
          </Chip>
        </div>
      </div>

      {/* 3. Financial Stat Cards */}
      <div className="grid grid-cols-3 gap-2.5">
        {/* Total Lent */}
        <div className="p-3.5 rounded-2xl border border-border bg-card flex flex-col gap-1 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ArrowUpRight className="w-3.5 h-3.5 text-blue-500" />
            <span className="truncate">Total Lent</span>
          </div>
          <div className="text-base font-bold text-foreground">
            {formatINR(stats?.totalLent || 0)}
          </div>
        </div>

        {/* Total Returned */}
        <div className="p-3.5 rounded-2xl border border-border bg-card flex flex-col gap-1 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            <span className="truncate">Returned</span>
          </div>
          <div className="text-base font-bold text-emerald-700 dark:text-emerald-400">
            {formatINR(stats?.totalReturned || 0)}
          </div>
        </div>

        {/* Outstanding Balance */}
        <div className="p-3.5 rounded-2xl border border-border bg-card flex flex-col gap-1 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
            <span className="truncate">Outstanding</span>
          </div>
          <div
            className={`text-base font-bold ${
              (stats?.outstandingBalance || 0) > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatINR(stats?.outstandingBalance || 0)}
          </div>
        </div>
      </div>

      {/* 4. Generate Statement Button */}
      <Button
        variant="outline"
        size="md"
        fullWidth
        onClick={handleOpenStatement}
        className="min-h-[44px] justify-between border-primary/30 hover:bg-primary/5 text-foreground"
        leftIcon={<FileText className="w-4 h-4 text-primary" />}
        rightIcon={<ExternalLink className="w-4 h-4 text-muted-foreground" />}
      >
        <span>Generate Statement & Ledger</span>
      </Button>

      {/* 5. Unified Chronological Timeline */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Chronological Timeline ({timeline.length})
          </h3>
          <span className="text-[12px] text-muted-foreground">Newest first</span>
        </div>

        {timeline.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-border rounded-2xl bg-card/40 flex flex-col items-center gap-2">
            <Calendar className="w-8 h-8 text-muted-foreground/60" />
            <span className="text-sm font-medium text-foreground">
              No transactions recorded
            </span>
            <span className="text-xs text-muted-foreground">
              Loans and installment payments for this borrower will appear here.
            </span>
          </div>
        ) : (
          <div className="relative pl-6 flex flex-col gap-4 border-l-2 border-border/80 ml-3 py-1">
            {timeline.map((event) => {
              const isLoan = event.type === 'loan';
              return (
                <div key={event.id} className="relative flex flex-col gap-1 group">
                  {/* Timeline dot marker */}
                  <div
                    className={`absolute -left-[31px] top-1 w-4 h-4 rounded-full border-2 border-background flex items-center justify-center ${
                      isLoan ? 'bg-blue-500' : 'bg-emerald-500'
                    }`}
                  />

                  {/* Event Content Card */}
                  <div className="p-3.5 rounded-xl border border-border bg-card shadow-xs flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isLoan
                            ? 'bg-blue-500/15 text-blue-700 dark:text-blue-400'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {isLoan ? (
                          <ArrowUpRight className="w-4 h-4" />
                        ) : (
                          <ArrowDownLeft className="w-4 h-4" />
                        )}
                      </div>

                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {isLoan ? 'Loan Given' : 'Payment Received'}
                          </span>
                          {isLoan && event.dueDate && (
                            <span className="text-[12px] text-muted-foreground">
                              Due: {formatIndianDate(event.dueDate, 'short')}
                            </span>
                          )}
                        </div>
                        <span className="text-[12px] text-muted-foreground">
                          {formatIndianDate(event.date, 'medium')}
                        </span>
                        {event.note && (
                          <span className="text-xs text-foreground/80 mt-0.5 truncate">
                            {event.note}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end shrink-0">
                      <span
                        className={`text-sm font-bold ${
                          isLoan
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {isLoan ? '+' : '-'}
                        {formatINR(event.amount)}
                      </span>
                      <span className="text-[12px] text-muted-foreground mt-0.5">
                        Bal: {formatINR(event.remainingBalance)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Statement Sheet Drawer */}
      <BorrowerStatementSheet
        isOpen={showStatementSheet}
        onClose={() => setShowStatementSheet(false)}
        statement={statement}
      />
    </div>
  );
};
