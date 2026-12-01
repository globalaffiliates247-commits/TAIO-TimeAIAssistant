import { useState, useEffect } from 'react';
import type { BlockStatus, TimeBlock } from '../../types/index.ts';
export * from './desktopBridge.ts';

/**
 * Single source of truth for device clock, local calendar dates,
 * dynamic block status computation, and non-past slot finding (PRD v0.3.22 - B31).
 */

export function timeToMinutes(timeStr: string): number {
  if (!timeStr) return 0;
  const [h, m] = timeStr.split(':').map((v) => parseInt(v, 10) || 0);
  return h * 60 + m;
}

export function minutesToTime(minutes: number): string {
  const norm = Math.max(0, Math.min(24 * 60 - 1, Math.floor(minutes)));
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getDeviceNow(): Date {
  return new Date();
}

export function getDeviceTimeMinutes(d: Date = getDeviceNow()): number {
  return d.getHours() * 60 + d.getMinutes();
}

export function getDeviceTimeString(d: Date = getDeviceNow()): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Return YYYY-MM-DD according to local device calendar (NOT UTC!).
 * In GMT+7, toISOString().split('T')[0] would mistakenly shift back to previous date before 07:00 AM.
 */
export function getDeviceCalendarDate(d: Date = getDeviceNow()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const VIETNAMESE_WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const ENGLISH_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ENGLISH_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function getWeekdayShort(d: Date = getDeviceNow(), lang: 'vi' | 'en' = 'vi'): string {
  return lang === 'en' ? ENGLISH_WEEKDAYS[d.getDay()] : VIETNAMESE_WEEKDAYS[d.getDay()];
}

/**
 * e.g. "Hôm nay · T2 9/11" or "Today · Mon, Nov 9"
 */
export function getTodayLabelWithWeekday(d: Date = getDeviceNow(), lang: 'vi' | 'en' = 'vi'): string {
  const weekday = getWeekdayShort(d, lang);
  const day = d.getDate();
  const month = d.getMonth() + 1;
  if (lang === 'en') {
    return `Today · ${weekday}, ${ENGLISH_MONTHS[month - 1]} ${day}`;
  }
  return `Hôm nay · ${weekday} ${day}/${month}`;
}

/**
 * e.g. "Tuần này · 9–15/11" (Monday through Sunday)
 */
export function getWeekLabelWithRange(d: Date = getDeviceNow()): string {
  const current = new Date(d);
  const dayOfWeek = current.getDay(); // 0 is Sunday, 1 is Monday
  // In VN, week starts on Monday
  const distanceToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(current);
  monday.setDate(current.getDate() + distanceToMonday);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const mDay = monday.getDate();
  const sDay = sunday.getDate();
  const sMonth = sunday.getMonth() + 1;

  if (monday.getMonth() === sunday.getMonth()) {
    return `Tuần này · ${mDay}–${sDay}/${sMonth}`;
  }
  const mMonth = monday.getMonth() + 1;
  return `Tuần này · ${mDay}/${mMonth}–${sDay}/${sMonth}`;
}

/**
 * Dynamic block status (PRD B31):
 * Never stored; computed dynamically from device clock.
 * User outcomes (done, partly_done, dropped) are preserved.
 */
export function computeBlockStatus(
  block: {
    id?: string;
    title?: string;
    startTime: string;
    endTime: string;
    status?: BlockStatus;
    timeboxEndOutcome?: string;
    isTemplateBlock?: boolean;
    blockKind?: string;
    date?: string;
    statusDate?: string;
    dailyStatus?: Record<string, { status: BlockStatus; outcome?: string }>;
    dailyOverrides?: Record<string, { startTime?: string; endTime?: string; status?: BlockStatus; outcome?: string }>;
  },
  nowMinutes: number = getDeviceTimeMinutes(),
  currentDate: string = getDeviceCalendarDate()
): BlockStatus {
  const isTemplateOrRitual = Boolean(
    block.isTemplateBlock || 
    block.blockKind === 'ritual' || 
    block.id === 'b-user-dayclose' || 
    block.id === 'b-ritual-close' || 
    block.id === 'b-10'
  );

  let effectiveStatus = block.status;
  let effectiveOutcome = block.timeboxEndOutcome;

  // PRD v0.3.36 Part E: Template blocks and rituals have per-date status.
  // Stored done/dropped status from yesterday must NOT carry over to today.
  if (isTemplateOrRitual) {
    if (block.dailyOverrides && block.dailyOverrides[currentDate]?.status) {
      effectiveStatus = block.dailyOverrides[currentDate].status;
      effectiveOutcome = block.dailyOverrides[currentDate].outcome;
    } else if (block.dailyStatus && block.dailyStatus[currentDate]) {
      effectiveStatus = block.dailyStatus[currentDate].status;
      effectiveOutcome = block.dailyStatus[currentDate].outcome;
    } else if (block.statusDate) {
      if (block.statusDate !== currentDate) {
        effectiveStatus = 'planned';
        effectiveOutcome = undefined;
      }
    } else {
      // Legacy template block with no statusDate (e.g. b-ritual-close with status: 'done' from prior session)
      effectiveStatus = 'planned';
      effectiveOutcome = undefined;
    }
  }

  // If user explicitly checked in, respect user outcome
  if (effectiveOutcome === 'done_on_time' || effectiveOutcome === 'done_over_time') {
    return 'done';
  }
  if (effectiveStatus === 'done' || effectiveStatus === 'partly_done' || effectiveStatus === 'dropped' || effectiveStatus === 'auto_done' || effectiveStatus === 'awaiting_confirm') {
    return effectiveStatus;
  }

  // PRD v0.3.56 Phần A4: If block belongs to another day, never return in_progress
  if (block.date && block.date !== currentDate) {
    return 'planned';
  }
  if (!isTemplateOrRitual && !block.date && block.statusDate && block.statusDate !== currentDate) {
    return 'planned';
  }

  const start = timeToMinutes(block.startTime);
  const end = timeToMinutes(block.endTime);

  if (nowMinutes < start) {
    return 'planned';
  }
  if (nowMinutes >= start && nowMinutes < end) {
    return 'in_progress';
  }

  // nowMinutes >= end
  // PRD v0.3.33 Part F1.3 / v0.3.36 Part E: Fixed template blocks (eating, sleeping, commute)
  // auto-complete as done when timebox ends without prompt, EXCEPT Day Close ritual
  const isCloseDayRitual = 
    block.id === 'b-user-dayclose' || 
    block.id === 'b-ritual-close' || 
    (Boolean(block.title) && (block.title!.toLowerCase().includes('khép') || block.title!.toLowerCase().includes('đóng ngày')));

  if (isTemplateOrRitual && !isCloseDayRitual) {
    return 'done';
  }

  return 'unconfirmed';
}

export function getBlockStatusDisplay(status: BlockStatus, language: 'vi' | 'en' | string = 'vi'): {
  label: string;
  badgeClass: string;
  dotColor: string;
} {
  const isEn = language === 'en';
  switch (status) {
    case 'in_progress':
      return {
        label: isEn ? '● In Progress' : '● Đang diễn ra',
        badgeClass: 'bg-emerald-50 text-emerald-950 border border-emerald-300 font-semibold',
        dotColor: 'bg-emerald-600',
      };
    case 'unconfirmed':
      return {
        label: isEn ? 'Awaiting Confirm' : 'Chờ xác nhận',
        badgeClass: 'bg-amber-50 text-amber-950 border border-amber-300 font-semibold',
        dotColor: 'bg-amber-600',
      };
    case 'done':
      return {
        label: isEn ? 'Done' : 'Đã xong',
        badgeClass: 'bg-slate-100 text-slate-800 border border-slate-300 font-medium',
        dotColor: 'bg-emerald-600',
      };
    case 'auto_done':
      return {
        label: isEn ? 'Auto-logged' : 'Ghi hộ',
        badgeClass: 'bg-slate-100 text-slate-600 border border-dashed border-slate-300 font-medium',
        dotColor: 'bg-slate-400',
      };
    case 'awaiting_confirm':
      return {
        label: isEn ? 'Awaiting Confirm' : 'Chờ xác nhận',
        badgeClass: 'bg-amber-50 text-amber-900 border border-dashed border-amber-300 font-semibold',
        dotColor: 'bg-amber-500',
      };
    case 'partly_done':
      return {
        label: isEn ? 'Partly Done' : 'Xong 1 phần',
        badgeClass: 'bg-blue-50 text-blue-950 border border-blue-300 font-semibold',
        dotColor: 'bg-blue-600',
      };
    case 'dropped':
      return {
        label: isEn ? 'Not Done' : 'Chưa làm',
        badgeClass: 'bg-rose-50 text-rose-950 border border-rose-300 font-medium',
        dotColor: 'bg-rose-600',
      };
    case 'extended':
      return {
        label: isEn ? 'Extended' : 'Đã gia hạn',
        badgeClass: 'bg-indigo-50 text-indigo-950 border border-indigo-300 font-medium',
        dotColor: 'bg-indigo-600',
      };
    case 'planned':
    default:
      return {
        label: isEn ? 'Upcoming' : 'Sắp tới',
        badgeClass: 'bg-sky-50 text-sky-800 border border-sky-300 font-semibold',
        dotColor: 'bg-sky-500',
      };
  }
}

export interface SlotFinderOptions {
  durationMins: number;
  blocks: TimeBlock[];
  nowMinutes?: number;
  bedtime?: string; // default "23:00"
  earliestTomorrow?: string; // default "08:00"
}

export interface SlotFinderResult {
  found: boolean;
  startTime?: string;
  endTime?: string;
  reason?: string;
  tomorrowEarliest?: string;
}

/**
 * Finds next free slot today.
 * PRD B31 Rule: NEVER suggest past hours. Minimum start = now + 5 min (rounded up to 5 min).
 * If today has no slots before bedtime:
 * return { found: false, reason: "Hôm nay đã hết khung trống", tomorrowEarliest: "08:00" }.
 */
export function findNextFreeSlot({
  durationMins,
  blocks,
  nowMinutes = getDeviceTimeMinutes(),
  bedtime = '23:00',
  earliestTomorrow = '08:00',
}: SlotFinderOptions): SlotFinderResult {
  const duration = Math.max(15, durationMins || 30);
  // Min start is now + 5 minutes, rounded up to next 5-min mark
  const earliestPossible = Math.ceil((nowMinutes + 5) / 5) * 5;
  const bedtimeMinutes = timeToMinutes(bedtime);

  // If already past bedtime or not enough room before bedtime
  if (earliestPossible + duration > bedtimeMinutes) {
    return {
      found: false,
      reason: 'Hôm nay đã hết khung trống',
      tomorrowEarliest: earliestTomorrow,
    };
  }

  // Sort existing blocks by start time
  const sortedBlocks = [...blocks]
    .map((b) => ({
      start: timeToMinutes(b.startTime),
      end: timeToMinutes(b.endTime),
    }))
    .filter((b) => b.end > earliestPossible)
    .sort((a, b) => a.start - b.start);

  let candidateStart = earliestPossible;

  for (const b of sortedBlocks) {
    // If candidate slot finishes before this block starts, we found a free slot!
    if (candidateStart + duration <= b.start) {
      if (candidateStart + duration <= bedtimeMinutes) {
        return {
          found: true,
          startTime: minutesToTime(candidateStart),
          endTime: minutesToTime(candidateStart + duration),
        };
      }
    }
    // Otherwise advance candidateStart past this block
    if (b.end > candidateStart) {
      // align to 5 mins
      candidateStart = Math.ceil(b.end / 5) * 5;
    }
  }

  // After all blocks, check if there's room before bedtime
  if (candidateStart + duration <= bedtimeMinutes) {
    return {
      found: true,
      startTime: minutesToTime(candidateStart),
      endTime: minutesToTime(candidateStart + duration),
    };
  }

  return {
    found: false,
    reason: 'Hôm nay đã hết khung trống',
    tomorrowEarliest: earliestTomorrow,
  };
}

/**
 * Hook to keep live clock synchronized across the application.
 * Updates every minute and instantly on tab visibility / focus.
 */
export function useDeviceClock() {
  const [now, setNow] = useState<Date>(() => getDeviceNow());

  useEffect(() => {
    const update = () => setNow(getDeviceNow());

    // Update immediately on mount
    update();

    // Check every 15 seconds to ensure we hit minute transitions promptly
    const interval = setInterval(update, 15000);

    const onVisibilityOrFocus = () => {
      if (!document.hidden) {
        update();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, []);

  const nowMinutes = getDeviceTimeMinutes(now);
  const timeString = getDeviceTimeString(now);
  const calendarDate = getDeviceCalendarDate(now);
  const todayLabel = getTodayLabelWithWeekday(now);
  const weekLabel = getWeekLabelWithRange(now);

  return {
    now,
    nowMinutes,
    timeString,
    calendarDate,
    todayLabel,
    weekLabel,
  };
}
