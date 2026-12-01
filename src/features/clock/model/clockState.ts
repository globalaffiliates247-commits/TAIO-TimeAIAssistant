// PRD FIX v0.3.30 Part E1 & v0.3.61 Part I: Pure clockState function backed by resolveActiveTask
import type { TimeBlock, DailyCardItem } from '../../../types/index.ts';
import type { DayTemplateSlot } from '../../data-transfer/index.ts';
import { timeToMinutes, computeBlockStatus, getDeviceCalendarDate } from '../../../core/clock/index.ts';
import { resolveActiveTask } from './resolveActiveTask.ts';
import { findCurrentTemplateSuggestion, type TemplateSuggestionItem } from '../../tasks/model/templateSuggestions.ts';

export type ClockMode = 'task' | 'gap' | 'template_or_current';

export interface ClockStateResult {
  mode: ClockMode;
  title: string;
  subtitle: string;
  startedAt: number; // epoch ms
  endsAt: number;    // epoch ms
  remainingSeconds: number;
  isCountDown: boolean;
  isTemplateSuggestion?: boolean;
  suggestedTemplateBlock?: TimeBlock;
  suggestedTemplateItem?: TemplateSuggestionItem;
  suggestionText?: string | null;
  suggestionTemplateId?: string | null;
  runningTasks?: TimeBlock[];
  parallelTasks?: TimeBlock[];
  runningCount?: number;
  next?: {
    id: string;
    title: string;
    startTime: string;
  };
  block?: TimeBlock;
}

/**
 * Pure function to calculate clock state from scheduleBlocks and dayTemplate.
 * Delegates active task selection exclusively to `resolveActiveTask`.
 * Untouched template blocks (v0.3.62 A-8) NEVER become running tasks; when idle inside a free frame,
 * surfaces `suggestedTemplateItem` cleanly under the idle state.
 */
export function clockState(
  scheduleBlocks: TimeBlock[] = [],
  dayTemplate: DayTemplateSlot[] = [],
  now: Date = new Date(),
  lang: 'vi' | 'en' | string = 'vi',
  focusTaskId?: string | null,
  dailyCardItems: DailyCardItem[] = [],
  templateBlocks: TimeBlock[] = []
): ClockStateResult {
  const year = now.getFullYear();
  const month = now.getMonth();
  const date = now.getDate();
  const nowMs = now.getTime();
  const nowHours = now.getHours();
  const nowMinutes = now.getMinutes();
  const nowSeconds = now.getSeconds();
  const nowMinsExact = nowHours * 60 + nowMinutes + nowSeconds / 60;
  const nowMins = Math.floor(nowMinsExact);
  const todayStr = getDeviceCalendarDate(now);

  const curTimeStr = `${String(nowHours).padStart(2, '0')}:${String(nowMinutes).padStart(2, '0')}`;

  const helperToTimestamp = (timeStr: string, isNextDay = false): number => {
    const [h, m] = (timeStr || '00:00').split(':').map(Number);
    const d = new Date(year, month, date, h || 0, m || 0, 0, 0);
    if (isNextDay) d.setDate(d.getDate() + 1);
    return d.getTime();
  };

  // 1. Single source of truth for active task resolution (real user tasks ONLY)
  const resolution = resolveActiveTask(scheduleBlocks, focusTaskId, now, dailyCardItems);
  const inProgressBlock = resolution.activeTask;
  const todayCards = (dailyCardItems || []).filter(i => i.date === todayStr);
  const suggestedTemplateItem = !inProgressBlock
    ? findCurrentTemplateSuggestion({
        date: todayStr,
        realItems: todayCards,
        templateBlocks,
        currentNowMins: nowMins,
      })
    : undefined;
  const suggestedTemplateBlock = suggestedTemplateItem?.templateBlock;

  // 2. Next planned REAL task (PRD v0.3.63 A-6: NEVER include templates, rituals, or template_schedule frames)
  const nextPlannedBlock = (scheduleBlocks || [])
    .filter(b => {
      if (b.isTemplateBlock || b.blockKind === 'ritual' || b.taskSource === 'template_schedule') return false;
      if (b.id === 'b-10' || b.id === 'b-ritual-close' || b.id === 'b-user-dayclose') return false;
      if (b.date && b.date !== todayStr) return false;
      if (b.status === 'done' || b.status === 'dropped' || b.status === 'auto_done' || b.status === 'awaiting_confirm' || b.status === 'in_progress') return false;
      return computeBlockStatus(b, nowMins, todayStr) === 'planned' && timeToMinutes(b.startTime) >= nowMins;
    })
    .sort((a, b) => a.startTime.localeCompare(b.startTime))[0];

  // Case 1: Active Real Task
  if (inProgressBlock) {
    const extra = (inProgressBlock.extra as Record<string, unknown> | undefined) || {};
    const manuallyStartedAt = typeof extra.startedAt === 'number' ? extra.startedAt : undefined;

    const startMins = timeToMinutes(inProgressBlock.startTime);
    const endMins = timeToMinutes(inProgressBlock.endTime);
    const isOvernight = endMins <= startMins;

    const startedAt = manuallyStartedAt || helperToTimestamp(inProgressBlock.startTime);
    const endsAt = inProgressBlock.endTime
      ? helperToTimestamp(inProgressBlock.endTime, isOvernight)
      : (manuallyStartedAt ? manuallyStartedAt + (inProgressBlock.estimatedMinutes || 30) * 60000 : startedAt + 30 * 60000);
    const remainingSeconds = Math.max(0, Math.floor((endsAt - nowMs) / 1000));

    return {
      mode: 'task',
      title: inProgressBlock.title,
      subtitle: inProgressBlock.goalName || (lang === 'en' ? 'In progress' : 'Đang thực hiện'),
      startedAt,
      endsAt,
      remainingSeconds,
      isCountDown: inProgressBlock.taskEndType === 'timebox' || !inProgressBlock.taskEndType,
      isTemplateSuggestion: false,
      runningTasks: resolution.runningTasks,
      parallelTasks: resolution.parallelTasks,
      runningCount: resolution.runningCount,
      next: nextPlannedBlock ? {
        id: nextPlannedBlock.id,
        title: nextPlannedBlock.title,
        startTime: nextPlannedBlock.startTime,
      } : undefined,
      block: inProgressBlock,
    };
  }

  // Helper to determine the true start of a gap / untracked period
  const findGapStartMs = (): number => {
    const finishedBlocks = (scheduleBlocks || [])
      .filter(b => {
        if (b.status === 'dropped' || b.isTemplateBlock || b.blockKind === 'ritual') return false;
        const bEndMins = timeToMinutes(b.endTime);
        return bEndMins <= nowMins;
      })
      .sort((a, b) => timeToMinutes(b.endTime) - timeToMinutes(a.endTime));

    if (finishedBlocks.length > 0) {
      return helperToTimestamp(finishedBlocks[0].endTime);
    }

    if (Array.isArray(dayTemplate) && dayTemplate.length > 0) {
      const finishedSlots = dayTemplate
        .filter(s => timeToMinutes(s.end) <= nowMins)
        .sort((a, b) => timeToMinutes(b.end) - timeToMinutes(a.end));

      if (finishedSlots.length > 0) {
        return helperToTimestamp(finishedSlots[0].end);
      }

      const sortedSlots = [...dayTemplate].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
      const firstSlotMins = timeToMinutes(sortedSlots[0].start);
      if (firstSlotMins <= nowMins) {
        return helperToTimestamp(sortedSlots[0].start);
      }
    }

    const allValidBlocks = (scheduleBlocks || [])
      .filter(b => b.status !== 'dropped' && !b.isTemplateBlock)
      .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

    if (allValidBlocks.length > 0) {
      const firstBlockStartMins = timeToMinutes(allValidBlocks[0].startTime);
      if (firstBlockStartMins <= nowMins) {
        return helperToTimestamp(allValidBlocks[0].startTime);
      }
    }

    const fallbackHour = nowMins >= 480 ? '08:00' : '06:00';
    return helperToTimestamp(fallbackHour);
  };

  // Case 2: In a gap between tasks (or inside an untouched template block suggestion)
  if (nextPlannedBlock) {
    const nextStartMins = timeToMinutes(nextPlannedBlock.startTime);
    const endsAt = helperToTimestamp(nextPlannedBlock.startTime, nextStartMins < nowMins);
    const remainingSeconds = Math.max(0, Math.floor((endsAt - nowMs) / 1000));
    const startedAt = findGapStartMs();

    const remH = Math.floor(remainingSeconds / 3600);
    const remM = Math.floor((remainingSeconds % 3600) / 60);
    const timeFormatted = lang === 'en'
      ? (remH > 0 ? (remM > 0 ? `${remH}h${String(remM).padStart(2, '0')}` : `${remH}h`) : `${remM}m`)
      : (remH > 0 ? (remM > 0 ? `${remH}g${String(remM).padStart(2, '0')}` : `${remH}g`) : `${remM}p`);

    return {
      mode: 'gap',
      title: lang === 'en' ? 'Free' : 'Trống',
      subtitle: lang === 'en'
        ? `${timeFormatted} until: ${nextPlannedBlock.title}`
        : `${timeFormatted} nữa tới: ${nextPlannedBlock.title}`,
      startedAt,
      endsAt,
      remainingSeconds,
      isCountDown: true,
      isTemplateSuggestion: Boolean(suggestedTemplateItem),
      suggestedTemplateBlock,
      suggestedTemplateItem,
      suggestionText: suggestedTemplateItem?.title || null,
      suggestionTemplateId: suggestedTemplateItem?.templateBlock?.id || null,
      runningTasks: resolution.runningTasks,
      parallelTasks: resolution.parallelTasks,
      runningCount: resolution.runningCount,
      next: {
        id: nextPlannedBlock.id,
        title: nextPlannedBlock.title,
        startTime: nextPlannedBlock.startTime,
      },
      block: undefined,
    };
  }

  // Case 3: No more remaining REAL scheduled tasks today (PRD v0.3.63 A-6: never label template slots as "until <next task>")
  return {
    mode: 'template_or_current',
    title: curTimeStr,
    subtitle: lang === 'en' ? 'No remaining tasks today' : 'Hôm nay không còn việc',
    startedAt: findGapStartMs(),
    endsAt: helperToTimestamp('23:59', false),
    remainingSeconds: 0,
    isCountDown: false,
    isTemplateSuggestion: Boolean(suggestedTemplateItem),
    suggestedTemplateBlock,
    suggestedTemplateItem,
    suggestionText: suggestedTemplateItem?.title || null,
    suggestionTemplateId: suggestedTemplateItem?.templateBlock?.id || null,
    runningTasks: resolution.runningTasks,
    parallelTasks: resolution.parallelTasks,
    runningCount: resolution.runningCount,
  };
}

/**
 * Pure helper to list upcoming REAL tasks after `nowMins`, excluding templates, rituals, completed/dropped items.
 */
export function findUpcomingTasks(
  scheduleBlocks: TimeBlock[] = [],
  nowMins: number,
  limit: number = 3
): TimeBlock[] {
  const todayStr = getDeviceCalendarDate();
  return (scheduleBlocks || [])
    .filter(b => {
      if (b.isTemplateBlock || b.blockKind === 'ritual' || b.taskSource === 'template_schedule') return false;
      if (b.id === 'b-10' || b.id === 'b-ritual-close' || b.id === 'b-user-dayclose') return false;
      if (b.date && b.date !== todayStr) return false;
      if (b.status === 'done' || b.status === 'dropped' || b.status === 'auto_done' || b.status === 'awaiting_confirm') return false;
      return computeBlockStatus(b, nowMins, todayStr) === 'planned' && timeToMinutes(b.startTime) >= nowMins;
    })
    .sort((a, b) => a.startTime.localeCompare(b.startTime))
    .slice(0, limit);
}
