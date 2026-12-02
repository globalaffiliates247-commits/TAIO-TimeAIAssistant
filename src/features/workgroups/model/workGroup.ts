// PRD v0.3.63 Part B3 & B4.1: WorkGroup model, presets, rebalancing & historical budget snapshots
import type { WorkGroup, WorkGroupBudgetSnapshot, UserProfileType } from '../../../types/index.ts';

export type WorkGroupPresetId = 'product_focus' | 'balanced' | 'custom';

export interface WorkGroupPreset {
  id: WorkGroupPresetId;
  labelKey: string;
  defaultLabelVi: string;
  defaultLabelEn: string;
  reservePercent: number;
  groups: WorkGroup[];
}

export const DEFAULT_WEEKLY_BUDGET_HOURS = 50;

export const WORKGROUP_PRESETS: Record<WorkGroupPresetId, WorkGroupPreset> = {
  product_focus: {
    id: 'product_focus',
    labelKey: 'workgroups.presetProductFocus',
    defaultLabelVi: 'Tập trung sản phẩm',
    defaultLabelEn: 'Product Focus',
    reservePercent: 5,
    groups: [
      { id: 'wg-product', name: 'Product – Project', color: '#2563EB', icon: 'Layers', order: 1, targetPercent: 35 },
      { id: 'wg-mkt', name: 'MKT – Sale – Content', color: '#E11D2E', icon: 'Megaphone', order: 2, targetPercent: 20 },
      { id: 'wg-research', name: 'Practice / Research', color: '#7C3AED', icon: 'BookOpen', order: 3, targetPercent: 15 },
      { id: 'wg-health', name: 'Personal Health', color: '#059669', icon: 'Heart', order: 4, targetPercent: 10 },
      { id: 'wg-family', name: 'Family', color: '#D97706', icon: 'Home', order: 5, targetPercent: 10 },
      { id: 'wg-social', name: 'Relationship, Social', color: '#0891B2', icon: 'Users', order: 6, targetPercent: 5 },
    ],
  },
  balanced: {
    id: 'balanced',
    labelKey: 'workgroups.presetBalanced',
    defaultLabelVi: 'Chia đều',
    defaultLabelEn: 'Balanced',
    reservePercent: 10,
    groups: [
      { id: 'wg-product', name: 'Product – Project', color: '#2563EB', icon: 'Layers', order: 1, targetPercent: 15 },
      { id: 'wg-mkt', name: 'MKT – Sale – Content', color: '#E11D2E', icon: 'Megaphone', order: 2, targetPercent: 15 },
      { id: 'wg-research', name: 'Practice / Research', color: '#7C3AED', icon: 'BookOpen', order: 3, targetPercent: 15 },
      { id: 'wg-health', name: 'Personal Health', color: '#059669', icon: 'Heart', order: 4, targetPercent: 15 },
      { id: 'wg-family', name: 'Family', color: '#D97706', icon: 'Home', order: 5, targetPercent: 15 },
      { id: 'wg-social', name: 'Relationship, Social', color: '#0891B2', icon: 'Users', order: 6, targetPercent: 15 },
    ],
  },
  custom: {
    id: 'custom',
    labelKey: 'workgroups.presetCustom',
    defaultLabelVi: 'Tự đặt',
    defaultLabelEn: 'Custom',
    reservePercent: 10,
    groups: [
      { id: 'wg-product', name: 'Product – Project', color: '#2563EB', icon: 'Layers', order: 1, targetPercent: 25 },
      { id: 'wg-mkt', name: 'MKT – Sale – Content', color: '#E11D2E', icon: 'Megaphone', order: 2, targetPercent: 20 },
      { id: 'wg-research', name: 'Practice / Research', color: '#7C3AED', icon: 'BookOpen', order: 3, targetPercent: 15 },
      { id: 'wg-health', name: 'Personal Health', color: '#059669', icon: 'Heart', order: 4, targetPercent: 10 },
      { id: 'wg-family', name: 'Family', color: '#D97706', icon: 'Home', order: 5, targetPercent: 10 },
      { id: 'wg-social', name: 'Relationship, Social', color: '#0891B2', icon: 'Users', order: 6, targetPercent: 10 },
    ],
  },
};

export function createWorkGroupsFromPreset(
  presetId: WorkGroupPresetId = 'product_focus',
  nowMs: number = Date.now()
): WorkGroup[] {
  const preset = WORKGROUP_PRESETS[presetId] || WORKGROUP_PRESETS.product_focus;
  return preset.groups.map(g => ({ ...g, updatedAt: nowMs }));
}

export function getRecommendedPresetForProfile(profileType?: UserProfileType): WorkGroupPresetId {
  if (profileType === 'technical' || profileType === 'freelancer' || profileType === 'owner') {
    return 'product_focus';
  }
  return 'balanced';
}

export function computeReservePercent(groups: WorkGroup[]): number {
  const activeSum = (groups || [])
    .filter(g => !g.archived)
    .reduce((acc, g) => acc + Math.max(0, Number(g.targetPercent) || 0), 0);
  return Math.max(0, Math.round((100 - activeSum) * 10) / 10);
}

/**
 * Rebalance group percents when user adjusts `targetGroupId` to `requestedPercent`:
 * - Clamps between 0 and 100.
 * - Absorbs increases from Reserve ("Dự phòng phát sinh") first!
 * - If total would still exceed 100%, scales down other active groups proportionally.
 */
export function updateGroupTargetPercent(
  groups: WorkGroup[],
  targetGroupId: string,
  requestedPercent: number,
  nowMs: number = Date.now()
): { groups: WorkGroup[]; reservePercent: number } {
  const clamped = Math.max(0, Math.min(100, Math.round(requestedPercent)));
  const active = groups.filter(g => !g.archived);
  const others = active.filter(g => g.id !== targetGroupId);
  const othersSum = others.reduce((acc, g) => acc + Math.max(0, Number(g.targetPercent) || 0), 0);

  let scale = 1;
  if (clamped + othersSum > 100 && othersSum > 0) {
    const allowedOthers = Math.max(0, 100 - clamped);
    scale = allowedOthers / othersSum;
  }

  let runningOthers = 0;
  const scaledOthersMap = new Map<string, number>();
  others.forEach((g, idx) => {
    const raw = Math.max(0, Number(g.targetPercent) || 0);
    if (scale === 1) {
      scaledOthersMap.set(g.id, raw);
      runningOthers += raw;
    } else if (idx === others.length - 1) {
      scaledOthersMap.set(g.id, Math.max(0, 100 - clamped - runningOthers));
    } else {
      const nextVal = Math.max(0, Math.floor(raw * scale));
      scaledOthersMap.set(g.id, nextVal);
      runningOthers += nextVal;
    }
  });

  const nextGroups = groups.map(g => {
    if (g.id === targetGroupId) {
      return { ...g, targetPercent: clamped, updatedAt: nowMs };
    }
    if (!g.archived && scaledOthersMap.has(g.id)) {
      return { ...g, targetPercent: scaledOthersMap.get(g.id)!, updatedAt: nowMs };
    }
    return g;
  });

  return {
    groups: nextGroups,
    reservePercent: computeReservePercent(nextGroups),
  };
}

/**
 * Legacy workArea -> suggested WorkGroup ID hint (used only for one-time migration / upgrade hints, PRD B3.2)
 */
export function suggestGroupIdFromWorkArea(
  workArea: string | undefined,
  groups: WorkGroup[]
): string | undefined {
  if (!workArea || workArea === 'uncategorized') return undefined;
  const active = (groups || []).filter(g => !g.archived);
  if (active.length === 0) return undefined;
  const norm = workArea.trim().toLowerCase();
  const findById = (id: string) => active.find(g => g.id === id)?.id;
  if (norm === 'product') return findById('wg-product') || active[0].id;
  if (norm === 'business') return findById('wg-mkt') || findById('wg-product') || active[0].id;
  if (norm === 'operations') return findById('wg-family') || findById('wg-research') || active[0].id;
  if (norm === 'personal') return findById('wg-health') || findById('wg-family') || active[0].id;
  const nameMatch = active.find(g => g.name.toLowerCase().includes(norm));
  return nameMatch?.id;
}

export function buildBudgetSnapshot(
  groups: WorkGroup[],
  weeklyHoursBudget: number,
  effectiveFrom: string,
  nowMs: number = Date.now()
): WorkGroupBudgetSnapshot {
  const percents: Record<string, number> = {};
  (groups || []).filter(g => !g.archived).forEach(g => {
    percents[g.id] = Math.max(0, Number(g.targetPercent) || 0);
  });
  return {
    effectiveFrom,
    weeklyHoursBudget: Math.max(1, Number(weeklyHoursBudget) || DEFAULT_WEEKLY_BUDGET_HOURS),
    groupPercents: percents,
    reservePercent: computeReservePercent(groups),
    updatedAt: nowMs,
  };
}

/**
 * Resolves the budget snapshot active on or before `refDate` (YYYY-MM-DD),
 * so past weeks always compare against their historical budgets (PRD B3.4 & Acceptance 4).
 */
export function resolveBudgetForDate(
  history: WorkGroupBudgetSnapshot[] = [],
  currentGroups: WorkGroup[] = [],
  currentWeeklyHours: number = DEFAULT_WEEKLY_BUDGET_HOURS,
  refDate: string
): WorkGroupBudgetSnapshot {
  const valid = (history || [])
    .filter(h => h && typeof h.effectiveFrom === 'string')
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

  if (valid.length > 0) {
    const applicable = valid.filter(h => h.effectiveFrom <= refDate);
    if (applicable.length > 0) {
      return applicable[applicable.length - 1];
    }
    // If refDate precedes the earliest snapshot, return earliest known historical snapshot
    return valid[0];
  }

  return buildBudgetSnapshot(currentGroups, currentWeeklyHours, refDate);
}
