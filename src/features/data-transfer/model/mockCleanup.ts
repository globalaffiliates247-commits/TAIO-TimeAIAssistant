// PRD v0.3.61 Part F: Shared Mock Sample Card/Entity Detector & Tombstone Enforcer
import type { DailyCardItem, TimeBlock, Goal, InboxItem, AppList, ListItem } from '../../../types/index.ts';
import {
  INITIAL_DAILY_CARD_ITEMS,
  INITIAL_BLOCKS,
  INITIAL_GOALS,
  INITIAL_INBOX,
  INITIAL_LISTS,
  INITIAL_LIST_ITEMS,
} from '../../../data/mockData.ts';

const INITIAL_CARD_MAP = new Map(INITIAL_DAILY_CARD_ITEMS.map(c => [c.id, c]));
const INITIAL_BLOCK_MAP = new Map(INITIAL_BLOCKS.map(b => [b.id, b]));
const INITIAL_GOAL_MAP = new Map(INITIAL_GOALS.map(g => [g.id, g]));
const INITIAL_INBOX_MAP = new Map(INITIAL_INBOX.map(i => [i.id, i]));
const INITIAL_INBOX_TITLES = new Set(INITIAL_INBOX.map(i => i.title));
const INITIAL_LIST_MAP = new Map(INITIAL_LISTS.map(l => [l.id, l]));
const INITIAL_LIST_ITEM_MAP = new Map(INITIAL_LIST_ITEMS.map(li => [li.id, li]));

/**
 * Single shared predicate (PRD v0.3.61 Part F3):
 * Returns true if the DailyCardItem is an unmodified legacy mock card (including dc-1..dc-9
 * or carried-over copies whose text matches INITIAL_DAILY_CARD_ITEMS on 2026-11-02).
 */
export function isMockCard(c: Partial<DailyCardItem> | null | undefined): boolean {
  if (!c || !c.id) return false;
  if (c.id === 'dc-migrated-b-ritual-close' || c.id === 'b-ritual-close') return true;
  if (c.text?.includes('Đóng ngày làm việc')) return true;
  if (/^dc-[1-9]$/.test(c.id)) {
    const initCard = INITIAL_CARD_MAP.get(c.id);
    if (!initCard) return true;
    const isModified = c.text !== initCard.text;
    return !isModified;
  }
  const initCard = INITIAL_CARD_MAP.get(c.id);
  if (initCard) {
    return c.text === initCard.text && c.start === initCard.start && c.end === initCard.end;
  }
  if (c.carriedFromId && /^dc-[1-9]$/.test(c.carriedFromId)) {
    const initOrig = INITIAL_CARD_MAP.get(c.carriedFromId);
    if (initOrig && c.text === initOrig.text) return true;
  }
  if (c.id.startsWith('dc-migrated-b-')) {
    const origId = c.id.replace('dc-migrated-', '');
    const initB = INITIAL_BLOCK_MAP.get(origId);
    if (initB && c.text === initB.title && c.start === initB.startTime) return true;
  }
  if (c.text && INITIAL_INBOX_TITLES.has(c.text) && (c.start === '16:00' || !c.start)) {
    return true;
  }
  if (c.text === 'Dọn dẹp hòm thư và hủy đăng ký các bản tin cũ' && c.start === '20:00') {
    return true;
  }
  return false;
}

export function isMockBlock(b: Partial<TimeBlock> | null | undefined): boolean {
  if (!b || !b.id) return false;
  if (b.id === 'b-ritual-close' || b.title?.includes('Đóng ngày làm việc')) return true;
  const initB = INITIAL_BLOCK_MAP.get(b.id);
  if (!initB) return false;
  return b.title === initB.title && b.startTime === initB.startTime && b.endTime === initB.endTime;
}

export function isMockGoal(g: Partial<Goal> | null | undefined, hasRealTasks: boolean = false): boolean {
  if (!g || !g.id || hasRealTasks) return false;
  const initG = INITIAL_GOAL_MAP.get(g.id);
  if (!initG) return false;
  return g.name === initG.name && g.measurableResult === initG.measurableResult;
}

export function isMockInboxItem(item: Partial<InboxItem> | null | undefined): boolean {
  if (!item || !item.id) return false;
  const init = INITIAL_INBOX_MAP.get(item.id);
  if (!init) return false;
  return item.title === init.title && item.estimatedMinutes === init.estimatedMinutes;
}

export function isMockList(l: Partial<AppList> | null | undefined): boolean {
  if (!l || !l.id) return false;
  const init = INITIAL_LIST_MAP.get(l.id);
  if (!init) return false;
  return l.name === init.name && l.type === init.type;
}

export function isMockListItem(li: Partial<ListItem> | null | undefined): boolean {
  if (!li || !li.id) return false;
  const init = INITIAL_LIST_ITEM_MAP.get(li.id);
  if (!init) return false;
  return li.text === init.text && li.listId === init.listId;
}

/**
 * Returns every known mock seed ID from INITIAL_* tables (used for one-time tombstone backfill).
 */
export function getAllMockSeedIds(): string[] {
  return [
    'dc-1', 'dc-2', 'dc-3', 'dc-4', 'dc-5', 'dc-6', 'dc-7', 'dc-8', 'dc-9',
    'b-ritual-close', 'dc-migrated-b-ritual-close',
    ...INITIAL_DAILY_CARD_ITEMS.map(c => c.id),
    ...INITIAL_BLOCKS.filter(b => !b.isTemplateBlock).map(b => b.id),
    ...INITIAL_GOALS.map(g => g.id),
    ...INITIAL_INBOX.map(i => i.id),
  ];
}

export interface RemainingMockReport {
  cards: DailyCardItem[];
  blocks: TimeBlock[];
  goals: Goal[];
  inbox: InboxItem[];
  totalCount: number;
}

export function detectRemainingMockData(params: {
  dailyCardItems: DailyCardItem[];
  blocks: TimeBlock[];
  goals: Goal[];
  inbox: InboxItem[];
}): RemainingMockReport {
  const cards = (params.dailyCardItems || []).filter(c => isMockCard(c));
  const blocks = (params.blocks || []).filter(b => isMockBlock(b));
  const goals = (params.goals || []).filter(g => {
    const hasReal = (params.dailyCardItems || []).some(c => c.goalId === g.id && !isMockCard(c));
    return isMockGoal(g, hasReal);
  });
  const inbox = (params.inbox || []).filter(i => isMockInboxItem(i));
  return {
    cards,
    blocks,
    goals,
    inbox,
    totalCount: cards.length + blocks.length + goals.length + inbox.length,
  };
}
