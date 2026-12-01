// PRD FIX v0.3.28 Part A1 & v0.3.61 Part J: Unified Today's Schedule (Single Source of Truth)
import type { TimeBlock, DailyCardItem } from '../../types/index.ts';
import { toMins, toTime, DEFAULT_DURATION } from '../sticky/model/timeline.ts';

/**
 * Pure function: build unified today's schedule from blocks and dailyCardItems.
 * - Keeps template blocks (unless replacedBy a detached DailyCardItem for `today`) and user-created blocks.
 * - Transforms each DailyCardItem of `today` with `start` into a TimeBlock preserving `date` and `recordSource`.
 * - Sorted by startTime ascending.
 */
export function buildTodaySchedule(
  blocks: TimeBlock[] = [],
  dailyCardItems: DailyCardItem[] = [],
  today: string,
  _dayCloseConfig?: { enabled: boolean; time: string; activeDays: number[]; durationMins?: number },
  _dayCloseOverrides?: Record<string, { time: string; endTime?: string; durationMins?: number; status?: import('@/types').BlockStatus; count?: number; history?: Array<{ from: string; to: string; at: number }> }>,
  defaultDurationMins: number = DEFAULT_DURATION
): TimeBlock[] {
  // 1. PRD v0.3.62 Part A1/A3: Schedule only contains REAL tasks (never template blocks or synthesized b-user-dayclose)
  const baseBlocks = (blocks || []).filter(b => {
    if (b.id.startsWith('dc-') || b.id === 'b-ritual-close' || b.id === 'b-user-dayclose') return false;
    const isTemplateOrRitual = Boolean(
      b.isTemplateBlock ||
      b.blockKind === 'ritual' ||
      b.taskSource === 'template_schedule' ||
      b.id === 'b-10'
    );
    if (isTemplateOrRitual) {
      return false;
    }
    if (b.date) {
      return b.date === today;
    }
    return b.statusDate === today;
  });

  // 2. Map today's timed daily card items to TimeBlock
  const todayItems = (dailyCardItems || []).filter(
    item => item.date === today && item.start && item.status !== 'dropped' && item.status !== 'carried'
  );

  const cardBlocks: TimeBlock[] = todayItems.map(item => {
    const start = item.start!;
    const fallbackDur = defaultDurationMins > 0 ? defaultDurationMins : DEFAULT_DURATION;
    const extra = (item.extra as Record<string, unknown> | undefined) || {};
    const estOverride = typeof extra.estimateMins === 'number' ? extra.estimateMins : fallbackDur;
    const end = item.end || toTime(toMins(start) + estOverride);
    const actualMinutes = typeof extra.actualMinutes === 'number' ? extra.actualMinutes : undefined;
    const taskEndType = (extra.taskEndType as TimeBlock['taskEndType']) || 'timebox';
    const estimateMins = typeof extra.estimateMins === 'number'
      ? extra.estimateMins
      : Math.max(5, (toMins(end) - toMins(start) + 1440) % 1440);

    let status: TimeBlock['status'] = 'planned';
    if (item.status === 'done') {
      status = 'done';
    } else if (item.status === 'auto_done') {
      status = 'auto_done';
    } else if (item.status === 'awaiting_confirm') {
      status = 'awaiting_confirm';
    } else if (item.status === 'left') {
      status = 'partly_done';
    } else if (item.status === 'dropped') {
      status = 'dropped';
    } else if (item.status === 'in_progress') {
      // PRD v0.3.61 Part I & C: Require explicit in_progress (startedAt still checked in resolveActiveTask)
      status = 'in_progress';
    }

    const chosenType = (extra.blockType as TimeBlock['type']) || undefined;
    const resolvedType: TimeBlock['type'] = chosenType || (item.goalId ? 'deep' : 'personal');

    return {
      id: item.id,
      title: item.text,
      date: item.date,
      startTime: start,
      endTime: end,
      type: resolvedType,
      status,
      goalId: item.goalId,
      goalName: item.goalName,
      milestoneId: item.milestoneId,
      milestoneName: item.milestoneName,
      returnPoint: item.nextStep,
      nextStep: item.nextStep,
      touchTimeMinutes: actualMinutes,
      estimatedMinutes: estimateMins,
      taskSource: 'sticky_day_sheet',
      taskEndType,
      dodChecklist: item.dodChecklist,
      children: item.children,
      extensions: item.extensions,
      snoozeCount: item.snoozeCount,
      snoozeHistory: item.snoozeHistory,
      parallelOf: item.parallelOf,
      extra: {
        ...(item.extra || {}),
        recordSource: item.recordSource || extra.recordSource,
        isDefaultEstimate: item.isDefaultEstimate ?? extra.isDefaultEstimate,
        typeExplicitlyChosen: Boolean(chosenType),
      },
    };
  });

  // 3. Combine and sort by startTime
  const all = [...baseBlocks, ...cardBlocks];
  return all.sort((a, b) => toMins(a.startTime) - toMins(b.startTime));
}
