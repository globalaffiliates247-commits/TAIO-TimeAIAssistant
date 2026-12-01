// TAIO Time App — Day to Close Determination (PRD v0.3.33 Part B & v0.3.61 Part G)
import type { DailyCardItem } from '../../../types/index.ts';
import { getDeviceCalendarDate } from '../../../core/clock/index.ts';
import { isDayHandled, type ClosedDaysMap } from './closedDays.ts';

const VIETNAMESE_WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const ENGLISH_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatDayCloseTitle(dateStr: string, isVi: boolean = true): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(y, (m || 1) - 1, d || 1);
  const wd = isVi ? VIETNAMESE_WEEKDAYS[dateObj.getDay()] : ENGLISH_WEEKDAYS[dateObj.getDay()];
  if (isVi) {
    return `Khép lại ${wd} ${d}/${m}`;
  }
  return `Wrap Up ${wd} ${m}/${d}`;
}

export function getPreviousDay(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const prev = new Date(y, (m || 1) - 1, (d || 1) - 1);
  const py = prev.getFullYear();
  const pm = String(prev.getMonth() + 1).padStart(2, '0');
  const pd = String(prev.getDate()).padStart(2, '0');
  return `${py}-${pm}-${pd}`;
}

export function getNextCalendarDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const next = new Date(y, (m || 1) - 1, (d || 1) + 1);
  return getDeviceCalendarDate(next);
}

export interface DayToCloseResult {
  targetDate: string;
  isPastDay: boolean; // targetDate < today
  hasUnfinishedTasks: boolean;
  unfinishedItems: DailyCardItem[];
  allDayItems: DailyCardItem[];
}

function buildResultForDate(dailyCardItems: DailyCardItem[], date: string, today: string): DayToCloseResult {
  const allDayItems = dailyCardItems.filter(i => i.date === date && i.status !== 'dropped' && i.status !== 'carried');
  const unfinishedItems = allDayItems.filter(
    i => i.status !== 'done' && i.status !== 'auto_done'
  );
  return {
    targetDate: date,
    isPastDay: date < today,
    hasUnfinishedTasks: unfinishedItems.length > 0,
    unfinishedItems,
    allDayItems,
  };
}

/**
 * Finds the most relevant date to close (PRD v0.3.61 Part G4):
 * - If `preferredDate` is supplied, ALWAYS honor it without recalculating!
 * - If `nowMins < closeTargetMins` (before today's close window), prefer the nearest unclosed past day first!
 * - Otherwise return nearest unclosed/unskipped date from today backwards that has items.
 */
export function findDayToClose(
  dailyCardItems: DailyCardItem[],
  closedDays: ClosedDaysMap,
  today: string = getDeviceCalendarDate(),
  options?: {
    preferredDate?: string | null;
    nowMins?: number;
    closeTargetMins?: number;
  }
): DayToCloseResult | null {
  if (options?.preferredDate) {
    return buildResultForDate(dailyCardItems, options.preferredDate, today);
  }

  const datesWithItems = Array.from(
    new Set(dailyCardItems.filter(i => i.status !== 'dropped' && i.status !== 'carried').map(i => i.date))
  ).sort().reverse(); // newest first

  const isBeforeEveningWindow =
    typeof options?.nowMins === 'number' &&
    typeof options?.closeTargetMins === 'number' &&
    options.nowMins < options.closeTargetMins;

  if (isBeforeEveningWindow) {
    for (const date of datesWithItems) {
      if (date >= today) continue;
      if (!isDayHandled(closedDays, date)) {
        return buildResultForDate(dailyCardItems, date, today);
      }
    }
  }

  for (const date of datesWithItems) {
    if (date > today) continue; // Skip future dates
    if (!isDayHandled(closedDays, date)) {
      return buildResultForDate(dailyCardItems, date, today);
    }
  }

  return null;
}

/**
 * Determines whether the full Close Day modal should be automatically prompted.
 */
export function shouldAutoPromptCloseModal(
  targetDate: string,
  today: string,
  nowMinutes: number,
  bedtimeMinutes: number = 22 * 60 + 30,
  lastScheduledEndMins?: number
): boolean {
  if (targetDate < today) {
    return false;
  }
  if (targetDate > today) return false;

  const eveningThreshold = Math.max(bedtimeMinutes - 120, lastScheduledEndMins ?? 20 * 60);
  return nowMinutes >= eveningThreshold;
}
