// PRD v0.3.63 Part B3.3: Resolve WorkGroup for an item (item.groupId -> goal.groupId -> uncategorized)
import type { Goal, WorkGroup } from '../../../types/index.ts';
import { suggestGroupIdFromWorkArea } from './workGroup.ts';

export interface ResolvedItemGroup {
  groupId: string | 'uncategorized';
  group?: WorkGroup;
  source: 'item' | 'goal' | 'uncategorized';
}

export function resolveItemGroup(
  item: { groupId?: string; goalId?: string } | null | undefined,
  goals: Goal[] = [],
  groups: WorkGroup[] = []
): ResolvedItemGroup {
  const activeGroups = (groups || []).filter(g => !g.archived);
  const groupMap = new Map<string, WorkGroup>(activeGroups.map(g => [g.id, g]));

  if (!item) {
    return { groupId: 'uncategorized', source: 'uncategorized' };
  }

  // 1. Direct group on the task item
  if (item.groupId && groupMap.has(item.groupId)) {
    return {
      groupId: item.groupId,
      group: groupMap.get(item.groupId),
      source: 'item',
    };
  }

  // 2. Group via linked goal (or legacy workArea upgrade hint on goal)
  if (item.goalId) {
    const goal = (goals || []).find(g => g.id === item.goalId);
    if (goal) {
      if (goal.groupId && groupMap.has(goal.groupId)) {
        return {
          groupId: goal.groupId,
          group: groupMap.get(goal.groupId),
          source: 'goal',
        };
      }
      const inferredFromArea = suggestGroupIdFromWorkArea(goal.workArea, activeGroups);
      if (inferredFromArea && groupMap.has(inferredFromArea)) {
        return {
          groupId: inferredFromArea,
          group: groupMap.get(inferredFromArea),
          source: 'goal',
        };
      }
    }
  }

  // 3. Uncategorized ("Chưa gắn nhóm")
  return {
    groupId: 'uncategorized',
    source: 'uncategorized',
  };
}
