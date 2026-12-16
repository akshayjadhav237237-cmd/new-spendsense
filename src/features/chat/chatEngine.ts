/**
 * SpendSense v2.2.0 - Offline Local AI Engine
 * 100% on-device rule-based financial analysis with zero cloud reliance and zero latency.
 * Reads live financial data from SQLite repositories.
 * Strict copy diet: calm, intelligent, minimalist tone without emojis.
 */

import {
  expensesRepo,
  lendingsRepo,
  goalsRepo,
  settingsRepo,
  isLendingSettled,
} from '../../db';
import { formatINR, formatIndianDate, MONTH_NAMES } from '../../core/format';

export type ChatIntent =
  | 'compare_month'
  | 'top_expense'
  | 'goals'
  | 'lend_owe'
  | 'save_budget'
  | 'summarize'
  | 'fallback';

export const QUICK_SUGGESTIONS = [
  "Summarize this month's spending",
  'How can I save more?',
  "What's my biggest expense?",
  'Compare with last month',
] as const;

/**
 * Detect the financial intent from user query using rule-based keyword matching.
 */
export function detectIntent(query: string): ChatIntent {
  const q = query.toLowerCase().trim();

  // 1. Compare with last month / trends
  if (
    q.includes('compare') ||
    q.includes('last month') ||
    q.includes('previous month') ||
    q.includes('trend') ||
    q.includes('month over month') ||
    q.includes('vs last')
  ) {
    return 'compare_month';
  }

  // 2. Top / biggest / highest expense
  if (
    q.includes('top') ||
    q.includes('biggest') ||
    q.includes('highest') ||
    q.includes('largest') ||
    q.includes('most expensive') ||
    q.includes('max expense')
  ) {
    return 'top_expense';
  }

  // 3. Goals & targets
  if (
    q.includes('goal') ||
    q.includes('goals') ||
    q.includes('target') ||
    q.includes('targets')
  ) {
    return 'goals';
  }

  // 4. Lend / owe / borrow / debts
  if (
    q.includes('lend') ||
    q.includes('lent') ||
    q.includes('owe') ||
    q.includes('owes') ||
    q.includes('borrow') ||
    q.includes('borrowed') ||
    q.includes('borrowing') ||
    q.includes('debt') ||
    q.includes('debts') ||
    q.includes('due')
  ) {
    return 'lend_owe';
  }

  // 5. Save / budget / financial advice
  if (
    q.includes('save') ||
    q.includes('saving') ||
    q.includes('savings') ||
    q.includes('budget') ||
    q.includes('advice') ||
    q.includes('cut down') ||
    q.includes('reduce') ||
    q.includes('recommend')
  ) {
    return 'save_budget';
  }

  // 6. Summarize / spending / overview / category queries
  if (
    q.includes('summar') ||
    q.includes('spending') ||
    q.includes('overview') ||
    q.includes('spend') ||
    q.includes('expense') ||
    q.includes('breakdown') ||
    q.includes('total') ||
    q.includes('this month') ||
    q.includes('food') ||
    q.includes('shopping') ||
    q.includes('transport')
  ) {
    return 'summarize';
  }

  return 'fallback';
}

/**
 * Handle: Summarize / Spending / Overview
 * Calculates total spent this month, breakdown by top categories with percentage.
 */
async function handleSummarize(query: string): Promise<string> {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1; // 1-12
  const monthName = MONTH_NAMES[now.getMonth()];

  const stats = await expensesRepo.getMonthlyStats(currentYear, currentMonth);

  if (stats.total === 0 || stats.count === 0) {
    return `**${monthName} ${currentYear} Spending Overview**\n\nNo expenses recorded for ${monthName} yet.`;
  }

  const daysElapsed = Math.max(1, now.getDate());
  const dailyAvg = Math.round(stats.total / daysElapsed);
  const formattedTotal = formatINR(stats.total, { showDecimals: false });
  const formattedAvg = formatINR(dailyAvg, { showDecimals: false });

  // Check if user asked for a specific category (e.g. food, shopping)
  const q = query.toLowerCase();
  const matchedCategory = stats.byCategory.find((c) =>
    q.includes(c.categoryName.toLowerCase())
  );

  let categorySection = '';
  if (matchedCategory) {
    const catPct = ((matchedCategory.total / stats.total) * 100).toFixed(1);
    categorySection = `**${matchedCategory.categoryName} Focus:**\nSpent **${formatINR(matchedCategory.total, { showDecimals: false })}** across ${matchedCategory.count} transaction${matchedCategory.count === 1 ? '' : 's'} (${catPct}% of total ${monthName} spend).\n\n`;
  }

  const topCategories = stats.byCategory.slice(0, 5);
  const catLines = topCategories
    .map((c) => {
      const pct = ((c.total / stats.total) * 100).toFixed(1);
      return `• **${c.categoryName}**: ${formatINR(c.total, { showDecimals: false })} (${pct}%)`;
    })
    .join('\n');

  return (
    `**${monthName} ${currentYear} Spending Overview**\n\n` +
    `• **Total Spent:** **${formattedTotal}** across ${stats.count} transaction${stats.count === 1 ? '' : 's'}\n` +
    `• **Daily Average:** **${formattedAvg}**/day (${daysElapsed} days elapsed)\n\n` +
    categorySection +
    `**Top Categories:**\n${catLines}`
  );
}

/**
 * Handle: Save / Budget / Advice
 * Checks spend against monthly budget and provides smart savings advice based on highest category.
 */
async function handleSaveBudget(): Promise<string> {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const monthName = MONTH_NAMES[now.getMonth()];

  const [stats, rawBudget] = await Promise.all([
    expensesRepo.getMonthlyStats(currentYear, currentMonth),
    settingsRepo.get('monthly_budget'),
  ]);

  // Default monthly budget if user hasn't set one yet
  const budget = rawBudget ? Math.max(1000, Number(rawBudget)) : 25000;
  const spent = stats.total;
  const remaining = budget - spent;
  const utilPct = Math.round((spent / budget) * 100);

  // Total days in current month
  const totalDaysInMonth = new Date(currentYear, currentMonth, 0).getDate();
  const daysLeft = Math.max(1, totalDaysInMonth - now.getDate());

  let budgetStatus = '';
  if (remaining > 0) {
    const dailyAllowance = Math.round(remaining / daysLeft);
    budgetStatus =
      `• **Monthly Target:** ${formatINR(budget, { showDecimals: false })}\n` +
      `• **Spent:** ${formatINR(spent, { showDecimals: false })} (${utilPct}% utilized)\n` +
      `• **Remaining:** **${formatINR(remaining, { showDecimals: false })}** (${formatINR(dailyAllowance, { showDecimals: false })}/day for ${daysLeft} days in ${monthName})`;
  } else {
    budgetStatus =
      `• **Monthly Target:** ${formatINR(budget, { showDecimals: false })}\n` +
      `• **Spent:** ${formatINR(spent, { showDecimals: false })} (${utilPct}% utilized)\n` +
      `• **Status:** Over budget by ${formatINR(Math.abs(remaining), { showDecimals: false })}`;
  }

  // Tailored advice based on highest category
  let advice = '';
  if (stats.byCategory.length > 0) {
    const topCat = stats.byCategory[0];
    const catPct = ((topCat.total / Math.max(1, spent)) * 100).toFixed(0);
    const potentialSavings = Math.round(topCat.total * 0.15);

    advice =
      `**Savings Analysis:**\n` +
      `Largest expense category: **${topCat.categoryName}** at **${formatINR(topCat.total, { showDecimals: false })}** (${catPct}% of all spending).\n\n` +
      `**Recommendations:**\n` +
      `• **15% Trim Target:** Reducing non-essential ${topCat.categoryName} expenses by 15% saves **${formatINR(potentialSavings, { showDecimals: false })}** this month.\n` +
      (remaining > 0
        ? `• **Daily Discretionary Limit:** Keep daily spend under **${formatINR(Math.round(remaining / daysLeft), { showDecimals: false })}** to maintain your surplus.\n`
        : `• **Discretionary Hold:** Pause non-essential purchases in ${topCat.categoryName} for the remainder of the month.\n`) +
      `• Audit recurring subscriptions to remove unused services.`;
  } else {
    advice =
      `**Savings Guidance:**\n` +
      `No expenses recorded this month yet. Suggested allocation: 50% needs, 30% wants, 20% savings.`;
  }

  return `**Budget Health & Savings**\n\n${budgetStatus}\n\n${advice}`;
}

/**
 * Handle: Top / Biggest / Highest Expense
 * Identifies largest single expense and largest category.
 */
async function handleTopExpense(): Promise<string> {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const monthName = MONTH_NAMES[now.getMonth()];

  const startOfMonth = new Date(currentYear, now.getMonth(), 1, 0, 0, 0, 0).getTime();
  const endOfMonth = new Date(currentYear, now.getMonth() + 1, 0, 23, 59, 59, 999).getTime();

  let expenses = await expensesRepo.getAll({ startDate: startOfMonth, endDate: endOfMonth });
  let isAllTimeFallback = false;

  if (expenses.length === 0) {
    expenses = await expensesRepo.getAll({ limit: 50 });
    isAllTimeFallback = true;
  }

  if (expenses.length === 0) {
    return `**Highest Expenses**\n\nNo expenses recorded in the database.`;
  }

  const sorted = [...expenses].sort((a, b) => b.amount - a.amount);
  const largest = sorted[0];
  const second = sorted[1];

  const stats = await expensesRepo.getMonthlyStats(currentYear, currentMonth);
  const topCat = stats.byCategory[0];

  const periodLabel = isAllTimeFallback ? 'All-Time' : `${monthName} ${currentYear}`;

  let singleExpenseDetails =
    `**Largest Single Transaction (${periodLabel}):**\n` +
    `• **${largest.category_name || 'Expense'}**: **${formatINR(largest.amount, { showDecimals: false })}**\n` +
    `  ${largest.note ? `Note: "${largest.note}" • ` : ''}Date: ${formatIndianDate(largest.date, 'medium')}${largest.payment_mode ? ` • ${largest.payment_mode.toUpperCase()}` : ''}`;

  if (second) {
    singleExpenseDetails +=
      `\n\n**Second Largest:**\n` +
      `• **${second.category_name || 'Expense'}**: **${formatINR(second.amount, { showDecimals: false })}**${second.note ? ` ("${second.note}")` : ''} on ${formatIndianDate(second.date, 'medium')}`;
  }

  let catDetails = '';
  if (topCat) {
    const totalSpent = Math.max(1, stats.total);
    const catPct = ((topCat.total / totalSpent) * 100).toFixed(1);
    catDetails =
      `\n\n**Top Spending Category:**\n` +
      `• **${topCat.categoryName}**: **${formatINR(topCat.total, { showDecimals: false })}** across ${topCat.count} transaction${topCat.count === 1 ? '' : 's'} (${catPct}% of monthly spend)`;
  }

  return `**Highest Expense Breakdown**\n\n${singleExpenseDetails}${catDetails}`;
}

/**
 * Handle: Compare / Last Month / Trend
 * Compares current month spend against previous month.
 */
async function handleCompareMonth(): Promise<string> {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1; // 1-12
  const monthName = MONTH_NAMES[now.getMonth()];

  const prevDate = new Date(currentYear, now.getMonth() - 1, 1);
  const prevYear = prevDate.getFullYear();
  const prevMonth = prevDate.getMonth() + 1;
  const prevMonthName = MONTH_NAMES[prevDate.getMonth()];

  const [currStats, prevStats] = await Promise.all([
    expensesRepo.getMonthlyStats(currentYear, currentMonth),
    expensesRepo.getMonthlyStats(prevYear, prevMonth),
  ]);

  if (currStats.total === 0 && prevStats.total === 0) {
    return `**Month-over-Month Comparison**\n\nNo expense data recorded for ${monthName} or ${prevMonthName}.`;
  }

  const currTotalFormatted = formatINR(currStats.total, { showDecimals: false });
  const prevTotalFormatted = formatINR(prevStats.total, { showDecimals: false });
  const diff = currStats.total - prevStats.total;
  const absDiffFormatted = formatINR(Math.abs(diff), { showDecimals: false });

  let trendMessage = '';
  if (prevStats.total > 0) {
    const pctChange = ((diff / prevStats.total) * 100).toFixed(1);
    if (diff < 0) {
      trendMessage = `Spending is **${absDiffFormatted} lower** (${Math.abs(Number(pctChange))}% reduction) compared to last month.`;
    } else if (diff > 0) {
      trendMessage = `Spending is **${absDiffFormatted} higher** (+${pctChange}%) compared to ${prevMonthName}.`;
    } else {
      trendMessage = `Spending is identical to last month.`;
    }
  } else {
    trendMessage = `No recorded transactions for ${prevMonthName} to calculate baseline variance.`;
  }

  return (
    `**Month-over-Month Comparison: ${monthName} vs ${prevMonthName}**\n\n` +
    `• **This Month (${monthName}):** ${currTotalFormatted} (${currStats.count} transactions)\n` +
    `• **Last Month (${prevMonthName}):** ${prevTotalFormatted} (${prevStats.count} transactions)\n\n` +
    `${trendMessage}`
  );
}

/**
 * Handle: Lend / Owe / Borrow / Debt
 * Lists all pending borrowers, individual amounts, and total pending.
 */
async function handleLendOwe(): Promise<string> {
  const [lendings, summary] = await Promise.all([
    lendingsRepo.getAll(),
    lendingsRepo.getSummary(),
  ]);

  const pendingLent = lendings.filter(
    (l) =>
      l.type === 'lent' &&
      !isLendingSettled(l) &&
      (l.remaining_amount ?? (l.amount - (l.total_paid ?? 0))) > 0
  );

  const pendingBorrowed = lendings.filter(
    (l) =>
      l.type === 'borrowed' &&
      !isLendingSettled(l) &&
      (l.remaining_amount ?? (l.amount - (l.total_paid ?? 0))) > 0
  );

  if (pendingLent.length === 0 && pendingBorrowed.length === 0) {
    return `**Lendings & Debts**\n\nAll balances are settled. No pending lent amounts to collect or debts to repay.`;
  }

  let lentSection = '';
  if (pendingLent.length > 0) {
    const totalPendingLent = formatINR(summary.pendingLent, { showDecimals: false });
    const list = pendingLent
      .map((l) => {
        const remaining = formatINR(
          l.remaining_amount ?? (l.amount - (l.total_paid ?? 0)),
          { showDecimals: false }
        );
        const isOverdue = l.due_date && l.due_date < Date.now();
        const due = l.due_date ? ` (Due ${formatIndianDate(l.due_date, 'short')})` : '';
        const overdueBadge = isOverdue ? ' *[Overdue]*' : '';
        return `• **${l.borrower_name || 'Contact'}**: ${remaining}${due}${overdueBadge}`;
      })
      .join('\n');
    lentSection = `**Money Lent (To Collect):**\nTotal: **${totalPendingLent}** across ${pendingLent.length} record${pendingLent.length === 1 ? '' : 's'}\n${list}\n\n`;
  } else {
    lentSection = `**Money Lent:** No pending amounts to collect.\n\n`;
  }

  let borrowedSection = '';
  if (pendingBorrowed.length > 0) {
    const totalPendingBorrowed = formatINR(summary.pendingBorrowed, { showDecimals: false });
    const list = pendingBorrowed
      .map((l) => {
        const remaining = formatINR(
          l.remaining_amount ?? (l.amount - (l.total_paid ?? 0)),
          { showDecimals: false }
        );
        const due = l.due_date ? ` (Due ${formatIndianDate(l.due_date, 'short')})` : '';
        return `• To **${l.borrower_name || 'Lender'}**: ${remaining}${due}`;
      })
      .join('\n');
    borrowedSection = `**Money Borrowed (To Repay):**\nTotal: **${totalPendingBorrowed}** across ${pendingBorrowed.length} record${pendingBorrowed.length === 1 ? '' : 's'}\n${list}`;
  } else {
    borrowedSection = `**Money Borrowed:** No debts pending repayment.`;
  }

  return `**Lendings & Debts Breakdown**\n\n${lentSection}${borrowedSection}`;
}

/**
 * Handle: Goal / Targets
 * Reports progress on active goals, amounts left, and days remaining.
 */
async function handleGoals(): Promise<string> {
  const allGoals = await goalsRepo.getAll();
  const activeGoals = allGoals.filter((g) => g.status === 'active');

  if (activeGoals.length === 0) {
    return `**Savings Goals**\n\nNo active savings goals found.`;
  }

  const now = Date.now();
  let totalTarget = 0;
  let totalSaved = 0;

  const goalLines = activeGoals
    .map((g) => {
      totalTarget += g.target_amount;
      totalSaved += g.current_amount;

      const pct = Math.min(100, Math.round((g.current_amount / Math.max(1, g.target_amount)) * 100));
      const remaining = Math.max(0, g.target_amount - g.current_amount);

      let deadlineInfo = '';
      if (g.deadline) {
        const daysDiff = Math.ceil((g.deadline - now) / (1000 * 60 * 60 * 24));
        if (daysDiff > 0) {
          deadlineInfo = ` • ${daysDiff} days left`;
        } else if (daysDiff === 0) {
          deadlineInfo = ` • Due today`;
        } else {
          deadlineInfo = ` • Overdue by ${Math.abs(daysDiff)} days`;
        }
      }

      return (
        `• **${g.name}**\n` +
        `  Progress: **${pct}%** (${formatINR(g.current_amount, { showDecimals: false })} / ${formatINR(g.target_amount, { showDecimals: false })})\n` +
        `  Remaining: **${formatINR(remaining, { showDecimals: false })}**${deadlineInfo}`
      );
    })
    .join('\n\n');

  const overallPct = Math.min(100, Math.round((totalSaved / Math.max(1, totalTarget)) * 100));

  return (
    `**Active Savings Goals Progress**\n\n` +
    `• **Combined Progress:** **${overallPct}%** (${formatINR(totalSaved, { showDecimals: false })} of ${formatINR(totalTarget, { showDecimals: false })})\n\n` +
    `${goalLines}`
  );
}

/**
 * Handle: Fallback Reply
 * Explanation of queries the assistant can handle, with interactive example suggestions.
 */
function handleFallback(): string {
  return (
    `Ask a question to inspect your finances:\n\n` +
    `• **"Summarize this month's spending"** — Total spend and category breakdown\n` +
    `• **"How can I save more?"** — Budget health and savings recommendations\n` +
    `• **"What's my biggest expense?"** — Top individual transaction and category\n` +
    `• **"Compare with last month"** — Spending trends and month-over-month changes\n` +
    `• **"Who owes me money?"** — Outstanding lent and borrowed balances\n` +
    `• **"How are my savings goals doing?"** — Goal progress and milestones`
  );
}

/**
 * Main engine entrypoint: executes on-device financial reasoning.
 */
export async function processUserQuery(query: string): Promise<string> {
  const intent = detectIntent(query);

  switch (intent) {
    case 'summarize':
      return await handleSummarize(query);
    case 'save_budget':
      return await handleSaveBudget();
    case 'top_expense':
      return await handleTopExpense();
    case 'compare_month':
      return await handleCompareMonth();
    case 'lend_owe':
      return await handleLendOwe();
    case 'goals':
      return await handleGoals();
    case 'fallback':
    default:
      return handleFallback();
  }
}
