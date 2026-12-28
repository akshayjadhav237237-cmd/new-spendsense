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
import { formatINR, formatIndianDate, MONTH_NAMES, spentAmount } from '../../core/format';
import { getMonthlyBudget } from '../budgets/monthlyBudget';
import { daysUntil, goalPercent, isGoalReached } from '../summary/goalProgress';

export type ChatIntent =
  | 'compare_month'
  | 'top_expense'
  | 'goals'
  | 'lend_owe'
  | 'save_budget'
  | 'summarize'
  | 'fallback';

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
    return `Nothing logged for ${monthName} yet. Add an expense and ask me again.`;
  }

  const daysElapsed = Math.max(1, now.getDate());
  const dailyAvg = Math.round(stats.total / daysElapsed);
  const money = (n: number) => formatINR(n, { showDecimals: false });

  const q = query.toLowerCase();
  const matched = stats.byCategory.find((c) => q.includes(c.categoryName.toLowerCase()));
  if (matched) {
    const pct = Math.round((matched.total / stats.total) * 100);
    return (
      `You've spent **${money(matched.total)}** on ${matched.categoryName.toLowerCase()} in ${monthName}, ` +
      `over ${plural(matched.count, 'expense')}. That's ${pct}% of everything this month.`
    );
  }

  const top = stats.byCategory.slice(0, 3);
  const lines = top
    .map((c) => `• ${c.categoryName}: ${money(c.total)} (${Math.round((c.total / stats.total) * 100)}%)`)
    .join('\n');

  return (
    `So far in ${monthName} you've spent **${money(stats.total)}** across ${plural(stats.count, 'expense')}, ` +
    `about ${money(dailyAvg)} a day.\n\nWhere it went:\n${lines}`
  );
}

function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
}

function plural(n: number, word: string): string {
  return `${n} ${n === 1 ? word : `${word}s`}`;
}

/**
 * Handle: Save / Budget / Advice
 */
async function handleSaveBudget(): Promise<string> {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const [stats, settings] = await Promise.all([
    expensesRepo.getMonthlyStats(currentYear, currentMonth),
    settingsRepo.getAll(),
  ]);
  const money = (n: number) => formatINR(n, { showDecimals: false });

  const budget = getMonthlyBudget((key) => settings[key]);
  const spent = stats.total;
  const totalDaysInMonth = new Date(currentYear, currentMonth, 0).getDate();
  const daysLeft = Math.max(1, totalDaysInMonth - now.getDate() + 1);

  if (spent === 0) {
    return "You haven't logged anything this month yet, so there's nothing to cut. Add a few expenses and ask again.";
  }

  let opening = '';
  if (budget !== null) {
    const remaining = budget - spent;
    opening =
      remaining >= 0
        ? `You have **${money(remaining)}** left of your ${money(budget)} budget. That's about ${money(Math.round(remaining / daysLeft))} a day for the next ${plural(daysLeft, 'day')}.`
        : `You're **${money(Math.abs(remaining))}** over your ${money(budget)} budget this month.`;
  } else {
    opening = `You've spent ${money(spent)} this month. Set a monthly budget in Settings and I can tell you how much is left.`;
  }

  const topCat = stats.byCategory[0];
  if (!topCat) return opening;
  const tenPct = Math.round(topCat.total * 0.1);
  return (
    `${opening}\n\n` +
    `Most of it went on ${topCat.categoryName.toLowerCase()} (${money(topCat.total)}). ` +
    `Spending 10% less there would save you ${money(tenPct)} this month.`
  );
}

/**
 * Handle: Top / Biggest / Highest Expense
 */
async function handleTopExpense(): Promise<string> {
  const now = new Date();
  const monthName = MONTH_NAMES[now.getMonth()];
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
  const money = (n: number) => formatINR(n, { showDecimals: false });

  let expenses = await expensesRepo.getAll({ startDate: startOfMonth, endDate: endOfMonth });
  let allTime = false;
  if (expenses.length === 0) {
    expenses = await expensesRepo.getAll({ limit: 50 });
    allTime = true;
  }
  if (expenses.length === 0) {
    return "You haven't added any expenses yet.";
  }

  const sorted = [...expenses].sort((a, b) => spentAmount(b) - spentAmount(a));
  const [first, second] = sorted;
  const label = (e: typeof first) => e.note?.trim() || e.category_name || 'an expense';

  let reply =
    `Your biggest ${allTime ? 'recent' : `${monthName}`} expense was **${money(spentAmount(first))}** on ${label(first)}, ` +
    `${formatIndianDate(first.date, 'medium')}.`;
  if (second) {
    reply += ` Next was ${money(spentAmount(second))} on ${label(second)}.`;
  }
  return reply;
}

/**
 * Handle: Compare / Last Month / Trend
 */
async function handleCompareMonth(): Promise<string> {
  const now = new Date();
  const monthName = MONTH_NAMES[now.getMonth()];
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const daysInPrev = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  const prevMonthName =
    now.getDate() >= daysInPrev
      ? MONTH_NAMES[prevDate.getMonth()]
      : `${MONTH_NAMES[prevDate.getMonth()]} up to the ${ordinal(now.getDate())}`;
  const money = (n: number) => formatINR(n, { showDecimals: false });

  const [curr, prev] = await Promise.all([
    expensesRepo.getMonthlyStats(now.getFullYear(), now.getMonth() + 1),
    // Only up to the same day, so a part month isn't compared with a whole one.
    expensesRepo.getMonthlyStats(prevDate.getFullYear(), prevDate.getMonth() + 1, undefined, now.getDate()),
  ]);

  if (curr.total === 0 && prev.total === 0) {
    return `There's nothing logged for ${prevMonthName} or ${monthName} yet.`;
  }
  if (prev.total === 0) {
    return `You've spent ${money(curr.total)} in ${monthName}. There's nothing from ${prevMonthName} to compare with.`;
  }

  const diff = curr.total - prev.total;
  const pct = Math.round((Math.abs(diff) / prev.total) * 100);
  const head = `${monthName}: ${money(curr.total)}\n${prevMonthName}: ${money(prev.total)}\n\n`;
  if (diff === 0) return `${head}Exactly the same so far.`;
  return diff < 0
    ? `${head}You're **${money(Math.abs(diff))} lower** than ${prevMonthName} (${pct}% less). Nice.`
    : `${head}You're **${money(diff)} higher** than ${prevMonthName} (${pct}% more).`;
}

/**
 * Handle: Lend / Owe / Borrow / Debt
 */
async function handleLendOwe(): Promise<string> {
  const lendings = await lendingsRepo.getAll();
  const money = (n: number) => formatINR(n, { showDecimals: false });
  const left = (l: (typeof lendings)[number]) => l.remaining_amount ?? l.amount - (l.total_paid ?? 0);

  const lent = lendings.filter((l) => l.type === 'lent' && !isLendingSettled(l) && left(l) > 0);
  const borrowed = lendings.filter((l) => l.type === 'borrowed' && !isLendingSettled(l) && left(l) > 0);

  if (lent.length === 0 && borrowed.length === 0) {
    return "Nobody owes you anything, and you don't owe anyone. All settled.";
  }

  // One line per person with their total, not one line per loan.
  const byPerson = (list: typeof lendings) => {
    const map = new Map<string, { name: string; total: number; count: number; overdue: boolean }>();
    for (const l of list) {
      const key = l.borrower_id || l.borrower_name || l.id;
      const cur = map.get(key) || { name: l.borrower_name || 'Someone', total: 0, count: 0, overdue: false };
      cur.total += left(l);
      cur.count += 1;
      if (l.due_date && l.due_date < Date.now()) cur.overdue = true;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  };
  const line = (p: { name: string; total: number; count: number; overdue: boolean }) =>
    `• ${p.name}: ${money(p.total)}${p.count > 1 ? ` (${p.count} loans)` : ''}${p.overdue ? ', overdue' : ''}`;

  const parts: string[] = [];
  if (lent.length > 0) {
    const people = byPerson(lent);
    const total = people.reduce((s, p) => s + p.total, 0);
    const who = people.length === 1 ? '1 person owes' : `${people.length} people owe`;
    parts.push(`${who} you **${money(total)}**:\n${people.map(line).join('\n')}`);
  }
  if (borrowed.length > 0) {
    const people = byPerson(borrowed);
    const total = people.reduce((s, p) => s + p.total, 0);
    parts.push(`You owe **${money(total)}**:\n${people.map(line).join('\n')}`);
  }
  return parts.join('\n\n');
}

/**
 * Handle: Goal / Targets
 */
async function handleGoals(): Promise<string> {
  const goals = (await goalsRepo.getAll()).filter((g) => g.status === 'active');
  const money = (n: number) => formatINR(n, { showDecimals: false });

  if (goals.length === 0) {
    return "You don't have any savings goals yet. You can add one from Summary.";
  }

  const lines = goals
    .map((g) => {
      const pct = goalPercent(g);
      const togo = Math.max(0, g.target_amount - g.current_amount);
      let when = '';
      if (g.deadline) {
        const days = daysUntil(g.deadline);
        when = days > 0 ? `, ${plural(days, 'day')} left` : days === 0 ? ', due today' : ', past the date';
      }
      return isGoalReached(g)
        ? `• ${g.name}: done`
        : `• ${g.name}: ${pct}%, ${money(togo)} to go${when}`;
    })
    .join('\n');
  return `Here's where your goals are:\n${lines}`;
}

/**
 * Handle: Fallback Reply
 */
function handleFallback(): string {
  return (
    "I can only answer a few things about your own data so far. Try one of these:\n\n" +
    '• **"How much did I spend this month?"**\n' +
    '• **"What\'s my biggest expense?"**\n' +
    '• **"Compare with last month"**\n' +
    '• **"Who owes me money?"**\n' +
    '• **"How are my goals doing?"**'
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
