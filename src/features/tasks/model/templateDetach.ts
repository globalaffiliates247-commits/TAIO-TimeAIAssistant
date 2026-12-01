// PRD v0.3.61 Part J: Materialize a fixed template block into a real DailyCardItem when touched.
import type { DailyCardItem, TimeBlock, BlockType, ItemStatus } from '../../../types/index.ts';
import { toMins, toTime, DEFAULT_DURATION } from '../../sticky/model/timeline.ts';

export interface MaterializeTemplateInput {
  templateId: string;
  templateTitle: string;
  templateStart?: string;
  templateEnd?: string;
  templateEstimatedMinutes?: number;
  templateType?: BlockType;
  goalId?: string;
  goalName?: string;
  milestoneId?: string;
  milestoneName?: string;
  date: string;
  overrideText?: string;
  overrideStart?: string;
  overrideDurationMins?: number;
  overrideStatus?: ItemStatus;
  overrideExtra?: Record<string, unknown>;
  defaultDurationMins?: number;
  nowTs?: number;
}

export interface MaterializeTemplateResult {
  newItem: DailyCardItem;
  templateId: string;
  date: string;
  durationMins: number;
}

/**
 * Pure helper (PRD v0.3.61 Part J3 & J4):
 * Computes the intrinsic duration of a template block (NEVER gap to next task),
 * creates a concrete DailyCardItem for `date`, and returns the metadata to mark
 * `blocks[templateId].dailyOverrides[date].replacedBy = newItem.id`.
 */
export function materializeTemplateAsDailyCard(
  input: MaterializeTemplateInput
): MaterializeTemplateResult {
  const nowTs = input.nowTs ?? Date.now();
  const fallbackDur = input.defaultDurationMins && input.defaultDurationMins > 0
    ? input.defaultDurationMins
    : DEFAULT_DURATION;

  let intrinsicDur = fallbackDur;
  if (input.templateStart && input.templateEnd) {
    const span = (toMins(input.templateEnd) - toMins(input.templateStart) + 1440) % 1440;
    if (span > 0) intrinsicDur = span;
  } else if (typeof input.templateEstimatedMinutes === 'number' && input.templateEstimatedMinutes > 0) {
    intrinsicDur = input.templateEstimatedMinutes;
  }

  const dur = (typeof input.overrideDurationMins === 'number' && input.overrideDurationMins > 0)
    ? input.overrideDurationMins
    : intrinsicDur;

  const start = input.overrideStart || input.templateStart || '09:00';
  const end = toTime(toMins(start) + dur);
  const text = (input.overrideText !== undefined && input.overrideText.trim())
    ? input.overrideText.trim()
    : input.templateTitle;

  const newId = `dc-${nowTs}-${Math.random().toString(36).slice(2, 6)}`;

  const newItem: DailyCardItem = {
    id: newId,
    text,
    date: input.date,
    start,
    end,
    status: input.overrideStatus || 'open',
    goalId: input.goalId,
    goalName: input.goalName,
    milestoneId: input.milestoneId,
    milestoneName: input.milestoneName,
    carryCount: 0,
    origin: 'planned',
    isTemplateBlock: false,
    createdAt: nowTs,
    updatedAt: nowTs,
    extra: {
      blockType: input.templateType || 'personal',
      fromTemplateId: input.templateId,
      estimateMins: dur,
      ...(input.overrideExtra || {}),
    },
  };

  return {
    newItem,
    templateId: input.templateId,
    date: input.date,
    durationMins: dur,
  };
}

/**
 * Pure state transformer to mark a template block as replaced for `date`
 * without mutating the root template block's title/startTime/endTime.
 */
export function applyTemplateReplacementToBlocks(
  blocks: TimeBlock[],
  templateId: string,
  date: string,
  replacedByCardId: string | undefined
): TimeBlock[] {
  return blocks.map(b => {
    if (b.id !== templateId) return b;
    const prevDateOverride = b.dailyOverrides?.[date] || {};
    const nextDateOverride = { ...prevDateOverride };
    if (replacedByCardId) {
      nextDateOverride.replacedBy = replacedByCardId;
    } else {
      delete nextDateOverride.replacedBy;
    }
    return {
      ...b,
      dailyOverrides: {
        ...(b.dailyOverrides || {}),
        [date]: nextDateOverride,
      },
      updatedAt: Date.now(),
    };
  });
}
