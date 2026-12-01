// PRD v0.3.61 Part I & C1: Single Source of Truth for Active & Running Tasks
import type { TimeBlock, DailyCardItem } from '../../../types/index.ts';
import {
  getDeviceCalendarDate,
  getDeviceTimeMinutes,
  timeToMinutes,
  computeBlockStatus,
} from '../../../core/clock/index.ts';

export interface ActiveTaskResolution {
  activeTask: TimeBlock | undefined;
  isTemplateSuggestion: boolean;
  runningTasks: TimeBlock[];
  parallelTasks: TimeBlock[];
  runningCount: number;
}

function getBlockStartedAt(b: TimeBlock): number | undefined {
  const extra = (b.extra as Record<string, unknown> | undefined) || {};
  return typeof extra.startedAt === 'number' ? extra.startedAt : undefined;
}

function resolveBlockDate(b: TimeBlock, cardMap: Map<string, DailyCardItem>): string | undefined {
  if (b.date) return b.date;
  const card = cardMap.get(b.id);
  if (card?.date) return card.date;
  if (b.statusDate) return b.statusDate;
  return undefined;
}

function computeBlockEndsAtMs(b: TimeBlock, now: Date, startedAt?: number): number {
  if (b.endTime) {
    const startMins = timeToMinutes(b.startTime || '00:00');
    const endMins = timeToMinutes(b.endTime);
    const isOvernight = b.startTime ? endMins <= startMins : false;
    const endD = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      Math.floor(endMins / 60),
      endMins % 60,
      0,
      0
    );
    if (isOvernight) endD.setDate(endD.getDate() + 1);
    return endD.getTime();
  }
  if (typeof startedAt === 'number') {
    const dur = b.estimatedMinutes && b.estimatedMinutes > 0 ? b.estimatedMinutes : 30;
    return startedAt + dur * 60000;
  }
  return 0;
}

/**
 * Pure single-source-of-truth resolver (PRD v0.3.61 Part I2 & I3 & C1):
 * - Strictly defines "running": real user task, status === 'in_progress', has startedAt, belongs to today, not past endTime.
 * - Order of selection:
 *   1. `focusTaskId` if it is still actively running.
 *   2. Actively running task with the LATEST `startedAt` (most recently pressed Play).
 *   3. Real user task scheduled right now (within startTime..endTime frame today).
 *   4. Background template block in frame right now (returned with `isTemplateSuggestion: true`).
 */
export function resolveActiveTask(
  scheduleBlocks: TimeBlock[] = [],
  focusTaskId?: string | null,
  now: Date = new Date(),
  dailyCardItems: DailyCardItem[] = []
): ActiveTaskResolution {
  const todayStr = getDeviceCalendarDate(now);
  const nowMs = now.getTime();
  const nowMins = getDeviceTimeMinutes(now);

  const cardMap = new Map<string, DailyCardItem>();
  for (const it of dailyCardItems) {
    cardMap.set(it.id, it);
  }

  // Strictly active user-started tasks (PRD v0.3.61 Part C1 & I4: NO +120m grace window)
  const runningTasks = (scheduleBlocks || [])
    .filter(b => {
      if (b.isTemplateBlock || b.blockKind === 'ritual') return false;
      if (b.status !== 'in_progress') return false;
      const startedAt = getBlockStartedAt(b);
      if (typeof startedAt !== 'number') return false;
      const blockDate = resolveBlockDate(b, cardMap);
      if (blockDate !== todayStr) return false;
      const endsAtMs = computeBlockEndsAtMs(b, now, startedAt);
      if (endsAtMs <= 0 || nowMs >= endsAtMs) return false;
      return true;
    })
    .sort((a, b) => (getBlockStartedAt(b) || 0) - (getBlockStartedAt(a) || 0));

  let activeTask: TimeBlock | undefined;
  let isTemplateSuggestion = false;

  // Rule 1: focusTaskId if still actively running
  if (focusTaskId) {
    const focused = runningTasks.find(t => t.id === focusTaskId);
    if (focused) {
      activeTask = focused;
    }
  }

  // Rule 2: latest startedAt among actively running tasks
  if (!activeTask && runningTasks.length > 0) {
    activeTask = runningTasks[0];
  }

  // Rule 3: Real user task whose scheduled time window covers `now` (not done/dropped/partly_done/auto_done)
  if (!activeTask) {
    const inFrameUserTasks = (scheduleBlocks || []).filter(b => {
      if (b.isTemplateBlock || b.blockKind === 'ritual') return false;
      if (
        b.status === 'done' ||
        b.status === 'dropped' ||
        b.status === 'partly_done' ||
        b.status === 'auto_done' ||
        b.status === 'awaiting_confirm'
      ) {
        return false;
      }
      const blockDate = resolveBlockDate(b, cardMap);
      if (blockDate && blockDate !== todayStr) return false;
      return computeBlockStatus(b, nowMins, todayStr) === 'in_progress';
    });
    if (inFrameUserTasks.length > 0) {
      activeTask = inFrameUserTasks[0];
    }
  }

  // Rule 4: Background template/ritual block in frame (returned ONLY as suggestion)
  if (!activeTask) {
    const inFrameTemplates = (scheduleBlocks || []).filter(b => {
      if (!b.isTemplateBlock && b.blockKind !== 'ritual') return false;
      if (b.dailyOverrides?.[todayStr]?.replacedBy) return false;
      if (b.status === 'done' || b.status === 'dropped' || b.status === 'partly_done') return false;
      return computeBlockStatus(b, nowMins, todayStr) === 'in_progress';
    });
    if (inFrameTemplates.length > 0) {
      activeTask = inFrameTemplates[0];
      isTemplateSuggestion = true;
    }
  }

  const parallelTasks = activeTask && !isTemplateSuggestion
    ? runningTasks.filter(t => t.id !== activeTask!.id)
    : [];

  return {
    activeTask,
    isTemplateSuggestion,
    runningTasks,
    parallelTasks,
    runningCount: runningTasks.length,
  };
}
