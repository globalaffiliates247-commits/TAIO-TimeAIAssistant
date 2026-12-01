// TAIO Time App — Closed Days Store & Helpers (PRD v0.3.33 Part B & v0.3.61 Part E)
import type { ClosedDayRecord, ClosedDaysMap } from '../../../types/index.ts';

export type { ClosedDayRecord, ClosedDaysMap };

export const CLOSED_DAYS_STORAGE_KEY = 'taio_closed_days';

export function getDayCloseStatus(closedDays: ClosedDaysMap, date: string): 'unclosed' | 'closed' | 'skipped' {
  const rec = closedDays?.[date];
  if (!rec) return 'unclosed';
  if (rec.status === 'skipped' || rec.method === 'skipped') return 'skipped';
  return 'closed'; // legacy records without `status` default to 'closed'
}

/** True if day was explicitly closed (status === 'closed' or legacy record). */
export function isDayClosed(closedDays: ClosedDaysMap, date: string): boolean {
  return getDayCloseStatus(closedDays, date) === 'closed';
}

/** True if day is either closed OR skipped (so auto-prompts stop nagging). */
export function isDayHandled(closedDays: ClosedDaysMap, date: string): boolean {
  return getDayCloseStatus(closedDays, date) !== 'unclosed';
}

export function markDayClosed(
  current: ClosedDaysMap,
  date: string,
  method: 'manual' | 'auto' | 'skipped' = 'manual'
): ClosedDaysMap {
  return {
    ...current,
    [date]: {
      date,
      closedAt: Date.now(),
      method,
      status: method === 'skipped' ? 'skipped' : 'closed',
    },
  };
}
