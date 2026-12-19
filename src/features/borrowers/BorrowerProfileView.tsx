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
      toast.error('Add a name');
      return;
    }

    const trimmedPhone = editPhone.trim();
    const normalizedPhone = trimmedPhone ? normalizeStoredPhone(trimmedPhone) : '';
    if (trimmedPhone && !normalizedPhone) {
      toast.error('That phone number looks wrong');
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
      toast.success('Saved');
    } catch (err: any) {
      console.error('[BorrowerProfileView] Update failed:', err);
      toast.error(err.message || "Couldn't update borrower details");
    } finally {
      setIsSaving(false);
    }
  };

  // Quick WhatsApp reminder
  const handleQuickRemind = async () => {
    if (!borrower || isReminding) return;
    const outstanding = stats?.outstandingBalance || 0;
    const formattedOutstanding = formatINR(outstanding);
    const message = `Hi ${borrower.name.trim().split(/\s+/)[0]}, quick reminder that ${formattedOutstanding} is still pending between us. Send it whenever you can. Thanks!`;

    try {
      setIsReminding(true);
      await sendWhatsAppMessage({
        phone: borrower.phone,
        message,
        successToast: `Opening WhatsApp reminder for ${borrower.name}`,
        fallbackToast: "WhatsApp isn't installed, so the message was copied",
        noPhoneToast: 'Message copied',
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
        <Skeleton className="w-full h-24 rounded-[24px]" />
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-20 rounded-[16px]" />
          <Skeleton className="h-20 rounded-[16px]" />
          <Skeleton className="h-20 rounded-[16px]" />
        </div>
        <Skeleton className="w-full h-48 rounded-[16px]" />
      </div>
    );
  }

  if (error || !borrower) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<AlertCircle className="w-10 h-10 text-destructive" />}
          title="Person not found"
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
      label: 'Often late',
    },
  }[grade];

  return (
    <div className="flex flex-col gap-5 pb-6 text-foreground">
      {/* 1. Header with Avatar, Details & Quick Remind */}
      <div className="flex flex-col gap-3 p-4 rounded-[24px] border border-border bg-card shadow-sm">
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
              aria-label="Edit borrower"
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
          <div className="p-2.5 rounded-[16px] bg-secondary/50 text-xs text-muted-foreground italic border border-border/50">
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
              Remind ({formatINR(stats.outstandingBalance, { showDecimals: false })})
            </Button>
          ) : (
            <div className="w-full py-2.5 px-3 rounded-[16px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 flex items-center justify-center gap-2 text-xs font-medium">
              <CheckCircle2 className="w-4 h-4" />
              <span>All settled</span>
            </div>
          )}
        </div>
      </div>

      {/* Inline Edit Form Drawer */}
      {isEditing && (
        <div className="p-4 rounded-[24px] border border-primary/30 bg-primary/5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-primary uppercase">
              Edit details
            </span>
            <button
              onClick={() => setIsEditing(false)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
          </div>

          <Input
            label="Full name"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            placeholder="Borrower name"
          />

          <Input
            label="Phone"
            value={editPhone}
            onChange={(e) => setEditPhone(e.target.value)}
            placeholder="10-digit mobile number"
            prefixIcon={<Phone className="w-4 h-4 text-muted-foreground" />}
          />

          <Input
            label="Email (optional)"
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
              placeholder="Anything to remember"
              rows={2}
              className="w-full rounded-[16px] border border-input bg-background p-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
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
              Save changes
            </Button>
          </div>
        </div>
      )}

      {/* 2. Reliability Score Badge & Metric Chips */}
      <div className="p-4 rounded-[24px] glass-flat flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle size={20} className="text-primary" />
            <span className="font-semibold text-sm text-foreground">
              Pays back
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowFormulaInfo(!showFormulaInfo)}
            className="min-h-[44px] min-w-[44px] px-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors inline-flex items-center justify-center gap-1 text-xs"
            aria-label="How this score works"
          >
            <HelpCircle className="w-4 h-4" />
            <span className="text-[12px] underline">How?</span>
          </button>
        </div>

        {/* Score Display Card */}
        <div className="flex items-center justify-between p-3.5 rounded-[20px] bg-[var(--accent-subtle)]">
          <div className="flex items-center gap-3">
            <div
              className={`px-1 py-1.5 font-bold type-title flex items-baseline gap-1 text-foreground`}
            >
              <span>{score}</span>
              <span className="type-caption font-medium text-muted-foreground">/100</span>
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-foreground">
                {scoreColors.label}
              </span>
              <span className="text-xs text-muted-foreground">
                {score >= 80
                  ? 'Pays back on time'
                  : score >= 50
                  ? 'Sometimes pays late'
                  : 'Has late or unpaid loans'}
              </span>
            </div>
          </div>
        </div>

        {/* Formula Explainer Info Tooltip Box */}
        {showFormulaInfo && (
          <div className="p-3.5 rounded-[16px] border border-primary/25 bg-primary/5 text-xs flex flex-col gap-2">
            <div className="flex items-center justify-between font-semibold text-foreground">
              <span>How this score works</span>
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
                • <strong>Starts at</strong> 100 points
              </div>
              <div>
                • <strong>Paid on time</strong> +5 points per loan settled on/before due date
              </div>
              <div>
                • <strong>Each day late</strong> -10 points per overdue day
              </div>
              <div>
                • <strong>Still overdue</strong> -15 points per active overdue loan
              </div>
              <div>• Never goes below 0 or above 100</div>
            </div>

            {breakdown && (
              <div className="mt-1 pt-2 border-t border-border/60 text-[12px] flex flex-col gap-1 text-foreground">
                <span className="font-semibold text-muted-foreground text-[12px]">
                  For {borrower.name}
                </span>
                <div className="flex justify-between">
                  <span>Starts at</span>
                  <span className="font-mono">100 pts</span>
                </div>
                {breakdown.onTimeSettlementBonus > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>
                      Paid on time ({breakdown.onTimeSettlementsCount})
                    </span>
                    <span className="font-mono">+{breakdown.onTimeSettlementBonus} pts</span>
                  </div>
                )}
                {breakdown.overdueDaysPenalty > 0 && (
                  <div className="flex justify-between text-rose-600 dark:text-rose-400">
                    <span>
                      Days late ({breakdown.totalOverdueDays})
                    </span>
                    <span className="font-mono">-{breakdown.overdueDaysPenalty} pts</span>
                  </div>
                )}
                {breakdown.unpaidOverduePenalty > 0 && (
                  <div className="flex justify-between text-rose-600 dark:text-rose-400">
                    <span>
                      Still overdue ({breakdown.unpaidOverdueLoansCount})
                    </span>
                    <span className="font-mono">-{breakdown.unpaidOverduePenalty} pts</span>
                  </div>
                )}
                <div className="flex justify-between font-bold pt-1 border-t border-border/40">
                  <span>Score</span>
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
            {stats?.onTimePercentage ?? 100}% on time
          </Chip>

          <Chip
            variant="default"
            className="bg-card"
            icon={<Clock className="w-3.5 h-3.5 text-[var(--accent)]" />}
          >
            {stats?.averageDaysToRepay !== null && stats?.averageDaysToRepay !== undefined
              ? `Pays in ~${stats.averageDaysToRepay} ${stats.averageDaysToRepay === 1 ? 'day' : 'days'}`
              : 'No repayments yet'}
          </Chip>

          <Chip variant="default" className="bg-card">
            {breakdown?.activeLoansCount ?? 0} open
          </Chip>

          <Chip variant="default" className="bg-card">
            {breakdown?.settledLoansCount ?? 0} settled
          </Chip>
        </div>
      </div>

      {/* 3. Financial summary */}
      <div className="glass-flat rounded-[24px] grid grid-cols-3 divide-x divide-[var(--glass-border)]">
        <div className="px-3 py-4 min-w-0 text-center">
          <div className="type-subhead font-semibold font-tabular text-foreground truncate">{formatINR(stats?.totalLent || 0, { showDecimals: false })}</div>
          <div className="type-caption text-muted-foreground mt-0.5">Lent</div>
        </div>
        <div className="px-3 py-4 min-w-0 text-center">
          <div className="type-subhead font-semibold font-tabular text-foreground truncate">{formatINR(stats?.totalReturned || 0, { showDecimals: false })}</div>
          <div className="type-caption text-muted-foreground mt-0.5">Returned</div>
        </div>
        <div className="px-3 py-4 min-w-0 text-center">
          <div className="type-subhead font-semibold font-tabular text-foreground truncate">{formatINR(stats?.outstandingBalance || 0, { showDecimals: false })}</div>
          <div className="type-caption text-muted-foreground mt-0.5">Owed</div>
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
        <span>Make a statement</span>
      </Button>

      {/* 5. Unified Chronological Timeline */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-semibold text-muted-foreground">
            Chronological Timeline ({timeline.length})
          </h3>
          <span className="text-[12px] text-muted-foreground">Newest first</span>
        </div>

        {timeline.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-border rounded-[24px] bg-card/40 flex flex-col items-center gap-2">
            <Calendar className="w-8 h-8 text-muted-foreground/60" />
            <span className="text-sm font-medium text-foreground">
              No transactions recorded
            </span>
            <span className="text-xs text-muted-foreground">
              Loans and repayments will show up here.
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
                      isLoan ? 'bg-[var(--accent)]' : 'bg-emerald-500'
                    }`}
                  />

                  {/* Event Content Card */}
                  <div className="p-3.5 rounded-[16px] border border-border bg-card shadow-xs flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isLoan
                            ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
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
                            ? 'text-[var(--accent)]'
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
