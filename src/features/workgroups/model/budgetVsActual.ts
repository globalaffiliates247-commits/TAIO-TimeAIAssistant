// PRD v0.3.63 Part B4.3, B4.4 & B5: Pure budget vs actual comparison & 4-week shortfall detection
import type { DailyCardItem, Goal, WorkGroup, WorkGroupBudgetSnapshot } from '../../../types/index.ts';
import { DEFAULT_WEEKLY_BUDGET_HOURS, resolveBudgetForDate } from './workGroup.ts';
import { resolveItemGroup } from './resolveItemGroup.ts';
import { toMins } from '../../sticky/model/timeline.ts';

export interface WorkGroupBudgetRange {
  startDate: string; // YYYY-MM-DD (inclusive)
  endDate: string;   // YYYY-MM-DD (inclusive)
}

export interface WorkGroupRowMetrics {
  groupId: string | 'uncategorized';
  name: string;
  color: string;
  targetPercent: number;
  plannedMinutes: number;
  plannedHours: number;
  measuredMinutes: number; // Giờ đo thật
  loggedMinutes: number;   // Giờ ghi hộ / ghi bù (auto_elapsed / manual_log / auto_done)
  unclearMinutes: number;  // Giờ chưa rõ (awaiting_confirm / left)
  actualMinutes: number;
  actualHours: number;
  deltaHours: number;      // actualHours - plannedHours
}

export interface BudgetVsActualResult {
  range: WorkGroupBudgetRange;
  budgetHoursTotal: number;
  reservePlannedHours: number;
  reservePercent: number;
  rows: WorkGroupRowMetrics[];
  uncategorizedRow: WorkGroupRowMetrics;
  totalActualHours: number;
  totalMeasuredHours: number;
  totalLoggedHours: number;
  totalUnclearHours: number;
}

export interface GroupFourWeekTrendRow {
  groupId: string;
  name: string;
  color: string;
  weeks: Array<{
    weekStart: string;
    weekEnd: string;
    plannedHours: number;
    actualHours: number;
    deltaHours: number;
  }>;
  consecutiveShortfallWeeks: number; // ending at most recent week
  needsAdjustmentSuggestion: boolean; // >= 2 consecutive weeks under budget
  suggestedReducedPercent: number;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function daysInclusive(startDate: string, endDate: string): number {
  const s = Date.parse(`${startDate}T00:00:00`);
  const e = Date.parse(`${endDate}T00:00:00`);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 7;
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

export function extractItemDurationMinutes(item: DailyCardItem): number {
  const extra = (item.extra as Record<string, unknown> | undefined) || {};
  if (typeof extra.actualMinutes === 'number' && extra.actualMinutes > 0) {
    return extra.actualMinutes;
  }
  if (item.start && item.end) {
    const span = (toMins(item.end) - toMins(item.start) + 1440) % 1440;
    if (span > 0) return span;
  }
  if (typeof extra.estimateMins === 'number' && extra.estimateMins > 0) {
    return extra.estimateMins;
  }
  return 30;
}

export type HourBucketKind = 'measured' | 'logged' | 'unclear' | 'ignore';

export function classifyItemHours(item: DailyCardItem): HourBucketKind {
  if (item.status === 'done') {
    if (item.recordSource === 'auto_elapsed' || item.recordSource === 'manual_log') {
      return 'logged';
    }
    return 'measured';
  }
  if (item.status === 'auto_done') {
    return 'logged';
  }
  if (item.status === 'awaiting_confirm' || item.status === 'left') {
    return 'unclear';
  }
  return 'ignore';
}

/**
 * Pure comparison of planned WorkGroup budget vs actual time recorded across `range`.
 * Splits actual hours into measured, logged (assisted/backfilled), and unclear buckets (PRD B4.3 & B5).
 */
export function budgetVsActual(
  items: DailyCardItem[] = [],
  groups: WorkGroup[] = [],
  budget: WorkGroupBudgetSnapshot | { weeklyHoursBudget?: number; groupPercents?: Record<string, number>; reservePercent?: number },
  range: WorkGroupBudgetRange,
  goals: Goal[] = []
): BudgetVsActualResult {
  const days = daysInclusive(range.startDate, range.endDate);
  const weeklyHours = Math.max(1, Number(budget?.weeklyHoursBudget) || DEFAULT_WEEKLY_BUDGET_HOURS);
  const budgetHoursTotal = round1((weeklyHours * days) / 7);

  const activeGroups = (groups || [])
    .filter(g => !g.archived)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  const accum = new Map<string, { measured: number; logged: number; unclear: number }>();
  activeGroups.forEach(g => accum.set(g.id, { measured: 0, logged: 0, unclear: 0 }));
  const uncatAccum = { measured: 0, logged: 0, unclear: 0 };

  for (const item of items || []) {
    if (!item.date || item.date < range.startDate || item.date > range.endDate) continue;
    const bucket = classifyItemHours(item);
    if (bucket === 'ignore') continue;

    const mins = extractItemDurationMinutes(item);
    const resolved = resolveItemGroup(item, goals, activeGroups);
    if (resolved.groupId !== 'uncategorized' && accum.has(resolved.groupId)) {
      accum.get(resolved.groupId)![bucket] += mins;
    } else {
      uncatAccum[bucket] += mins;
    }
  }

  let percentsSum = 0;
  const rows: WorkGroupRowMetrics[] = activeGroups.map(g => {
    const pctFromSnap = budget?.groupPercents && typeof budget.groupPercents[g.id] === 'number'
      ? budget.groupPercents[g.id]
      : g.targetPercent;
    const targetPct = Math.max(0, Number(pctFromSnap) || 0);
    percentsSum += targetPct;

    const plannedMinutes = Math.round((budgetHoursTotal * 60 * targetPct) / 100);
    const plannedHours = round1(plannedMinutes / 60);

    const a = accum.get(g.id) || { measured: 0, logged: 0, unclear: 0 };
    const actualMinutes = a.measured + a.logged + a.unclear;
    const actualHours = round1(actualMinutes / 60);

    return {
      groupId: g.id,
      name: g.name,
      color: g.color,
      targetPercent: targetPct,
      plannedMinutes,
      plannedHours,
      measuredMinutes: a.measured,
      loggedMinutes: a.logged,
      unclearMinutes: a.unclear,
      actualMinutes,
      actualHours,
      deltaHours: round1(actualHours - plannedHours),
    };
  });

  const reservePercent = typeof budget?.reservePercent === 'number'
    ? budget.reservePercent
    : Math.max(0, round1(100 - percentsSum));
  const reservePlannedHours = round1((budgetHoursTotal * reservePercent) / 100);

  const uncatTotal = uncatAccum.measured + uncatAccum.logged + uncatAccum.unclear;
  const uncategorizedRow: WorkGroupRowMetrics = {
    groupId: 'uncategorized',
    name: 'Chưa gắn nhóm',
    color: '#94A3B8',
    targetPercent: 0,
    plannedMinutes: 0,
    plannedHours: 0,
    measuredMinutes: uncatAccum.measured,
    loggedMinutes: uncatAccum.logged,
    unclearMinutes: uncatAccum.unclear,
    actualMinutes: uncatTotal,
    actualHours: round1(uncatTotal / 60),
    deltaHours: round1(uncatTotal / 60),
  };

  const totalMeasuredMins = rows.reduce((s, r) => s + r.measuredMinutes, 0) + uncatAccum.measured;
  const totalLoggedMins = rows.reduce((s, r) => s + r.loggedMinutes, 0) + uncatAccum.logged;
  const totalUnclearMins = rows.reduce((s, r) => s + r.unclearMinutes, 0) + uncatAccum.unclear;
  const totalActualMins = totalMeasuredMins + totalLoggedMins + totalUnclearMins;

  return {
    range,
    budgetHoursTotal,
    reservePlannedHours,
    reservePercent,
    rows,
    uncategorizedRow,
    totalActualHours: round1(totalActualMins / 60),
    totalMeasuredHours: round1(totalMeasuredMins / 60),
    totalLoggedHours: round1(totalLoggedMins / 60),
    totalUnclearHours: round1(totalUnclearMins / 60),
  };
}

export function getCalendarWeekRange(refDateStr: string): WorkGroupBudgetRange {
  const d = new Date(`${refDateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) {
    return { startDate: refDateStr, endDate: refDateStr };
  }
  const dayOfWeek = d.getDay(); // 0=Sun..6=Sat
  const offsetToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const mon = new Date(d);
  mon.setDate(d.getDate() + offsetToMonday);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const fmt = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  return { startDate: fmt(mon), endDate: fmt(sun) };
}

function addDays(dateStr: string, delta: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Computes 4-week rolling WorkGroup trend (oldest -> current week).
 * Each historical week evaluates against `resolveBudgetForDate` using `effectiveFrom` snapshots!
 * Flags any group under budget (<85% planned and delta <= -0.5h) for 2+ consecutive recent weeks (PRD B4.4).
 */
export function computeFourWeekGroupTrend(
  items: DailyCardItem[] = [],
  groups: WorkGroup[] = [],
  budgetHistory: WorkGroupBudgetSnapshot[] = [],
  currentWeeklyHours: number = DEFAULT_WEEKLY_BUDGET_HOURS,
  currentRefDate: string,
  goals: Goal[] = []
): GroupFourWeekTrendRow[] {
  const curWeek = getCalendarWeekRange(currentRefDate);
  const weekRanges: WorkGroupBudgetRange[] = [3, 2, 1, 0].map(weeksBack => {
    const start = addDays(curWeek.startDate, -weeksBack * 7);
    const end = addDays(curWeek.endDate, -weeksBack * 7);
    return { startDate: start, endDate: end };
  });

  const weeklyResults = weekRanges.map(wr => {
    const snap = resolveBudgetForDate(budgetHistory, groups, currentWeeklyHours, wr.endDate);
    return budgetVsActual(items, groups, snap, wr, goals);
  });

  const activeGroups = (groups || [])
    .filter(g => !g.archived)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  return activeGroups.map(g => {
    const weeks = weeklyResults.map((res, idx) => {
      const row = res.rows.find(r => r.groupId === g.id);
      return {
        weekStart: weekRanges[idx].startDate,
        weekEnd: weekRanges[idx].endDate,
        plannedHours: row ? row.plannedHours : 0,
        actualHours: row ? row.actualHours : 0,
        deltaHours: row ? row.deltaHours : 0,
      };
    });

    // Count consecutive shortfall weeks ending at the most recent week (index 3 -> backwards)
    let consecutiveShortfall = 0;
    for (let i = weeks.length - 1; i >= 0; i--) {
      const w = weeks[i];
      if (w.plannedHours > 0 && w.actualHours < w.plannedHours * 0.85 && w.deltaHours <= -0.5) {
        consecutiveShortfall++;
      } else {
        break;
      }
    }

    // Also calculate suggested reduced % based on average actual share of weekly budget across last 2 weeks
    const recentTwo = weeks.slice(-2);
    const avgActual = (recentTwo[0].actualHours + recentTwo[1].actualHours) / 2;
    const avgSharePct = currentWeeklyHours > 0 ? Math.max(0, Math.round((avgActual / currentWeeklyHours) * 100)) : g.targetPercent;
    const suggestedReducedPercent = Math.min(g.targetPercent, Math.max(5, Math.round(avgSharePct / 5) * 5));

    return {
      groupId: g.id,
      name: g.name,
      color: g.color,
      weeks,
      consecutiveShortfallWeeks: consecutiveShortfall,
      needsAdjustmentSuggestion: consecutiveShortfall >= 2,
      suggestedReducedPercent,
    };
  });
}
