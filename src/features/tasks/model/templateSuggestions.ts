// PRD v0.3.62 Part A: Pure Template & Day-Close Gap Suggestions Engine
// Template frames and Day Close are NEVER treated as real tasks; they appear purely as suggestions inside empty time spans.
import type { DailyCardItem, TimeBlock } from '../../../types/index.ts';
import {
  DEFAULT_DURATION,
  MIN_GAP_MINS,
  durationOf,
  findGaps,
  mergeIntervals,
  toMins,
  toTime,
  type Gap,
} from '../../sticky/model/timeline.ts';

export const MIN_SUGGESTION_FREE_MINS = MIN_GAP_MINS; // 15 minutes

export interface DayCloseConfigInput {
  enabled: boolean;
  time: string;
  activeDays: number[];
  durationMins?: number;
}

export interface DayCloseOverrideInput {
  time?: string;
  endTime?: string;
  durationMins?: number;
  status?: string;
}

export interface OccupiedInterval {
  start: number;
  end: number;
}

export interface TemplateSuggestionItem {
  id: string;
  kind: 'template' | 'dayclose';
  title: string;
  freeStart: string;
  freeEnd: string;
  freeMins: number;
  suggestedDurationMins: number;
  slotStart: string;
  slotEnd: string;
  templateBlock?: TimeBlock;
}

export interface GapWithSuggestions extends Gap {
  isStandaloneSlot?: boolean;
  suggestions: TemplateSuggestionItem[];
}

function getDayOfWeek(dateStr: string): number {
  const [y, m, d] = (dateStr || '').split('-').map(Number);
  if (y && m && d) {
    return new Date(y, m - 1, d).getDay();
  }
  return new Date().getDay();
}

/**
 * Computes merged occupied minute intervals from real user tasks/events on a given day.
 * Ignores template blocks, dropped/carried items, and parallel tasks.
 */
export function computeOccupiedIntervals(
  realItems: DailyCardItem[] = [],
  defaultDurationMins: number = DEFAULT_DURATION
): OccupiedInterval[] {
  const spans: Array<{ start: number; end: number }> = [];
  const fallbackDur = defaultDurationMins > 0 ? defaultDurationMins : DEFAULT_DURATION;

  for (const it of realItems) {
    if (!it.start) continue;
    if ((it as DailyCardItem & { isTemplateBlock?: boolean }).isTemplateBlock) continue;
    if (it.status === 'dropped' || it.status === 'carried') continue;
    if (it.parallelOf || (it.extra as Record<string, unknown> | undefined)?.parallelOf) continue;

    const s = toMins(it.start);
    const dur = durationOf(it);
    const est = typeof (it.extra as Record<string, unknown> | undefined)?.estimateMins === 'number'
      ? Number((it.extra as Record<string, unknown>).estimateMins)
      : undefined;
    const resolvedDur = dur && dur > 0 ? dur : (est && est > 0 ? est : fallbackDur);
    let e = it.end ? toMins(it.end) : s + resolvedDur;
    if (e <= s) e = 1440;
    spans.push({ start: s, end: Math.min(1440, e) });
  }

  return mergeIntervals(spans).map(({ start, end }) => ({ start, end }));
}

/**
 * Subtracts all `occupied` intervals from `[frameStartMins, frameEndMins]` and retains
 * free contiguous segments of at least `minFreeMins` (default 15 minutes).
 */
export function subtractOccupiedIntervals(
  frameStartMins: number,
  frameEndMins: number,
  occupied: OccupiedInterval[],
  minFreeMins: number = MIN_SUGGESTION_FREE_MINS
): Array<{ start: number; end: number; mins: number }> {
  if (frameEndMins <= frameStartMins) return [];

  let cursor = frameStartMins;
  const free: Array<{ start: number; end: number; mins: number }> = [];

  for (const occ of occupied) {
    if (occ.end <= cursor) continue;
    if (occ.start >= frameEndMins) break;

    if (occ.start > cursor) {
      const gapEnd = Math.min(occ.start, frameEndMins);
      const mins = gapEnd - cursor;
      if (mins >= minFreeMins) {
        free.push({ start: cursor, end: gapEnd, mins });
      }
    }
    cursor = Math.max(cursor, occ.end);
    if (cursor >= frameEndMins) break;
  }

  if (cursor < frameEndMins) {
    const mins = frameEndMins - cursor;
    if (mins >= minFreeMins) {
      free.push({ start: cursor, end: frameEndMins, mins });
    }
  }

  return free;
}

export interface ComputeTemplateSuggestionsParams {
  date: string;
  realItems: DailyCardItem[];
  templateBlocks: TimeBlock[];
  dayCloseConfig?: DayCloseConfigInput;
  dayCloseOverrideForDate?: DayCloseOverrideInput;
  isDayClosed?: boolean;
  dismissedIds?: string[];
  nowMins?: number;
  minFreeMins?: number;
  defaultDurationMins?: number;
  dayCloseTitle?: string;
}

/**
 * Pure computation (PRD v0.3.62 A-10):
 * Computes all template and Day Close suggestions that have >= 15 free minutes
 * after subtracting real tasks/events on `date`.
 * When `nowMins` > 0 (e.g. today), clips free portions to `[nowMins, 1440]` if requested via `nowMins`.
 */
export function computeTemplateSuggestionsForDate(
  params: ComputeTemplateSuggestionsParams
): TemplateSuggestionItem[] {
  const {
    date,
    realItems,
    templateBlocks,
    dayCloseConfig,
    dayCloseOverrideForDate,
    isDayClosed = false,
    dismissedIds = [],
    nowMins,
    minFreeMins = MIN_SUGGESTION_FREE_MINS,
    defaultDurationMins = DEFAULT_DURATION,
    dayCloseTitle = 'Khép lại hôm nay',
  } = params;

  const occupied = computeOccupiedIntervals(realItems, defaultDurationMins);
  const dismissedSet = new Set(dismissedIds);
  const dayOfWeek = getDayOfWeek(date);
  const results: TemplateSuggestionItem[] = [];

  for (const b of templateBlocks || []) {
    if (!b.startTime) continue;
    if (b.id === 'b-user-dayclose' || b.id === 'b-ritual-close') continue;
    const isTpl = Boolean(
      b.isTemplateBlock ||
      b.blockKind === 'ritual' ||
      b.taskSource === 'template_schedule' ||
      b.id === 'b-10'
    );
    if (!isTpl) continue;
    if (dismissedSet.has(b.id)) continue;

    // Respect per-date materialized replacement or skip
    const dateOv = b.dailyOverrides?.[date];
    if (dateOv?.replacedBy) continue;
    if (dateOv?.status === 'dropped') continue;

    // Check configured weekday applicability if defined on template
    const extraDays = (b.extra as Record<string, unknown> | undefined)?.daysOfWeek;
    if (Array.isArray(extraDays) && extraDays.length > 0 && !extraDays.includes(dayOfWeek)) {
      continue;
    }

    const slotStartM = toMins(b.startTime);
    const fallbackDur = b.estimatedMinutes && b.estimatedMinutes > 0
      ? b.estimatedMinutes
      : (defaultDurationMins > 0 ? defaultDurationMins : DEFAULT_DURATION);
    let slotEndM = b.endTime ? toMins(b.endTime) : slotStartM + fallbackDur;
    if (slotEndM <= slotStartM) slotEndM = 1440;
    const intrinsicDur = Math.max(minFreeMins, slotEndM - slotStartM);

    const clipStart = typeof nowMins === 'number' && nowMins > 0 ? Math.max(slotStartM, nowMins) : slotStartM;
    const freeSegments = subtractOccupiedIntervals(clipStart, Math.min(1440, slotEndM), occupied, minFreeMins);

    for (const seg of freeSegments) {
      results.push({
        id: b.id,
        kind: 'template',
        title: b.title,
        freeStart: toTime(seg.start),
        freeEnd: toTime(seg.end),
        freeMins: seg.mins,
        suggestedDurationMins: Math.min(intrinsicDur, seg.mins),
        slotStart: b.startTime,
        slotEnd: toTime(slotEndM),
        templateBlock: b,
      });
    }
  }

  // Evaluate Day Close suggestion (PRD v0.3.62 A-6)
  if (
    dayCloseConfig?.enabled &&
    !isDayClosed &&
    !dismissedSet.has('b-user-dayclose') &&
    dayCloseOverrideForDate?.status !== 'dropped' &&
    dayCloseOverrideForDate?.status !== 'done'
  ) {
    const activeDays = dayCloseConfig.activeDays || [1, 2, 3, 4, 5, 6, 0];
    if (activeDays.includes(dayOfWeek)) {
      const closeTime = dayCloseOverrideForDate?.time || dayCloseConfig.time || '21:30';
      const rawDur = dayCloseOverrideForDate?.durationMins || dayCloseConfig.durationMins || 30;
      const dur = Math.max(minFreeMins, rawDur);
      const startM = toMins(closeTime);
      const endM = Math.min(1440, startM + dur);
      const clipStart = typeof nowMins === 'number' && nowMins > 0 ? Math.max(startM, nowMins) : startM;
      const freeSegments = subtractOccupiedIntervals(clipStart, endM, occupied, minFreeMins);

      if (freeSegments.length > 0) {
        const seg = freeSegments[0];
        results.push({
          id: 'b-user-dayclose',
          kind: 'dayclose',
          title: dayCloseTitle,
          freeStart: toTime(seg.start),
          freeEnd: toTime(seg.end),
          freeMins: seg.mins,
          suggestedDurationMins: Math.min(dur, seg.mins),
          slotStart: closeTime,
          slotEnd: toTime(endM),
        });
      }
    }
  }

  return results.sort((a, b) => toMins(a.freeStart) - toMins(b.freeStart));
}

/**
 * Returns the currently active template/day-close suggestion matching `nowMins`
 * (used by Clock idle card A-8 and gentle alarm check A-7).
 */
export function findCurrentTemplateSuggestion(
  params: Omit<ComputeTemplateSuggestionsParams, 'nowMins'> & { currentNowMins: number }
): TemplateSuggestionItem | undefined {
  const { currentNowMins, ...rest } = params;
  const all = computeTemplateSuggestionsForDate({
    ...rest,
    nowMins: undefined, // evaluate full frame against real occupied intervals
  });

  // Prefer template block suggestions first; then dayclose
  const matching = all.filter(s => {
    const startM = toMins(s.freeStart);
    const endM = toMins(s.freeEnd);
    return startM <= currentNowMins && currentNowMins < endM;
  });

  return matching.find(m => m.kind === 'template') || matching[0];
}

/**
 * Combines real inter-task gaps with template & Day Close suggestions.
 * Suggestions whose free window fits inside an existing gap attach to that gap;
 * suggestions falling in otherwise unanchored empty windows create standalone gap slots.
 */
export function computeGapsWithSuggestions(
  params: ComputeTemplateSuggestionsParams
): GapWithSuggestions[] {
  const realTimed = (params.realItems || []).filter(
    it => Boolean(it.start) && !(it as DailyCardItem & { isTemplateBlock?: boolean }).isTemplateBlock && it.status !== 'dropped' && it.status !== 'carried'
  );
  const effectiveNow = typeof params.nowMins === 'number' ? params.nowMins : 0;
  const baseGaps = findGaps(realTimed, effectiveNow);

  const enrichedGaps: GapWithSuggestions[] = baseGaps.map(g => ({
    ...g,
    isStandaloneSlot: false,
    suggestions: [],
  }));

  const suggestions = computeTemplateSuggestionsForDate(params);
  const standaloneBuckets = new Map<string, GapWithSuggestions>();

  for (const sug of suggestions) {
    const sugStartM = toMins(sug.freeStart);
    const sugEndM = toMins(sug.freeEnd);

    const hostGap = enrichedGaps.find(g => {
      const gs = toMins(g.start);
      const ge = toMins(g.end);
      return gs <= sugStartM && sugEndM <= ge;
    });

    if (hostGap) {
      hostGap.suggestions.push(sug);
    } else {
      const bucketKey = `${sug.freeStart}-${sug.freeEnd}`;
      const existing = standaloneBuckets.get(bucketKey);
      if (existing) {
        existing.suggestions.push(sug);
      } else {
        standaloneBuckets.set(bucketKey, {
          start: sug.freeStart,
          end: sug.freeEnd,
          mins: sug.freeMins,
          isStandaloneSlot: true,
          suggestions: [sug],
        });
      }
    }
  }

  return [...enrichedGaps, ...standaloneBuckets.values()].sort(
    (a, b) => toMins(a.start) - toMins(b.start)
  );
}
