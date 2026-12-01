// PRD FIX v0.3.28 Part A1: Unified Schedule Write Gateway
import type { TimeBlock, DailyCardItem } from '../../types';
import { timeToMinutes, minutesToTime, getDeviceTimeMinutes, getDeviceCalendarDate } from '../../core/clock/index.ts';

export interface ScheduleWriteContext {
  updateDailyCardItem: (id: string, patch: Partial<DailyCardItem>) => void | boolean;
  setBlocks: React.Dispatch<React.SetStateAction<TimeBlock[]>>;
  blocks?: TimeBlock[];
  dailyCardItems?: DailyCardItem[];
  dayCloseConfig?: { enabled: boolean; time: string; activeDays: number[]; durationMins?: number };
  dayCloseOverrides?: Record<string, { time: string; endTime?: string; durationMins?: number; status?: import('@/types').BlockStatus; count?: number; history?: Array<{ from: string; to: string; at: number }> }>;
  setDayCloseOverrides?: React.Dispatch<React.SetStateAction<Record<string, { time: string; endTime?: string; durationMins?: number; status?: import('@/types').BlockStatus; count?: number; history?: Array<{ from: string; to: string; at: number }> }>>>;
}

export interface ScheduleWriteResult {
  success: boolean;
  target?: 'block' | 'card' | 'dayclose' | 'not_found';
  error?: string;
}

/**
 * Unified schedule entry update:
 * - If id is b-user-dayclose or b-ritual-close: updates dayCloseOverrides for today.
 * - If id starts with 'dc-': updates the corresponding DailyCardItem in place
 *   (status, nextStep, end, and touchTimeMinutes -> extra.actualMinutes).
 * - Otherwise: updates blocks array via setBlocks.
 */
export function updateScheduleEntry(
  id: string,
  patch: Partial<TimeBlock>,
  ctx: ScheduleWriteContext
): ScheduleWriteResult {
  // Day-close ritual handler (PRD v0.3.36 Part E & v0.3.61 Part J5)
  if (id === 'b-user-dayclose' || id === 'b-ritual-close') {
    if (ctx.setDayCloseOverrides) {
      const targetDate = (patch as any).date || getDeviceCalendarDate();
      ctx.setDayCloseOverrides(prev => {
        const cur = prev[targetDate] || {};
        const newTime = patch.startTime || cur.time || ctx.dayCloseConfig?.time || '21:30';
        const explicitDur = (patch as any).durationMins ?? patch.estimatedMinutes;
        let newDuration = typeof explicitDur === 'number' && explicitDur > 0
          ? explicitDur
          : (cur.durationMins || ctx.dayCloseConfig?.durationMins || 15);
        let newEndTime = patch.endTime || cur.endTime;
        if (patch.startTime && patch.endTime) {
          const span = (timeToMinutes(patch.endTime) - timeToMinutes(patch.startTime) + 1440) % 1440;
          if (span > 0) newDuration = span;
        } else if (newDuration > 0 && newTime) {
          newEndTime = minutesToTime((timeToMinutes(newTime) + newDuration) % 1440);
        }
        const newStatus = patch.status !== undefined
          ? (patch.status === 'done' ? 'done' : patch.status === 'dropped' ? 'dropped' : 'planned')
          : (cur.status || 'planned');
        return {
          ...prev,
          [targetDate]: {
            ...cur,
            time: newTime,
            endTime: newEndTime,
            durationMins: newDuration,
            status: newStatus,
          },
        };
      });
    }
    return { success: true, target: 'dayclose' };
  }

  const cardExists = ctx.dailyCardItems?.some(it => it.id === id);
  const isCardItem = cardExists || id.startsWith('dc-');
  if (isCardItem) {
    if (ctx.dailyCardItems && !cardExists) {
      console.error(`[updateScheduleEntry] Item "${id}" not found in dailyCardItems.`);
      return { success: false, target: 'not_found', error: `Item "${id}" not found in dailyCardItems` };
    }
    const cardPatch: Partial<DailyCardItem> = {};
    if ((patch as any).date !== undefined) cardPatch.date = (patch as any).date;
    if (patch.title !== undefined) cardPatch.text = patch.title;
    if (patch.startTime !== undefined) cardPatch.start = patch.startTime;
    if (patch.endTime !== undefined) cardPatch.end = patch.endTime;
    if (patch.goalId !== undefined) cardPatch.goalId = patch.goalId;
    if (patch.goalName !== undefined) cardPatch.goalName = patch.goalName;
    if (patch.returnPoint !== undefined) cardPatch.nextStep = patch.returnPoint;
    if (patch.nextStep !== undefined) cardPatch.nextStep = patch.nextStep;
    if (patch.dodChecklist !== undefined) cardPatch.dodChecklist = patch.dodChecklist;
    if (patch.children !== undefined) cardPatch.children = patch.children;
    if (patch.extensions !== undefined) cardPatch.extensions = patch.extensions;
    if ((patch as any).parallelOf !== undefined) cardPatch.parallelOf = (patch as any).parallelOf;
    if (patch.extra && (patch.extra as any).parallelOf !== undefined) cardPatch.parallelOf = (patch.extra as any).parallelOf;

    if (patch.status !== undefined) {
      if (patch.status === 'done') {
        cardPatch.status = 'done';
        // PRD v0.3.36 Part A4: Việc xong phải luôn có end.
        // Khi một việc chuyển sang done mà chưa có end, ghi end = giờ bấm xong (nếu bấm trong khung) hoặc start + thời lượng (nếu bấm sau khung).
        const existing = ctx.dailyCardItems?.find(it => it.id === id);
        const curStart = patch.startTime || cardPatch.start || existing?.start;
        const curEnd = patch.endTime || cardPatch.end || existing?.end;
        if (curStart && !curEnd) {
          const startM = timeToMinutes(curStart);
          const estM = (typeof existing?.extra?.estimateMins === 'number' ? existing.extra.estimateMins : 30);
          const frameEndM = startM + estM;
          const itemDate = cardPatch.date || existing?.date;
          const isItemToday = !itemDate || itemDate === getDeviceCalendarDate();
          const nowM = getDeviceTimeMinutes();
          const resolvedEndM = (isItemToday && nowM >= startM && nowM <= frameEndM) ? nowM : frameEndM;
          cardPatch.end = minutesToTime(resolvedEndM % 1440);
        }
      } else if (patch.status === 'dropped') {
        cardPatch.status = 'dropped';
      } else if (patch.status === 'partly_done') {
        cardPatch.status = 'left';
        // When stopped or partly done, close end time to now (if today) or patch.endTime / frame end
        const existing = ctx.dailyCardItems?.find(it => it.id === id);
        const itemDate = cardPatch.date || existing?.date;
        const isItemToday = !itemDate || itemDate === getDeviceCalendarDate();
        if (patch.endTime) {
          cardPatch.end = patch.endTime;
        } else if (!isItemToday && (patch.startTime || cardPatch.start || existing?.start)) {
          const curStart = patch.startTime || cardPatch.start || existing?.start || '09:00';
          const estM = (typeof existing?.extra?.estimateMins === 'number' ? existing.extra.estimateMins : 30);
          cardPatch.end = minutesToTime((timeToMinutes(curStart) + estM) % 1440);
        } else {
          const nowM = getDeviceTimeMinutes();
          cardPatch.end = minutesToTime(nowM % 1440);
        }
      } else if (patch.status === 'auto_done') {
        cardPatch.status = 'auto_done';
      } else if (patch.status === 'awaiting_confirm') {
        cardPatch.status = 'awaiting_confirm';
      } else if (patch.status === 'in_progress') {
        cardPatch.status = 'in_progress';
      } else {
        cardPatch.status = 'open';
      }
    }

    if (patch.touchTimeMinutes !== undefined || patch.taskEndType !== undefined || patch.extra !== undefined || patch.type !== undefined || patch.status === 'partly_done' || patch.status === 'in_progress' || patch.status === 'done') {
      const existing = ctx.dailyCardItems?.find(it => it.id === id);
      const prevExtra = (existing?.extra as Record<string, unknown> | undefined) || {};
      const newExtra: Record<string, unknown> = {
        ...prevExtra,
        ...(patch.extra || {}),
      };
      if (patch.status === 'partly_done' || patch.status === 'done' || patch.status === 'dropped') {
        newExtra.startedAt = undefined;
      } else if (patch.status === 'in_progress' && typeof newExtra.startedAt !== 'number') {
        newExtra.startedAt = Date.now();
      }
      if (patch.touchTimeMinutes !== undefined) {
        newExtra.actualMinutes = patch.touchTimeMinutes;
      }
      if (patch.taskEndType !== undefined) {
        newExtra.taskEndType = patch.taskEndType;
      }
      if (patch.type !== undefined) {
        newExtra.blockType = patch.type;
      }
      cardPatch.extra = newExtra;
    }

    ctx.updateDailyCardItem(id, cardPatch);
    return { success: true, target: 'card' };
  } else {
    if (ctx.blocks && !ctx.blocks.some(b => b.id === id)) {
      console.error(`[updateScheduleEntry] Schedule entry "${id}" not found in blocks or dailyCardItems.`);
      return { success: false, target: 'not_found', error: `Schedule entry "${id}" not found in blocks or dailyCardItems` };
    }

    ctx.setBlocks(prev => prev.map(b => {
      if (b.id !== id) return b;
      const today = getDeviceCalendarDate();
      const isTemplateOrRitual = b.isTemplateBlock || b.blockKind === 'ritual';

      if (isTemplateOrRitual) {
        // v0.3.40 Part A3.1 & v0.3.61 Part J3: Root template block properties (including title!) MUST NEVER be mutated for today's runtime actions.
        // startTime, endTime, and status for today belong strictly inside dailyOverrides & dailyStatus.
        const prevOverrides = b.dailyOverrides?.[today] || {};
        const newStartTime = patch.startTime || prevOverrides.startTime || b.startTime;
        const newEndTime = patch.endTime || prevOverrides.endTime || b.endTime;
        const newStatus = patch.status !== undefined ? patch.status : (prevOverrides.status || b.status);
        const newOutcome = patch.timeboxEndOutcome || prevOverrides.outcome || b.timeboxEndOutcome;

        return {
          ...b,
          // Preserve root title, startTime, endTime, and status untouched!
          ...(patch.goalId !== undefined ? { goalId: patch.goalId, goalName: patch.goalName } : {}),
          ...(patch.milestoneId !== undefined ? { milestoneId: patch.milestoneId, milestoneName: patch.milestoneName } : {}),
          ...(patch.children !== undefined ? { children: patch.children } : {}),
          statusDate: today,
          dailyStatus: {
            ...(b.dailyStatus || {}),
            [today]: {
              status: newStatus,
              outcome: newOutcome,
              updatedAt: Date.now(),
            },
          },
          dailyOverrides: {
            ...(b.dailyOverrides || {}),
            [today]: {
              ...prevOverrides,
              startTime: newStartTime,
              endTime: newEndTime,
              status: newStatus,
              outcome: newOutcome,
            },
          },
          extra: patch.extra ? { ...(b.extra || {}), ...patch.extra } : b.extra,
        };
      }

      const updated = { ...b, ...patch };

      if (patch.status === 'done' && updated.startTime && !updated.endTime) {
        const startM = timeToMinutes(updated.startTime);
        const estM = updated.estimatedMinutes || 30;
        const frameEndM = startM + estM;
        const nowM = getDeviceTimeMinutes();
        const resolvedEndM = (nowM >= startM && nowM <= frameEndM) ? nowM : frameEndM;
        updated.endTime = minutesToTime(resolvedEndM % 1440);
      }
      return updated;
    }));

    return { success: true, target: 'block' };
  }
}
