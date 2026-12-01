// PRD v0.3.61 Part H: Auto-Elapsed Recording & Non-Blocking Check-In Rules
import type { DailyCardItem } from '../../../types/index.ts';
import { toMins, toTime, DEFAULT_DURATION } from '../../sticky/model/timeline.ts';

export const AUTO_ELAPSE_GRACE_MINS = 10;

export interface AutoElapseUpdate {
  id: string;
  patch: Partial<DailyCardItem>;
}

export interface AutoElapseResult {
  updates: AutoElapseUpdate[];
  clearedFocusId: boolean;
}

function isResultCriteriaTask(item: DailyCardItem): boolean {
  const extra = (item.extra as Record<string, unknown> | undefined) || {};
  const endType = extra.taskEndType as string | undefined;
  const hasDod = Array.isArray(item.dodChecklist) && item.dodChecklist.length > 0;
  return (endType === 'until_done_pausable' || endType === 'until_done_atomic') && hasDod;
}

function getPlannedDateTimeMs(dateStr: string, timeStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
}

/**
 * Pure evaluator (PRD v0.3.61 Part H1, H2, H4):
 * - Scans real `dailyCardItems` (never template blocks).
 * - If a timed task has elapsed past `endTime + graceMins` (or belongs to a past date < todayStr):
 *   - Result tasks with DoD checklist -> `status: 'awaiting_confirm'` (no strikethrough, time counted).
 *   - Regular tasks -> `status: 'auto_done'`, `recordSource: 'auto_elapsed'`.
 *   - If user had pressed Play (`startedAt` set), recorded start comes from measured `startedAt`, end from planned end.
 *   - If task had no `end` and no estimate, uses `defaultDurationMins` (H2) and sets `isDefaultEstimate: true`.
 */
export function evaluateElapsedTasks(
  items: DailyCardItem[],
  nowMs: number,
  todayStr: string,
  defaultDurationMins: number = DEFAULT_DURATION,
  graceMins: number = AUTO_ELAPSE_GRACE_MINS,
  focusTaskId?: string | null
): AutoElapseResult {
  const updates: AutoElapseUpdate[] = [];
  let clearedFocusId = false;
  const fallbackDur = defaultDurationMins > 0 ? defaultDurationMins : DEFAULT_DURATION;

  for (const item of items) {
    if (item.isTemplateBlock) continue;
    if (
      item.status === 'done' ||
      item.status === 'dropped' ||
      item.status === 'carried' ||
      item.status === 'left' ||
      item.status === 'auto_done' ||
      item.status === 'awaiting_confirm'
    ) {
      continue;
    }

    const extra = (item.extra as Record<string, unknown> | undefined) || {};
    const startedAt = typeof extra.startedAt === 'number' ? extra.startedAt : undefined;

    // Must have either a scheduled start time or an explicit startedAt to have a time window
    if (!item.start && typeof startedAt !== 'number') {
      continue;
    }

    const estFromExtra = typeof extra.estimateMins === 'number' && extra.estimateMins > 0 ? extra.estimateMins : undefined;
    const hasExplicitSpan = Boolean(item.start && item.end);
    const usedDefaultDuration = !hasExplicitSpan && !estFromExtra;
    const durMins = hasExplicitSpan
      ? ((toMins(item.end!) - toMins(item.start!) + 1440) % 1440 || fallbackDur)
      : (estFromExtra || fallbackDur);

    const effectiveDate = item.date || todayStr;
    const baseStartStr = item.start || toTime(new Date(startedAt!).getHours() * 60 + new Date(startedAt!).getMinutes());
    const plannedStartMs = getPlannedDateTimeMs(effectiveDate, baseStartStr);
    const plannedEndStr = item.end || toTime((toMins(baseStartStr) + durMins) % 1440);

    let plannedEndMs = plannedStartMs + durMins * 60000;
    if (item.end) {
      plannedEndMs = getPlannedDateTimeMs(effectiveDate, item.end);
      if (plannedEndMs <= plannedStartMs) {
        plannedEndMs += 24 * 60 * 60 * 1000;
      }
    }

    const isPastDate = effectiveDate < todayStr;
    const hasElapsedToday = effectiveDate === todayStr && (nowMs - plannedEndMs >= graceMins * 60000);

    if (!isPastDate && !hasElapsedToday) {
      continue;
    }

    // Determine measured start if pressed Play, and planned end
    let recordedStart = baseStartStr;
    if (typeof startedAt === 'number') {
      const sd = new Date(startedAt);
      const sdDate = `${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}-${String(sd.getDate()).padStart(2, '0')}`;
      if (sdDate === effectiveDate) {
        recordedStart = toTime(sd.getHours() * 60 + sd.getMinutes());
      }
    }

    const recordedActualMins = Math.max(
      1,
      (toMins(plannedEndStr) - toMins(recordedStart) + 1440) % 1440 || durMins
    );

    const nextStatus = isResultCriteriaTask(item) ? 'awaiting_confirm' : 'auto_done';

    if (focusTaskId && focusTaskId === item.id) {
      clearedFocusId = true;
    }

    updates.push({
      id: item.id,
      patch: {
        status: nextStatus,
        start: recordedStart,
        end: plannedEndStr,
        recordSource: 'auto_elapsed',
        isDefaultEstimate: usedDefaultDuration,
        extra: {
          ...extra,
          startedAt: undefined,
          actualMinutes: recordedActualMins,
          recordSource: 'auto_elapsed',
          autoRecordedAt: nowMs,
          isDefaultEstimate: usedDefaultDuration,
        },
        updatedAt: nowMs,
      },
    });
  }

  return { updates, clearedFocusId };
}

export type ManualPastTaskEvaluation =
  | { kind: 'future_or_flex' }
  | { kind: 'entirely_past'; start: string; end: string }
  | { kind: 'ongoing_from_past'; start: string; end: string };

/**
 * Pure evaluator (PRD v0.3.61 Part H3):
 * Determines whether a newly created task falls entirely in the past (`manual_log` done)
 * or started in the past and is currently ongoing (`Ask if working since HH:MM`).
 */
export function evaluateManualPastTask(params: {
  date: string;
  start?: string;
  end?: string;
  estimateMins?: number;
  todayStr: string;
  nowMins: number;
  defaultDurationMins?: number;
}): ManualPastTaskEvaluation {
  const { date, start, end, estimateMins, todayStr, nowMins } = params;
  if (!start) return { kind: 'future_or_flex' };

  const fallbackDur = params.defaultDurationMins && params.defaultDurationMins > 0
    ? params.defaultDurationMins
    : DEFAULT_DURATION;
  const startM = toMins(start);
  const resolvedEnd = end || toTime((startM + (estimateMins || fallbackDur)) % 1440);
  const endM = toMins(resolvedEnd);

  if (date < todayStr) {
    return { kind: 'entirely_past', start, end: resolvedEnd };
  }
  if (date > todayStr) {
    return { kind: 'future_or_flex' };
  }

  // Same date === todayStr
  const spansMidnight = endM <= startM;
  if (!spansMidnight && endM <= nowMins) {
    return { kind: 'entirely_past', start, end: resolvedEnd };
  }
  if (startM < nowMins && (spansMidnight || endM > nowMins)) {
    return { kind: 'ongoing_from_past', start, end: resolvedEnd };
  }

  return { kind: 'future_or_flex' };
}
