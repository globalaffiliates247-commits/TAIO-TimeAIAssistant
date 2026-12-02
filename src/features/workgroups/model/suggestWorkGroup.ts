// PRD v0.3.63 Part B4.2: Pure keyword & history-based WorkGroup classifier for untagged tasks
import type { DailyCardItem, Goal, WorkGroup } from '../../../types/index.ts';
import { resolveItemGroup } from './resolveItemGroup.ts';

export interface SuggestedWorkGroupResult {
  groupId: string | null;
  group?: WorkGroup;
  confidence: 'high' | 'medium' | 'low';
  matchedBy: 'history' | 'keyword' | null;
}

const KEYWORD_RULES: Array<{ groupId: string; keywords: string[] }> = [
  {
    groupId: 'wg-mkt',
    keywords: [
      'post', 'clip', 'content', 'video', 'tiktok', 'youtube', 'linkedin', 'facebook',
      'mkt', 'marketing', 'sale', 'sales', 'ads', 'seeding', 'livestream', 'script',
      'bán hàng', 'khách hàng', 'bài viết', 'viết bài', 'kịch bản', 'quảng cáo',
      'truyền thông', 'kênh ai', 'taio.club', 'ssg', 'chốt đơn', 'tư vấn'
    ],
  },
  {
    groupId: 'wg-health',
    keywords: [
      'tập', 'gym', 'chạy bộ', 'đi bộ', 'thể dục', 'bơi', 'yoga', 'khám', 'thuốc',
      'sức khỏe', 'thể thao', 'workout', 'walk', 'run', 'cardio', 'ngủ sớm', 'thiền'
    ],
  },
  {
    groupId: 'wg-product',
    keywords: [
      'code', 'app', 'bug', 'fix', 'build', 'deploy', 'design', 'ui', 'ux', 'mvp',
      'prd', 'product', 'project', 'dự án', 'sản phẩm', 'tính năng', 'update taio',
      'git', 'ios', 'xcode', 'spec', 'api', 'test', 'release', 'server', 'database'
    ],
  },
  {
    groupId: 'wg-research',
    keywords: [
      'đọc', 'sách', 'nghiên cứu', 'học', 'khóa học', 'research', 'study', 'practice',
      'thực hành', 'claude', 'paper', 'luyện', 'tài liệu', 'khám phá', 'phân tích'
    ],
  },
  {
    groupId: 'wg-family',
    keywords: [
      'mẹ', 'ba', 'bố', 'vợ', 'chồng', 'con', 'gia đình', 'về quê', 'chở mẹ',
      'đón con', 'hóc môn', 'family', 'ông bà', 'dọn nhà', 'nấu ăn'
    ],
  },
  {
    groupId: 'wg-social',
    keywords: [
      'cafe', 'cà phê', 'nhậu', 'ăn tối', 'gặp', 'bạn', 'đối tác', 'social',
      'relationship', 'sinh nhật', 'tiệc', 'hẹn', 'trao đổi', 'cùng bạn', 'networking'
    ],
  },
];

function normalizeText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(raw: string): string[] {
  return normalizeText(raw)
    .split(/[\s,.;:!?()/\\[\]-]+/)
    .filter(w => w.length >= 2);
}

/**
 * Pure function guessing the best WorkGroup for a task lacking an explicit goalId/groupId.
 * Checks user's past assigned items first, then falls back to curated multi-domain keywords.
 */
export function suggestWorkGroup(params: {
  text: string;
  groups: WorkGroup[];
  historyItems?: DailyCardItem[];
  goals?: Goal[];
}): SuggestedWorkGroupResult {
  const { text, groups, historyItems = [], goals = [] } = params;
  const activeGroups = (groups || []).filter(g => !g.archived);
  if (!text || !text.trim() || activeGroups.length === 0) {
    return { groupId: null, confidence: 'low', matchedBy: null };
  }

  const groupMap = new Map<string, WorkGroup>(activeGroups.map(g => [g.id, g]));
  const normText = normalizeText(text);
  const inputWords = new Set(tokenizeWords(text));

  // 1. Check user history for previously classified tasks with exact or high word overlap
  const scoreByGroupFromHistory = new Map<string, number>();
  for (const hist of historyItems) {
    if (!hist.text) continue;
    const resolved = resolveItemGroup(hist, goals, activeGroups);
    if (resolved.groupId === 'uncategorized') continue;
    const histNorm = normalizeText(hist.text);
    if (histNorm === normText) {
      return {
        groupId: resolved.groupId,
        group: resolved.group,
        confidence: 'high',
        matchedBy: 'history',
      };
    }
    const histWords = tokenizeWords(hist.text);
    let overlap = 0;
    for (const w of histWords) {
      if (inputWords.has(w)) overlap++;
    }
    if (overlap >= 2) {
      scoreByGroupFromHistory.set(
        resolved.groupId,
        (scoreByGroupFromHistory.get(resolved.groupId) || 0) + overlap
      );
    }
  }

  if (scoreByGroupFromHistory.size > 0) {
    let bestId: string | null = null;
    let bestScore = 0;
    for (const [gid, sc] of scoreByGroupFromHistory.entries()) {
      if (sc > bestScore) {
        bestScore = sc;
        bestId = gid;
      }
    }
    if (bestId && groupMap.has(bestId)) {
      return {
        groupId: bestId,
        group: groupMap.get(bestId),
        confidence: bestScore >= 3 ? 'high' : 'medium',
        matchedBy: 'history',
      };
    }
  }

  // 2. Keyword matching across groups (matching by group ID OR name hints if user renamed/added groups)
  let bestKwGroupId: string | null = null;
  let bestKwHits = 0;

  for (const rule of KEYWORD_RULES) {
    // Match canonical group id or fallback to matching active group name
    let candidateGroup = groupMap.get(rule.groupId);
    if (!candidateGroup) {
      const tag = rule.groupId.replace('wg-', '');
      candidateGroup = activeGroups.find(g => g.name.toLowerCase().includes(tag));
    }
    if (!candidateGroup) continue;

    let hits = 0;
    for (const kw of rule.keywords) {
      if (kw.includes(' ')) {
        if (normText.includes(kw)) hits += 2;
      } else if (inputWords.has(kw) || normText.includes(kw)) {
        hits += 1;
      }
    }
    if (hits > bestKwHits) {
      bestKwHits = hits;
      bestKwGroupId = candidateGroup.id;
    }
  }

  if (bestKwGroupId && groupMap.has(bestKwGroupId)) {
    return {
      groupId: bestKwGroupId,
      group: groupMap.get(bestKwGroupId),
      confidence: bestKwHits >= 2 ? 'high' : 'medium',
      matchedBy: 'keyword',
    };
  }

  return { groupId: null, confidence: 'low', matchedBy: null };
}
