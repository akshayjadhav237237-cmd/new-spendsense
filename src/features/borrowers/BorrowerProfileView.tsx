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

import React, { useRef, useState } from 'react';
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
import { formatFitShort, formatINR } from '../../core/format/currency';
import { useMoneyText } from '../../core/privacy';
import { Money } from '../../ui/Money';
import {
  normalizeStoredPhone,
  sendWhatsAppMessage,
} from '../lend/reminders';
import { useBorrowerProfile } from './useBorrowerProfile';
import { BorrowerStatementSheet } from './BorrowerStatementSheet';
import type { BorrowerProfileViewProps } from './types';
import { logError } from '@/core/logging';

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
  const savingRef = useRef(false);
  const money = useMoneyText();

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

    if (savingRef.current) return;
    savingRef.current = true;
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
      void logError('APP', err, { where: 'BorrowerProfileView.handleSaveEdit' });
      toast.error(err.message || "Couldn't update borrower details");
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // Quick WhatsApp reminder
  const handleQuickRemind = async () => {
    if (!borrower || isReminding) return;
    const outstanding = stats?.outstandingBalance || 0;
    const formattedOutstanding = formatINR(outstanding);
    const message = `Hi ${borrower.name.trim().split(/\s+/)[0]}, quick reminder that ${formattedOutstanding} is still pending between us. Send it whenever you can. Thanks.`;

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
      return;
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
          icon={<AlertCircle className="w-10 h-10 text-[var(--semantic-expense-fg)]" />}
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

  const score = stats?.reliabilityScore ?? null;
  const grade = stats?.reliabilityGrade ?? null;
  const breakdown = stats?.reliabilityBreakdown;
  const youOwe = stats?.youOwe ?? 0;
  const hasLent = (stats?.totalLent ?? 0) > 0;

  // Grade color tokens
  const scoreColors = grade
    ? {
        excellent: {
          badge: 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success-fg)] border-[var(--semantic-success-border)]',
          label: 'Excellent',
        },
        fair: {
          badge: 'bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning-fg)] border-[var(--semantic-warning-border)]',
          label: 'Fair',
        },
        poor: {
          badge: 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense-fg)] border-[var(--semantic-expense-border)]',
          label: 'Often late',
        },
      }[grade]
    : null;

  return (
    <div className="flex flex-col gap-5 pb-6 text-[var(--text-primary)]">
      {/* 1. Header with Avatar, Details & Quick Remind */}
      <div className="flex flex-col gap-3 p-4 rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={borrower.name} size="xl" className="shadow-sm" />
            <div className="flex flex-col min-w-0">
              <h2 className="type-title !font-bold truncate text-[var(--text-primary)]">
                {borrower.name}
              </h2>
              {borrower.phone ? (
                <a
                  href={`tel:${borrower.phone.replace(/[^\d+]/g, '')}`}
                  className="inline-flex items-center gap-1.5 type-caption text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors min-h-[44px] py-1"
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  <span>{borrower.phone}</span>
                </a>
              ) : (
                <span className="type-caption text-[var(--text-secondary)]">No phone recorded</span>
              )}
              {borrower.email && (
                <div className="flex items-center gap-1.5 type-caption text-[var(--text-secondary)] py-0.5">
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
              <Edit2 className="w-4 h-4 text-[var(--text-secondary)]" />
            </IconButton>
          </div>
        </div>

        {borrower.notes && !isEditing && (
          <div className="p-2.5 rounded-[16px] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] type-caption text-[var(--text-secondary)] italic border border-[var(--border-subtle)]">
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
              Remind ({money(stats.outstandingBalance, { showDecimals: !Number.isInteger(stats.outstandingBalance) })})
            </Button>
          ) : !hasLent || youOwe > 0 ? null : (
            <div className="w-full py-2.5 px-3 rounded-[16px] bg-[var(--semantic-success-subtle)] text-[var(--semantic-success-fg)] border border-[var(--semantic-success-border)] flex items-center justify-center gap-2 type-caption !font-medium">
              <CheckCircle2 className="w-4 h-4" />
              <span>All settled</span>
            </div>
          )}
        </div>
        {youOwe > 0 && (
          <p className="type-footnote text-center text-[var(--text-secondary)]">
            You owe them <Money amount={youOwe} showDecimals={!Number.isInteger(youOwe)} />
          </p>
        )}
      </div>

      {/* Inline Edit Form Drawer */}
      {isEditing && (
        <div className="p-4 rounded-[24px] border border-[color:color-mix(in_oklab,var(--accent)_30%,transparent)] bg-[color-mix(in_oklab,var(--accent)_5%,transparent)] flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="type-caption !font-semibold text-[var(--accent)] uppercase">
              Edit details
            </span>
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
            prefixIcon={<Phone className="w-4 h-4 text-[var(--text-secondary)]" />}
          />

          <Input
            label="Email (optional)"
            type="email"
            value={editEmail}
            onChange={(e) => setEditEmail(e.target.value)}
            placeholder="name@example.com"
            prefixIcon={<Mail className="w-4 h-4 text-[var(--text-secondary)]" />}
          />

          <div className="flex flex-col gap-1.5">
            <label htmlFor="borrower-notes" className="type-caption !font-medium text-[var(--text-primary)]">Notes</label>
            <textarea
              id="borrower-notes"
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Anything to remember"
              rows={2}
              className="w-full rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-base)] p-3 type-footnote text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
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
            <CheckCircle size={20} className="text-[var(--accent)]" />
            <span className="!font-semibold type-footnote text-[var(--text-primary)]">
              Pays back
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowFormulaInfo(!showFormulaInfo)}
            className="min-h-[44px] min-w-[44px] px-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)] transition-colors inline-flex items-center justify-center gap-1 type-caption"
            aria-label="How this score works"
          >
            <HelpCircle className="w-4 h-4" />
            <span className="type-caption underline">How?</span>
          </button>
        </div>

        {/* Score Display Card */}
        <div className="flex items-center justify-between p-3.5 rounded-[20px] bg-[var(--accent-subtle)]">
          <div className="flex items-center gap-3">
            <div
              className={`px-1 py-1.5 font-bold type-title flex items-baseline gap-1 text-[var(--text-primary)]`}
            >
              <span>{score !== null ? score : '—'}</span>
              {score !== null && (
                <span className="type-caption font-medium text-[var(--text-secondary)]">/100</span>
              )}
            </div>
            <div className="flex flex-col">
              <span className="type-footnote !font-semibold text-[var(--text-primary)]">
                {scoreColors ? scoreColors.label : 'No score yet'}
              </span>
              <span className="type-caption text-[var(--text-secondary)]">
                {score === null
                  ? 'Shows after a loan is settled or overdue'
                  : score >= 80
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
          <div className="p-3.5 rounded-[16px] border border-[color:color-mix(in_oklab,var(--accent)_25%,transparent)] bg-[color-mix(in_oklab,var(--accent)_5%,transparent)] type-caption flex flex-col gap-2">
            <div className="flex items-center justify-between font-semibold text-[var(--text-primary)]">
              <span>How this score works</span>
              <button
                type="button"
                aria-label="Close formula info"
                onClick={() => setShowFormulaInfo(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="text-[var(--text-secondary)] leading-relaxed flex flex-col gap-1">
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
              <div className="mt-1 pt-2 border-t border-[var(--border-subtle)] type-caption flex flex-col gap-1 text-[var(--text-primary)]">
                <span className="!font-semibold text-[var(--text-secondary)] type-caption">
                  For {borrower.name}
                </span>
                <div className="flex justify-between">
                  <span>Starts at</span>
                  <span className="font-tabular">100 pts</span>
                </div>
                {breakdown.onTimeSettlementBonus > 0 && (
                  <div className="flex justify-between text-[var(--semantic-success-fg)]">
                    <span>
                      Paid on time ({breakdown.onTimeSettlementsCount})
                    </span>
                    <span className="font-tabular">+{breakdown.onTimeSettlementBonus} pts</span>
                  </div>
                )}
                {breakdown.overdueDaysPenalty > 0 && (
                  <div className="flex justify-between text-[var(--semantic-expense-fg)]">
                    <span>
                      Days late ({breakdown.totalOverdueDays})
                    </span>
                    <span className="font-tabular">-{breakdown.overdueDaysPenalty} pts</span>
                  </div>
                )}
                {breakdown.unpaidOverduePenalty > 0 && (
                  <div className="flex justify-between text-[var(--semantic-expense-fg)]">
                    <span>
                      Still overdue ({breakdown.unpaidOverdueLoansCount})
                    </span>
                    <span className="font-tabular">-{breakdown.unpaidOverduePenalty} pts</span>
                  </div>
                )}
                <div className="flex justify-between font-bold pt-1 border-t border-[var(--border-subtle)]">
                  <span>Score</span>
                  <span className="font-tabular">{score !== null ? `${score}/100` : 'No score yet'}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Metric Chips Row */}
        <div className="flex flex-wrap gap-2 pt-1">
          <Chip
            variant="default"
            className="bg-[var(--bg-surface)]"
            icon={<CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success-fg)]" />}
          >
            {stats?.onTimePercentage !== null && stats?.onTimePercentage !== undefined
              ? `${stats.onTimePercentage}% on time`
              : '—'}
          </Chip>

          <Chip
            variant="default"
            className="bg-[var(--bg-surface)]"
            icon={<Clock className="w-3.5 h-3.5 text-[var(--accent)]" />}
          >
            {stats?.averageDaysToRepay !== null && stats?.averageDaysToRepay !== undefined
              ? `Pays in ~${stats.averageDaysToRepay} ${stats.averageDaysToRepay === 1 ? 'day' : 'days'}`
              : 'No repayments yet'}
          </Chip>

          <Chip variant="default" className="bg-[var(--bg-surface)]">
            {breakdown?.activeLoansCount ?? 0} open
          </Chip>

          <Chip variant="default" className="bg-[var(--bg-surface)]">
            {breakdown?.settledLoansCount ?? 0} settled
          </Chip>
        </div>
      </div>

      {/* 3. Financial summary */}
      <div className="glass-flat rounded-[24px] grid grid-cols-3 divide-x divide-[var(--border-subtle)]">
        <div className="px-3 py-4 min-w-0 text-center">
          <div className="type-subhead font-semibold font-tabular text-[var(--text-primary)] truncate"><Money amount={stats?.totalLent || 0} formatter={formatFitShort} /></div>
          <div className="type-caption text-[var(--text-secondary)] mt-0.5">Lent</div>
        </div>
        <div className="px-3 py-4 min-w-0 text-center">
          <div className="type-subhead font-semibold font-tabular text-[var(--text-primary)] truncate"><Money amount={stats?.totalReturned || 0} formatter={formatFitShort} /></div>
          <div className="type-caption text-[var(--text-secondary)] mt-0.5">Returned</div>
        </div>
        <div className="px-3 py-4 min-w-0 text-center">
          <div className="type-subhead font-semibold font-tabular text-[var(--text-primary)] truncate"><Money amount={stats?.outstandingBalance || 0} formatter={formatFitShort} /></div>
          <div className="type-caption text-[var(--text-secondary)] mt-0.5">Owed</div>
        </div>
      </div>

      {/* 4. Generate Statement Button */}
      <Button
        variant="outline"
        size="md"
        fullWidth
        onClick={handleOpenStatement}
        disabled={!hasLent}
        className="min-h-[44px] justify-between border-[color:color-mix(in_oklab,var(--accent)_30%,transparent)] hover:opacity-90 text-[var(--text-primary)]"
        leftIcon={<FileText className="w-4 h-4 text-[var(--accent)]" />}
        rightIcon={<ExternalLink className="w-4 h-4 text-[var(--text-secondary)]" />}
      >
        <span>{hasLent ? 'Make a statement' : 'No statement: you never lent them money'}</span>
      </Button>

      {/* 5. Unified Chronological Timeline */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="type-caption !font-semibold text-[var(--text-secondary)]">
            Timeline ({timeline.length})
          </h3>
          <span className="type-caption text-[var(--text-secondary)]">Newest first</span>
        </div>

        {timeline.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-[var(--border-subtle)] rounded-[24px] bg-[var(--bg-glass)] flex flex-col items-center gap-2">
            <Calendar className="w-8 h-8 text-[var(--text-tertiary)]" />
            <span className="type-footnote !font-medium text-[var(--text-primary)]">
              No history yet
            </span>
            <span className="type-caption text-[var(--text-secondary)]">
              Loans and repayments will show up here.
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {timeline.map((event) => {
              const isLoan = event.type === 'loan';
              return (
                <div key={event.id} className="flex flex-col gap-1 group">
                  {/* Event Content Card */}
                  <div className="p-3.5 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isLoan
                            ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
                            : 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success-fg)]'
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
                          <span className="type-caption !font-semibold text-[var(--text-primary)]">
                            {isLoan ? 'Lent' : 'Paid back'}
                          </span>
                          {isLoan && event.dueDate && (
                            <span className="type-caption text-[var(--text-secondary)]">
                              Due: {formatIndianDate(event.dueDate, 'short')}
                            </span>
                          )}
                        </div>
                        <span className="type-caption text-[var(--text-secondary)]">
                          {formatIndianDate(event.date, 'medium')}
                        </span>
                        {event.note && (
                          <span className="type-caption text-[var(--text-secondary)] mt-0.5 truncate">
                            {event.note}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end shrink-0">
                      <span
                        className={`type-footnote !font-bold ${
                          isLoan
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--semantic-success-fg)]'
                        }`}
                      >
                        <Money amount={event.amount} showDecimals prefix={isLoan ? '+' : '-'} />
                      </span>
                      <span className="type-caption text-[var(--text-secondary)] mt-0.5">
                        Bal: <Money amount={event.remainingBalance} showDecimals />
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
