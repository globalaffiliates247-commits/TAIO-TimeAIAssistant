// PRD v0.3.61 Part C: Duplicate Prevention at Entry Gates & Data Inspector Merger
import type { DailyCardItem } from '../../../types/index.ts';

export function normalizeTaskTextForDedup(text: string): string {
  return (text || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export interface RecentDuplicateMatch {
  isDuplicate: boolean;
  existingItem?: DailyCardItem;
}

/**
 * Checks if a task with the same normalized title + same date + same start time
 * was created within `windowMs` (default 60s, PRD v0.3.61 Part C4).
 */
export function findRecentDuplicateCard(
  existingItems: DailyCardItem[],
  candidate: { text: string; date: string; start?: string },
  nowMs: number = Date.now(),
  windowMs: number = 60_000
): RecentDuplicateMatch {
  const norm = normalizeTaskTextForDedup(candidate.text);
  if (!norm) return { isDuplicate: false };
  const candStart = candidate.start || '';

  for (const item of existingItems) {
    if (item.status === 'dropped') continue;
    if (item.date !== candidate.date) continue;
    if ((item.start || '') !== candStart) continue;
    if (normalizeTaskTextForDedup(item.text) !== norm) continue;

    // Extract creation timestamp from createdAt, dc-<ts>, or updatedAt
    let itemTs = typeof item.createdAt === 'number'
      ? item.createdAt
      : (typeof item.createdAt === 'string' ? Date.parse(item.createdAt) || 0 : 0);
    if (!itemTs && item.id.startsWith('dc-')) {
      const parsed = Number(item.id.split('-')[1]);
      if (!Number.isNaN(parsed) && parsed > 1_000_000_000_000) itemTs = parsed;
    }
    if (!itemTs && typeof item.updatedAt === 'number') {
      itemTs = item.updatedAt;
    }

    if (itemTs > 0 && Math.abs(nowMs - itemTs) <= windowMs) {
      return { isDuplicate: true, existingItem: item };
    }
  }

  return { isDuplicate: false };
}

export interface DuplicateCardGroup {
  key: string;
  text: string;
  date: string;
  start?: string;
  items: DailyCardItem[];
}

export function getCardCreationMs(item: DailyCardItem): number {
  if (typeof item.createdAt === 'number') return item.createdAt;
  if (typeof item.createdAt === 'string') {
    const p = Date.parse(item.createdAt);
    if (!Number.isNaN(p)) return p;
  }
  if (item.id.startsWith('dc-')) {
    const parts = item.id.split('-');
    const p = Number(parts[1]);
    if (!Number.isNaN(p) && p > 1_000_000_000_000) return p;
  }
  if (typeof item.updatedAt === 'number') return item.updatedAt;
  if (typeof item.updatedAt === 'string') {
    const p = Date.parse(item.updatedAt);
    if (!Number.isNaN(p)) return p;
  }
  return 0;
}

/**
 * Finds all duplicate card groups (same normalized text + same date + same start, different IDs)
 * for the Data Inspector UI (PRD v0.3.61 Part C5).
 */
export function findDuplicateCardGroups(items: DailyCardItem[]): DuplicateCardGroup[] {
  const groups = new Map<string, DailyCardItem[]>();

  for (const item of items) {
    if (item.status === 'dropped' || item.status === 'carried') continue;
    const norm = normalizeTaskTextForDedup(item.text);
    if (!norm) continue;
    const key = `${item.date}::${item.start || ''}::${norm}`;
    const list = groups.get(key) || [];
    list.push(item);
    groups.set(key, list);
  }

  const duplicates: DuplicateCardGroup[] = [];
  for (const [key, list] of groups.entries()) {
    if (list.length > 1) {
      const sorted = [...list].sort((a, b) => getCardCreationMs(a) - getCardCreationMs(b));
      duplicates.push({
        key,
        text: sorted[0].text,
        date: sorted[0].date,
        start: sorted[0].start,
        items: sorted,
      });
    }
  }

  return duplicates;
}

/**
 * Merges a duplicate pair (`dropItem` into `keepItem`), transferring any goal/milestone/note/children
 * if missing on `keepItem`.
 */
export function buildMergedDuplicatePatch(
  keepItem: DailyCardItem,
  dropItem: DailyCardItem
): Partial<DailyCardItem> {
  return {
    goalId: keepItem.goalId || dropItem.goalId,
    goalName: keepItem.goalName || dropItem.goalName,
    milestoneId: keepItem.milestoneId || dropItem.milestoneId,
    milestoneName: keepItem.milestoneName || dropItem.milestoneName,
    nodeId: keepItem.nodeId || dropItem.nodeId,
    note: keepItem.note || dropItem.note,
    nextStep: keepItem.nextStep || dropItem.nextStep,
    dodChecklist: (keepItem.dodChecklist && keepItem.dodChecklist.length > 0) ? keepItem.dodChecklist : dropItem.dodChecklist,
    children: (keepItem.children && keepItem.children.length > 0) ? keepItem.children : dropItem.children,
    updatedAt: Date.now(),
  };
}
