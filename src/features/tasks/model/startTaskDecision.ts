// PRD v0.3.61 Part A: Pure Start-Task Decision State Machine (Eliminates Overrun & Past-Time Modal Loops)
import type { DailyCardItem, TimeBlock } from '../../../types/index.ts';
import { toMins, toTime, DEFAULT_DURATION } from '../../sticky/model/timeline.ts';

export interface StartTaskDecisionOptions {
  mode?: 'replace' | 'parallel';
  alreadyRunningConfirmed?: boolean;
  keepOriginalTime?: boolean;
  pastTimeConfirmed?: boolean;
  fitGap?: boolean;
  overrunConfirmed?: boolean;
}

export type StartTaskModalType = 'already_running' | 'past_time' | 'overrun';

export type StartTaskDecisionResult =
  | {
      outcome: 'prompt';
      modalType: StartTaskModalType;
      runningTask?: TimeBlock;
      nextTask?: TimeBlock;
      gapMins?: number;
      overrunMins?: number;
      preservedOptions: StartTaskDecisionOptions;
    }
  | {
      outcome: 'start';
      durationMins: number;
      effectiveStart: string;
      effectiveEnd: string;
      shouldReplaceRunning: boolean;
      isParallel: boolean;
      preservedOptions: StartTaskDecisionOptions;
    };

export function evaluateStartTaskStep(params: {
  item: DailyCardItem;
  options?: StartTaskDecisionOptions;
  activeRunningTask?: TimeBlock;
  scheduleBlocks: TimeBlock[];
  nowMins: number;
  defaultDurationMins?: number;
}): StartTaskDecisionResult {
  const { item, activeRunningTask, scheduleBlocks, nowMins } = params;
  const opts: StartTaskDecisionOptions = { ...(params.options || {}) };
  const fallbackDur = params.defaultDurationMins && params.defaultDurationMins > 0
    ? params.defaultDurationMins
    : DEFAULT_DURATION;
  const startHM = toTime(nowMins);

  // Step 1: Check if another real task is actively running
  const isRealRunningTask = Boolean(
    activeRunningTask &&
    !activeRunningTask.isTemplateBlock &&
    activeRunningTask.blockKind !== 'ritual' &&
    activeRunningTask.id !== item.id
  );
  if (isRealRunningTask && !opts.mode && !opts.alreadyRunningConfirmed) {
    return {
      outcome: 'prompt',
      modalType: 'already_running',
      runningTask: activeRunningTask,
      preservedOptions: opts,
    };
  }

  // Step 1b: Check if item has a scheduled start time already in the past
  const isPastScheduledStart = Boolean(item.start && toMins(item.start) < nowMins);
  if (isPastScheduledStart && !opts.pastTimeConfirmed && opts.keepOriginalTime === undefined) {
    return {
      outcome: 'prompt',
      modalType: 'past_time',
      preservedOptions: opts,
    };
  }

  // Step 2: Calculate intrinsic estimated duration & upcoming gap
  const itemDur = item.start && item.end
    ? ((toMins(item.end) - toMins(item.start) + 1440) % 1440 || undefined)
    : undefined;
  const extraEst = (item.extra as Record<string, unknown> | undefined)?.estimateMins as number | undefined;
  const estDur = itemDur || (typeof extraEst === 'number' && extraEst > 0 ? extraEst : undefined);

  const upcoming = (scheduleBlocks || [])
    .filter(b =>
      b.id !== item.id &&
      b.id !== activeRunningTask?.id &&
      b.status !== 'done' &&
      b.status !== 'dropped' &&
      b.status !== 'auto_done' &&
      b.status !== 'awaiting_confirm' &&
      toMins(b.startTime) > nowMins
    )
    .sort((a, b) => a.startTime.localeCompare(b.startTime))[0];

  const gapMins = upcoming ? (toMins(upcoming.startTime) - nowMins) : undefined;

  // Step 3: Overrun check (ONLY if neither fitGap nor overrunConfirmed is resolved, and not keeping past original window without moving to now)
  const effectiveMoveToNow = !opts.keepOriginalTime;
  if (
    effectiveMoveToNow &&
    opts.fitGap === undefined &&
    !opts.overrunConfirmed &&
    !opts.mode &&
    estDur &&
    gapMins !== undefined &&
    gapMins > 0 &&
    estDur > gapMins
  ) {
    return {
      outcome: 'prompt',
      modalType: 'overrun',
      nextTask: upcoming,
      overrunMins: estDur - gapMins,
      gapMins,
      preservedOptions: opts,
    };
  }

  // Step 4: Final duration resolution
  let dur = fallbackDur;
  if (opts.fitGap === true && gapMins !== undefined && gapMins > 0) {
    dur = gapMins;
  } else if (estDur) {
    dur = estDur;
  } else if (gapMins !== undefined && gapMins > 0) {
    dur = gapMins;
  }

  const effectiveStart = (opts.keepOriginalTime && item.start) ? item.start : startHM;
  let effectiveEnd: string;
  if (opts.keepOriginalTime && opts.fitGap !== true) {
    // PRD v0.3.63 A-5: Keep original start time, and set end = max(placedEnd, now + remainingDuration)
    const placedEndMins = item.end ? toMins(item.end) : (toMins(effectiveStart) + dur);
    const remainingDur = placedEndMins > nowMins
      ? Math.max(0, placedEndMins - nowMins)
      : dur;
    const targetEndMins = Math.max(placedEndMins, nowMins + remainingDur);
    effectiveEnd = toTime(targetEndMins % 1440);
  } else {
    effectiveEnd = toTime((toMins(effectiveStart) + dur) % 1440);
  }

  return {
    outcome: 'start',
    durationMins: dur,
    effectiveStart,
    effectiveEnd,
    shouldReplaceRunning: opts.mode === 'replace' && Boolean(activeRunningTask),
    isParallel: opts.mode === 'parallel',
    preservedOptions: opts,
  };
}
