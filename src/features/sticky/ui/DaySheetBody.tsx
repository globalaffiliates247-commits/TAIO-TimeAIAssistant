'use client';
// PRD B34 v0.3.26 / FIX v0.3.28: "Hôm nay" sheet. Lines are Thẻ ngày items (so they sync and show in Rổ công việc):
// a line that starts with a time is "Có giờ", lines under "Chưa xếp giờ" are "Linh động".
import React, { useMemo, useRef, useState } from 'react';
import { useApp } from '@/context/AppContext';
import type { DailyCardItem, ItemStatus } from '@/types';
import { getDeviceNow, getDeviceCalendarDate, getDeviceTimeMinutes, computeBlockStatus, openClockWindowWithSync } from '@/core/clock';
import { STICKY_COLORS, StickyNote } from '../model/stickyTypes';
import {
  findGaps, fmtDuration, nextFreeStart, parseTimedText, priorityOf, suggestDuration,
  suggestForGap, toMins, toTime, durationOf, durationForPlacement, findOverlapItemIds,
} from '../model/timeline';
import {
  commitQuickLine,
  matchGoalByTag,
  SubTaskList,
  formatExtensionHistory,
  updateScheduleEntry,
  evaluateStartTaskStep,
  type StartTaskDecisionOptions,
  evaluateManualPastTask,
  computeGapsWithSuggestions,
  type GapWithSuggestions,
  type TemplateSuggestionItem,
} from '@/features/tasks';
import { getStorageItemSync, setStorageItemSync } from '@/core/storage/durableStorage';
import { IconHourglass, IconLock, IconSpark, IconOverlap } from './StickyIcons';
import { LiveClockStrip } from '@/features/quick-entry';
import { MotivationSticker } from '@/features/motivation';
import { GoalPicker, findHighConfidenceGoalSuggestion } from '@/features/goals';
import { recordTombstone, removeTombstone } from '@/features/data-transfer/model/tombstones';
import { useT } from '@/i18n/useT';
import { useRowSelection } from './useRowSelection';
import { DateChangePopover } from './DateChangePopover';
import { openStickyBoard, ensureDayStickiesForDates } from '../model/stickyStore';
import { getPreviousDay, getDayCloseStatus } from '@/features/dayclose';
import { TemplateScheduleModal } from '@/features/schedule-template';
import { SwipeEntryCard } from '@/features/swipe';
import { Clock, Trash2, Copy, Calendar, X, RotateCw, Play, Square, AlertTriangle, ArrowRight, CornerDownRight, ChevronRight, ChevronDown, Plus, Check, GripVertical, MoreHorizontal, History, Repeat } from 'lucide-react';
import { expandOccurrences, EventOccurrence } from '@/domain/events';
import { defaultLunarProvider } from '@/domain/lunar';
import { fetchIOSCalendarOccurrences, EventDetailModal } from '@/features/events';
import { resolveItemGroup, suggestWorkGroup } from '@/features/workgroups';

export const DaySheetBody: React.FC<{ note: StickyNote }> = ({ note }) => {
  const { t } = useT();
  const c = STICKY_COLORS[note.color];
  const { 
    dailyCardItems, 
    addDailyCardItem, 
    updateDailyCardItem, 
    removeDailyCardItem, 
    toggleDailyCardItem,
    moveDailyCardItemsToDate,
    materializeTemplateBlock,
    goals,
    blocks,
    scheduleBlocks,
    setBlocks,
    setCloseDayModalOpen,
    openCloseDayModalForDate,
    openFullCheckInForBlock,
    language,
    showToast,
    currentBlock,
    setFocusTaskId,
    defaultTaskDurationMins,
    dayCloseConfig,
    dayCloseOverrides,
    setDayCloseOverrides,
    closedDays,
    setCheckInBlock,
    setCheckInModalOpen,
    scheduledEvents,
    workGroups,
  } = useApp();
  const day = note.date!;
  const today = getDeviceCalendarDate();
  const isToday = day === today;
  const now = getDeviceNow();
  const nowMins = now.getHours() * 60 + now.getMinutes();

  const [showTemplateBlocks, setShowTemplateBlocks] = useState(true);
  const [isStickerCollapsed, setIsStickerCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('taio_sheet_sticker_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  // PRD v0.3.35 Part D: Subtasks expansion and focus state
  const [expandedSubTaskIds, setExpandedSubTaskIds] = useState<Set<string>>(new Set());
  const [autoFocusSubTaskId, setAutoFocusSubTaskId] = useState<string | null>(null);
  const [subTaskInputOpenId, setSubTaskInputOpenId] = useState<string | null>(null);
  const [justCommittedId, setJustCommittedId] = useState<string | null>(null);
  const [showCommittedCheckmark, setShowCommittedCheckmark] = useState<string | null>(null);
  const [savedTooltipId, setSavedTooltipId] = useState<string | null>(null);
  const savedTooltipTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // PRD v0.3.44 Part A: Inline input for gaps
  const [activeGapInput, setActiveGapInput] = useState<{ start: string; text: string } | null>(null);
  // PRD v0.3.61 Part H3 & H5: Past-time ongoing prompt & auto-recorded review state
  const [ongoingPastPrompt, setOngoingPastPrompt] = useState<{ itemId: string; title: string; start: string; end: string } | null>(null);
  const [reviewAutoItemId, setReviewAutoItemId] = useState<string | null>(null);
  const [groupPopoverItemId, setGroupPopoverItemId] = useState<string | null>(null);

  // PRD v0.3.63 Part B4.2: Group color dot at start of task row (solid for goal/direct group; faint suggested for untagged; tap to switch)
  const renderGroupDot = (it: DailyCardItem & { isTemplateBlock?: boolean }) => {
    if (it.isTemplateBlock || (it as any).isScheduledEvent) return null;
    const activeGroups = (workGroups || []).filter(g => !g.archived);
    if (activeGroups.length === 0) return null;

    const resolved = resolveItemGroup(it, goals, activeGroups);
    const hasExplicitOrGoal = resolved.groupId !== 'uncategorized' && Boolean(resolved.group);
    const suggested = !hasExplicitOrGoal && !it.goalId
      ? suggestWorkGroup({ text: it.text, groups: activeGroups, historyItems: dailyCardItems, goals })
      : null;

    const dotGroup = hasExplicitOrGoal ? resolved.group : suggested?.group;
    const isSuggestedOnly = !hasExplicitOrGoal && Boolean(suggested?.group);
    const dotColor = dotGroup?.color || '#CBD5E1';
    const dotTitle = hasExplicitOrGoal && dotGroup
      ? t('journal:groupDotTooltip', { name: dotGroup.name, defaultValue: `Nhóm: ${dotGroup.name} · Chạm để đổi` })
      : isSuggestedOnly && dotGroup
        ? t('journal:groupSuggestedTooltip', { name: dotGroup.name, defaultValue: `Gợi ý nhóm: ${dotGroup.name} · Chạm để xác nhận hoặc đổi` })
        : t('journal:chooseWorkGroup', 'Chọn nhóm việc');

    const isOpen = groupPopoverItemId === it.id;

    return (
      <div className="relative flex items-center shrink-0">
        <button
          type="button"
          title={dotTitle}
          onClick={(e) => {
            e.stopPropagation();
            setGroupPopoverItemId(prev => (prev === it.id ? null : it.id));
          }}
          className={`w-2.5 h-2.5 rounded-full shrink-0 transition-transform hover:scale-125 cursor-pointer ${
            isSuggestedOnly ? 'opacity-45 ring-1 ring-slate-400/60' : hasExplicitOrGoal ? 'opacity-100' : 'opacity-40'
          }`}
          style={{ backgroundColor: dotColor }}
        />
        {isOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute left-0 top-5 z-50 w-52 p-1.5 rounded-xl bg-white border border-slate-200 shadow-lg space-y-0.5 text-[11px]"
          >
            <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              {t('journal:chooseWorkGroup', 'Chọn nhóm việc')}
            </div>
            {activeGroups.map(gr => (
              <button
                key={gr.id}
                type="button"
                onClick={() => {
                  updateDailyCardItem(it.id, { groupId: gr.id });
                  setGroupPopoverItemId(null);
                  showToast?.(t('journal:workGroupAssignedToast', { name: gr.name, defaultValue: `Đã gắn nhóm "${gr.name}"` }));
                }}
                className={`w-full px-2 py-1 rounded-lg flex items-center gap-2 text-left transition-colors cursor-pointer ${
                  resolved.groupId === gr.id ? 'bg-slate-100 font-semibold text-slate-900' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: gr.color }} />
                <span className="truncate">{gr.name}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                updateDailyCardItem(it.id, { groupId: undefined });
                setGroupPopoverItemId(null);
              }}
              className="w-full px-2 py-1 rounded-lg flex items-center gap-2 text-left text-slate-500 hover:bg-slate-50 cursor-pointer"
            >
              <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-slate-300" />
              <span className="truncate">{t('goals:workgroups.uncategorized', 'Chưa gắn nhóm')}</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const applyPastTaskBehavior = (itemId: string, title: string, start?: string, end?: string, estMins?: number) => {
    if (!start || !itemId) return;
    const ev = evaluateManualPastTask({
      date: day,
      start,
      end,
      estimateMins: estMins,
      todayStr: today,
      nowMins,
      defaultDurationMins: defaultTaskDurationMins,
    });
    if (ev.kind === 'entirely_past') {
      updateDailyCardItem(itemId, {
        status: 'done',
        start: ev.start,
        end: ev.end,
        recordSource: 'manual_log',
        confirmedAt: Date.now(),
        extra: { recordSource: 'manual_log', isDefaultEstimate: !end && !estMins },
      });
      showToast?.(
        t('journal:autoElapsed.manualPastLogged', {
          title,
          start: ev.start,
          end: ev.end,
          defaultValue: `Đã ghi nhận "${title}" (${ev.start}–${ev.end}) đã xong.`,
        }),
        () => {
          updateDailyCardItem(itemId, {
            status: 'open',
            recordSource: 'user',
            confirmedAt: undefined,
          });
        },
        'confirmation',
        t('common.undo', 'Hoàn tác')
      );
    } else if (ev.kind === 'ongoing_from_past') {
      setOngoingPastPrompt({ itemId, title, start: ev.start, end: ev.end });
    }
  };

  // PRD v0.3.45 Part B & D: Scheduled Events & Occurrences
  const [selectedEventOccurrence, setSelectedEventOccurrence] = useState<EventOccurrence | null>(null);
  const [externalOccurrences, setExternalOccurrences] = useState<EventOccurrence[]>([]);

  React.useEffect(() => {
    let isMounted = true;
    fetchIOSCalendarOccurrences(day).then(events => {
      if (isMounted) setExternalOccurrences(events);
    });
    return () => { isMounted = false; };
  }, [day]);

  const allOccurrences = useMemo(() => {
    const localOccurrences = expandOccurrences(scheduledEvents || [], day, day, defaultLunarProvider);
    return [...localOccurrences, ...externalOccurrences];
  }, [scheduledEvents, day, externalOccurrences]);

  const allDayOccurrences = useMemo(() => {
    return allOccurrences.filter(o => o.allDay);
  }, [allOccurrences]);

  const timedOccurrences = useMemo(() => {
    return allOccurrences.filter(o => !o.allDay && o.start);
  }, [allOccurrences]);

  const handleCommitGapInput = (gap: { start: string; end: string; mins: number }) => {
    if (!activeGapInput || !activeGapInput.text.trim()) {
      setActiveGapInput(null);
      return;
    }
    const rawText = activeGapInput.text.trim();
    const parsed = parseTimedText(rawText);
    let itemText = parsed.rest || rawText;
    const requestedDur = parsed.durationMins || defaultTaskDurationMins || 30;
    const isDefaultEst = !parsed.durationMins;
    const effectiveDur = Math.min(requestedDur, gap.mins);
    const start = gap.start;
    const end = toTime((toMins(start) + effectiveDur) % 1440);

    // Goal tag detection (#goal)
    let goalId: string | undefined;
    let goalName: string | undefined;
    const goalTagMatch = itemText.match(/#([a-zA-Zà-ỹÀ-Ỹ0-9_]+)/g);
    if (goalTagMatch && goals?.length) {
      for (const rawTagWithHash of goalTagMatch) {
        const tag = rawTagWithHash.slice(1);
        if (/^[1-9]$/.test(tag)) continue;
        const matched = matchGoalByTag(tag, goals);
        if (matched) {
          goalId = matched.id;
          goalName = matched.name;
          itemText = itemText.replace(rawTagWithHash, ' ').replace(/\s+/g, ' ').trim();
        }
      }
    }

    const newItem: DailyCardItem = {
      id: `dc-${Date.now()}`,
      date: day,
      text: itemText,
      start,
      end,
      status: 'open',
      origin: 'planned',
      carryCount: 0,
      goalId,
      goalName,
      isDefaultEstimate: isDefaultEst,
      extra: {
        estimateMins: effectiveDur,
        isDefaultEstimate: isDefaultEst,
        blockType: goalId ? 'deep' : 'personal',
      },
    };

    const createdId = addDailyCardItem(newItem);
    showToast(t('journal:gap.added', { title: itemText, start, end, defaultValue: `✓ Đã thêm "${itemText}" (${start} – ${end})` }));
    setActiveGapInput(null);
    if (createdId) {
      applyPastTaskBehavior(createdId, itemText, start, end, effectiveDur);
    }
  };

  // PRD v0.3.37 Part B & v0.3.61 Part J3: Delete with undo and template-safe skip
  const handleDeleteItemWithUndo = (it: DailyCardItem & { isTemplateBlock?: boolean }) => {
    if (it.isTemplateBlock) {
      updateScheduleEntry(it.id, { status: 'dropped' }, { updateDailyCardItem, setBlocks, dailyCardItems });
      showToast(
        t('journal:template.skippedToday', 'Đã bỏ qua khung cố định hôm nay'),
        () => {
          updateScheduleEntry(it.id, { status: 'planned' }, { updateDailyCardItem, setBlocks, dailyCardItems });
        },
        'confirmation',
        t('common.undo', 'Hoàn tác')
      );
      return;
    }
    if (it.children && it.children.length > 0) {
      const count = it.children.length;
      const msg = t('journal:deleteSubtasksConfirm', { count, defaultValue: `Xóa cả ${count} việc con?` });
      if (!window.confirm(msg)) return;
    }

    const saved = { ...it };
    removeDailyCardItem(it.id);
    recordTombstone(it.id);

    showToast(
      t('journal:taskDeleted', 'Đã xóa việc'),
      () => {
        removeTombstone(it.id);
        addDailyCardItem(saved);
      },
      'confirmation',
      t('common.undo', 'Hoàn tác')
    );
  };

  // PRD v0.3.35 Part E3: "Lùi các việc sau" toggle switch (default: true, session-remembered)
  const [autoShiftAfter, setAutoShiftAfter] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = sessionStorage.getItem('taio_auto_shift_after');
      return saved !== null ? saved === 'true' : true;
    } catch {
      return true;
    }
  });
  const [postponeTargetId, setPostponeTargetId] = useState<string | null>(null);

  const rawDayItems = dailyCardItems.filter(i => i.date === day && i.status !== 'dropped' && i.status !== 'carried');

  // PRD v0.3.62 Part A1 & A3: Day Sheet ONLY lists real tasks (dailyCardItems) and scheduled events.
  // Template frames & Day Close are NEVER rendered as task lines here; they live exclusively as gap suggestions.
  const timed = useMemo(() => {
    const baseTimed: Array<DailyCardItem & { isTemplateBlock?: boolean; isScheduledEvent?: boolean; occurrence?: EventOccurrence }> =
      rawDayItems
        .filter(i => i.start && !i.isTemplateBlock)
        .map(i => ({ ...i, isTemplateBlock: false }));

    const eventItems: Array<DailyCardItem & { isTemplateBlock?: boolean; isScheduledEvent?: boolean; occurrence?: EventOccurrence }> = timedOccurrences.map(o => ({
      id: `occ-${o.eventId}-${o.date}`,
      text: o.title,
      start: o.start!,
      end: o.end || o.start!,
      date: day,
      status: (o.status === 'done' ? 'done' : 'open') as ItemStatus,
      carryCount: 0,
      origin: 'planned' as const,
      isScheduledEvent: true,
      occurrence: o,
      extra: {},
      children: [],
      extensions: [],
    }));

    return [...baseTimed, ...eventItems].sort((a, b) => toMins(a.start!) - toMins(b.start!));
  }, [rawDayItems, day, timedOccurrences]);

  // PRD v0.3.62 Part A3: Real task count only includes real timed tasks
  const realTimedCount = useMemo(
    () => timed.filter(t => !(t as any).isScheduledEvent).length,
    [timed]
  );

  // PRD v0.3.62 Part A4 & A6: Per-day dismissed template suggestions + UI expansion state
  const [dismissedSuggestionsMap, setDismissedSuggestionsMap] = useState<Record<string, string[]>>(() =>
    getStorageItemSync<Record<string, string[]>>('taio_dismissed_template_suggestions', {})
  );
  const [expandedSuggestionGaps, setExpandedSuggestionGaps] = useState<Record<string, boolean>>({});
  const [editingDayCloseTimeGapKey, setEditingDayCloseTimeGapKey] = useState<string | null>(null);
  const dismissedTemplateIds = useMemo(
    () => dismissedSuggestionsMap[day] || [],
    [dismissedSuggestionsMap, day]
  );

  const dismissSuggestionForDay = (sugId: string) => {
    setDismissedSuggestionsMap(prev => {
      const existing = prev[day] || [];
      if (existing.includes(sugId)) return prev;
      const next = { ...prev, [day]: [...existing, sugId] };
      setStorageItemSync('taio_dismissed_template_suggestions', next);
      return next;
    });
  };

  const handleAcceptTemplateSuggestion = (sug: TemplateSuggestionItem) => {
    if (!sug.templateBlock) return;
    const isPastDaySheet = day < today;
    const created = materializeTemplateBlock({
      templateItem: {
        id: sug.templateBlock.id,
        text: sug.templateBlock.title,
        date: day,
        start: sug.freeStart,
        end: toTime((toMins(sug.freeStart) + sug.suggestedDurationMins) % 1440),
        status: isPastDaySheet ? 'done' : 'open',
        carryCount: 0,
        origin: 'planned',
        isTemplateBlock: true,
        goalId: sug.templateBlock.goalId,
        goalName: sug.templateBlock.goalName,
        milestoneId: sug.templateBlock.milestoneId,
        milestoneName: sug.templateBlock.milestoneName,
      },
      date: day,
      overrideText: sug.title,
      overrideStart: sug.freeStart,
      overrideDurationMins: sug.suggestedDurationMins,
      overrideStatus: isPastDaySheet ? 'done' : 'open',
      overrideExtra: isPastDaySheet
        ? { recordSource: 'manual_log', isManualPast: true, estimateMins: sug.suggestedDurationMins }
        : { estimateMins: sug.suggestedDurationMins },
      silentUndo: true,
    });
    if (isPastDaySheet) {
      updateDailyCardItem(created.id, {
        recordSource: 'manual_log',
        confirmedAt: Date.now(),
      });
    }
    showToast?.(
      t('journal:template.materializedToast', {
        title: created.text,
        start: created.start,
        end: created.end,
        defaultValue: `Đã thêm "${created.text}" (${created.start}–${created.end})`,
      }),
      () => {
        removeDailyCardItem(created.id);
        setBlocks(prev =>
          prev.map(b => {
            if (b.id !== sug.templateBlock!.id || !b.dailyOverrides?.[day]) return b;
            const nextOv = { ...b.dailyOverrides };
            delete nextOv[day];
            return { ...b, dailyOverrides: nextOv, updatedAt: Date.now() };
          })
        );
      },
      'confirmation',
      t('common.undo', 'Hoàn tác')
    );
  };

  // PRD v0.3.61 Part H5: Items awaiting user confirmation or auto-logged on this day
  const autoConfirmableItems = useMemo(
    () => rawDayItems.filter(i => i.status === 'auto_done' || i.status === 'awaiting_confirm'),
    [rawDayItems]
  );

  const items = useMemo(() => {
    const flexItems = rawDayItems.filter(i => !i.start);
    return [...timed, ...flexItems];
  }, [timed, rawDayItems]);

  const flex = rawDayItems.filter(i => !i.start).reverse(); // oldest first, in the order they were written
  // PRD v0.3.58 Part C3: Đếm đủ trạng thái open, left, in_progress
  const leftover = dailyCardItems.filter(
    i => i.date < day && (i.status === 'open' || i.status === 'left' || i.status === 'in_progress')
  );
  const gapSlots: GapWithSuggestions[] = useMemo(() => {
    return computeGapsWithSuggestions({
      date: day,
      realItems: timed,
      templateBlocks: showTemplateBlocks ? (blocks || []) : [],
      dayCloseConfig: showTemplateBlocks ? dayCloseConfig : undefined,
      dayCloseOverrideForDate: dayCloseOverrides?.[day],
      isDayClosed: getDayCloseStatus(closedDays, day) === 'closed',
      dismissedIds: dismissedTemplateIds,
      nowMins: isToday ? nowMins : 0,
      defaultDurationMins: defaultTaskDurationMins,
      dayCloseTitle: t('journal:dayClose.suggestionTitle', 'Khép lại hôm nay'),
    });
  }, [
    day,
    timed,
    showTemplateBlocks,
    blocks,
    dayCloseConfig,
    dayCloseOverrides,
    closedDays,
    dismissedTemplateIds,
    isToday,
    nowMins,
    defaultTaskDurationMins,
    t,
  ]);
  const gaps = useMemo(() => gapSlots.filter(g => !g.isStandaloneSlot), [gapSlots]);
  const gapAfter = new Map(gaps.map(g => [g.afterId, g]));
  const boundIds = new Set(gaps.map(g => timed.find(t => t.start === g.end)?.id));
  const overlapIds = useMemo(() => findOverlapItemIds(timed), [timed]);

  const timelineEntries = useMemo(() => {
    type TimelineEntry =
      | { kind: 'task'; sortMins: number; key: string; item: (typeof timed)[number] }
      | { kind: 'gap'; sortMins: number; key: string; gap: GapWithSuggestions };
    const taskEntries: TimelineEntry[] = timed.map(it => ({
      kind: 'task',
      sortMins: toMins(it.start!),
      key: `task-${it.id}`,
      item: it,
    }));
    const gapEntries: TimelineEntry[] = gapSlots.map((g, idx) => ({
      kind: 'gap',
      sortMins: toMins(g.start),
      key: `gap-${g.start}-${g.end}-${idx}`,
      gap: g,
    }));
    return [...taskEntries, ...gapEntries].sort((a, b) => {
      if (a.sortMins !== b.sortMins) return a.sortMins - b.sortMins;
      return a.kind === 'task' ? -1 : 1;
    });
  }, [timed, gapSlots]);

  // Composer for timed lines (prefilled with the next free time after accepting a duration)
  const [draft, setDraft] = useState('');
  const [pill, setPill] = useState<number | null>(null); // accepted duration for the draft
  const [flexDraft, setFlexDraft] = useState('');
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [pickerItemId, setPickerItemId] = useState<string | null>(null);
  const [overlapTargetId, setOverlapTargetId] = useState<string | null>(null);
  const [rowMenuItemId, setRowMenuItemId] = useState<string | null>(null);
  const [dateChangeItemId, setDateChangeItemId] = useState<string | null>(null);
  const [batchDateChangeOpen, setBatchDateChangeOpen] = useState<boolean>(false);
  const [leftoverExpanded, setLeftoverExpanded] = useState<boolean>(false);
  const [hashFilter, setHashFilter] = useState<string>('');
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChangeDateForIds = (ids: string[], targetDate: string) => {
    moveDailyCardItemsToDate(ids, targetDate);
    ensureDayStickiesForDates([targetDate]);
  };

  // PRD v0.3.37 Part D: Drag & Drop state
  const [hoveredHandleItemId, setHoveredHandleItemId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<{
    type: 'gap' | 'task' | 'flex';
    time?: string;
    targetId?: string;
  } | null>(null);
  const [keyboardShiftState, setKeyboardShiftState] = useState<{
    itemId: string;
    currentStartMins: number;
    initialStartMins: number;
    durationMins: number;
  } | null>(null);

  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null);

  const handleRowMouseEnter = (id: string) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      setHoveredHandleItemId(id);
    }, 600);
  };

  const handleRowMouseLeave = (id: string) => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (hoveredHandleItemId === id && !isDragging) {
      setHoveredHandleItemId(null);
    }
  };

  // PRD v0.3.37 Part D2: Unified moveItemToTime for drag-and-drop, Play, "Xếp vào", and time shifting
  const moveItemToTime = (
    itemId: string,
    newStart?: string, // undefined = unschedule (to "Chưa xếp giờ")
    options?: {
      fitGap?: boolean;
      mode?: 'parallel' | 'replace' | 'gap';
      targetBlockId?: string;
      shiftAfter?: boolean;
      targetDay?: string;
      customDuration?: number;
      isBatch?: boolean;
    }
  ) => {
    // 1. If dropping onto another day
    if (options?.targetDay && options.targetDay !== day) {
      const it = items.find(i => i.id === itemId);
      if (!it) return;
      const saved = { ...it };
      updateDailyCardItem(itemId, {
        date: options.targetDay,
        start: newStart,
        end: newStart && it.end && it.start ? toTime(toMins(newStart) + (toMins(it.end) - toMins(it.start))) : undefined,
      });
      showToast?.(
        language === 'vi' ? `Đã chuyển sang ngày ${options.targetDay}` : `Moved to ${options.targetDay}`,
        () => {
          updateDailyCardItem(itemId, { date: saved.date, start: saved.start, end: saved.end });
        },
        'confirmation',
        language === 'vi' ? 'Hoàn tác' : 'Undo'
      );
      return;
    }

    // 2. Unschedule (Drop into "Chưa xếp giờ")
    if (!newStart) {
      const it = items.find(i => i.id === itemId);
      if (!it) return;
      const saved = { ...it };
      const newExtra = { ...(it.extra as Record<string, unknown> || {}) };
      delete newExtra.parallelOf;
      const dur = durationOf(it);
      if (dur) newExtra.estimateMins = dur;

      updateDailyCardItem(itemId, {
        start: undefined,
        end: undefined,
        extra: newExtra,
      });
      if (isToday) {
        updateScheduleEntry(itemId, {
          startTime: '',
          endTime: '',
          extra: newExtra,
        }, { updateDailyCardItem, setBlocks, dailyCardItems });
      }

      showToast?.(
        language === 'vi' ? `Đã chuyển "${it.text}" về Chưa xếp giờ` : `Moved "${it.text}" to unscheduled`,
        () => {
          updateDailyCardItem(itemId, {
            start: saved.start,
            end: saved.end,
            extra: saved.extra,
          });
          if (isToday && saved.start && saved.end) {
            updateScheduleEntry(itemId, {
              startTime: saved.start,
              endTime: saved.end,
              extra: saved.extra,
            }, { updateDailyCardItem, setBlocks, dailyCardItems });
          }
        },
        'confirmation',
        language === 'vi' ? 'Hoàn tác' : 'Undo'
      );
      return;
    }

    // 3. Moving to a specific time
    const it = items.find(i => i.id === itemId);
    if (!it) return;
    const saved = { ...it };

    // Duration calculation
    let dur = options?.customDuration || durationOf(it) || (it.extra as Record<string, unknown> | undefined)?.estimateMins as number | undefined || 30;
    const newStartMins = toMins(newStart);
    let newEndMins = Math.min(23 * 60 + 59, newStartMins + dur);

    // If options.fitGap and gap exists, fit within gap
    if (options?.fitGap) {
      const matchingGap = gaps.find(g => g.start === newStart);
      if (matchingGap && matchingGap.mins > 0 && dur > matchingGap.mins) {
        dur = matchingGap.mins;
        newEndMins = newStartMins + dur;
      }
    }

    const newEndStr = toTime(newEndMins);
    const newExtra = { ...(it.extra as Record<string, unknown> || {}) };

    // Check if target is another task (Parallel by default as per v0.3.37 Part D2.3)
    if (options?.targetBlockId) {
      const target = timed.find(t => t.id === options.targetBlockId);
      if (target && target.id !== it.id) {
        newExtra.parallelOf = target.id;
        const targetStart = target.start || newStart;
        const targetStartMins = toMins(targetStart);
        const pEndMins = Math.min(23 * 60 + 59, targetStartMins + dur);
        const pEndStr = toTime(pEndMins);

        updateDailyCardItem(itemId, {
          start: targetStart,
          end: pEndStr,
          extra: newExtra,
        });
        if (isToday) {
          updateScheduleEntry(itemId, {
            startTime: targetStart,
            endTime: pEndStr,
            extra: newExtra,
          }, { updateDailyCardItem, setBlocks, dailyCardItems });
        }

        showToast?.(
          language === 'vi'
            ? `Đã xếp song song với "${target.text}" (${targetStart}–${pEndStr})`
            : `Scheduled parallel with "${target.text}" (${targetStart}–${pEndStr})`,
          () => {
            updateDailyCardItem(itemId, {
              start: saved.start,
              end: saved.end,
              extra: saved.extra,
            });
            if (isToday && saved.start && saved.end) {
              updateScheduleEntry(itemId, {
                startTime: saved.start,
                endTime: saved.end,
                extra: saved.extra,
              }, { updateDailyCardItem, setBlocks, dailyCardItems });
            }
          },
          'confirmation',
          language === 'vi' ? 'Hoàn tác' : 'Undo'
        );
        return;
      }
    }

    // Normal move to time (Gap or empty space)
    delete newExtra.parallelOf;
    updateDailyCardItem(itemId, {
      start: newStart,
      end: newEndStr,
      extra: newExtra,
    });
    if (isToday) {
      updateScheduleEntry(itemId, {
        startTime: newStart,
        endTime: newEndStr,
        extra: newExtra,
      }, { updateDailyCardItem, setBlocks, dailyCardItems });
    }

    // Check auto-shift subsequent tasks
    const shouldShift = options?.shiftAfter ?? autoShiftAfter;
    const oldStartMins = it.start ? toMins(it.start) : null;
    const delta = oldStartMins !== null ? newStartMins - oldStartMins : 0;

    const shiftedSnapshots: { id: string; start?: string; end?: string }[] = [];

    if (shouldShift && oldStartMins !== null && delta !== 0) {
      const subsequentTasks = timed.filter(t => 
        t.id !== it.id && 
        t.start && 
        toMins(t.start) > oldStartMins &&
        !t.isTemplateBlock &&
        !boundIds.has(t.id)
      );

      for (const subTask of subsequentTasks) {
        if (!subTask.start) continue;
        shiftedSnapshots.push({ id: subTask.id, start: subTask.start, end: subTask.end });
        const subStartMins = toMins(subTask.start) + delta;
        const subDur = durationOf(subTask) || 30;
        const clampedStartMins = Math.max(0, Math.min(23 * 60 + 30, subStartMins));
        const clampedEndMins = Math.min(23 * 60 + 59, clampedStartMins + subDur);
        const nextStartStr = toTime(clampedStartMins);
        const nextEndStr = toTime(clampedEndMins);
        updateDailyCardItem(subTask.id, {
          start: nextStartStr,
          end: nextEndStr,
        });
        if (isToday) {
          updateScheduleEntry(subTask.id, {
            startTime: nextStartStr,
            endTime: nextEndStr,
          }, { updateDailyCardItem, setBlocks, dailyCardItems });
        }
      }
    }

    if (!options?.isBatch) {
      showToast?.(
        language === 'vi'
          ? `Đã chuyển sang ${newStart}–${newEndStr}`
          : `Moved to ${newStart}–${newEndStr}`,
        () => {
          updateDailyCardItem(itemId, {
            start: saved.start,
            end: saved.end,
            extra: saved.extra,
          });
          if (isToday && saved.start && saved.end) {
            updateScheduleEntry(itemId, {
              startTime: saved.start,
              endTime: saved.end,
              extra: saved.extra,
            }, { updateDailyCardItem, setBlocks, dailyCardItems });
          }
          // restore any shifted tasks
          for (const s of shiftedSnapshots) {
            updateDailyCardItem(s.id, { start: s.start, end: s.end });
            if (isToday && s.start && s.end) {
              updateScheduleEntry(s.id, { startTime: s.start, endTime: s.end }, { updateDailyCardItem, setBlocks, dailyCardItems });
            }
          }
        },
        'confirmation',
        language === 'vi' ? 'Hoàn tác' : 'Undo'
      );
    }
  };

  // Drag start/end helpers
  const handleDragStart = (id: string, e: React.DragEvent) => {
    setIsDragging(true);
    setDraggedItemId(id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragEnd = () => {
    setIsDragging(false);
    setDraggedItemId(null);
    setDragOverTarget(null);
    setHoveredHandleItemId(null);
  };

  // PRD v0.3.33 Part F2.2: Parallel and shift actions for overlapping tasks
  const handleMakeParallel = (targetItem: DailyCardItem) => {
    const idx = timed.findIndex(t => t.id === targetItem.id);
    const prev = idx > 0 ? timed[idx - 1] : null;
    const parentId = prev ? prev.id : undefined;
    updateScheduleEntry(
      targetItem.id,
      {
        extra: { ...(targetItem.extra || {}), parallelOf: parentId }
      },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );
    showToast?.(language === 'vi' ? 'Đã chuyển thành việc làm song song!' : 'Marked as parallel task!');
  };

  const handleShiftAfter = (targetItem: DailyCardItem) => {
    const idx = timed.findIndex(t => t.id === targetItem.id);
    const prev = idx > 0 ? timed[idx - 1] : null;
    if (!prev?.end) return;
    const dur = durationOf(targetItem) || 30;
    const newStartMins = toMins(prev.end);
    const newEndMins = newStartMins + dur;
    updateScheduleEntry(
      targetItem.id,
      {
        startTime: toTime(newStartMins),
        endTime: toTime(newEndMins),
      },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );
    showToast?.(language === 'vi' ? `Đã dời việc sau sang ${toTime(newStartMins)}!` : `Shifted to start after at ${toTime(newStartMins)}!`);
  };

  // PRD v0.3.35 E2 & E4.5: Postpone fixed template block
  const handlePostponeTemplateBlock = (templateItem: DailyCardItem, minutes: number) => {
    if (!templateItem.start || !templateItem.end) return;
    const newStart = toTime(toMins(templateItem.start) + minutes);
    const newEnd = toTime(toMins(templateItem.end) + minutes);
    updateDailyCardItem(templateItem.id, { start: newStart, end: newEnd });
    if (isToday) {
      updateScheduleEntry(templateItem.id, { startTime: newStart, endTime: newEnd }, { updateDailyCardItem, setBlocks, dailyCardItems });
    }
    showToast?.(language === 'vi' ? `Đã lùi khung "${templateItem.text}" thêm ${minutes}p (${newStart}–${newEnd})` : `Postponed "${templateItem.text}" by ${minutes}m (${newStart}–${newEnd})`);
  };

  // v0.3.34 Part B & v0.3.61 Part A: Instant Start button & loop-free Decision State Machine
  const [startConflictModal, setStartConflictModal] = useState<{
    item: DailyCardItem;
    type: 'overrun' | 'already_running' | 'past_time';
    options: StartTaskDecisionOptions;
    runningTask?: any;
    nextTask?: any;
    overrunMins?: number;
    gapMins?: number;
  } | null>(null);

  const handleStartItemNow = (
    rawIt: DailyCardItem & { isTemplateBlock?: boolean },
    options?: StartTaskDecisionOptions
  ) => {
    // PRD v0.3.61 Part G1/J4: Pressing Play on Day Close opens Check-In/Close flow instead of work timer
    if (rawIt.id === 'b-user-dayclose' || rawIt.id === 'b-ritual-close') {
      const matchingBlock = (scheduleBlocks || []).find(b => b.id === rawIt.id);
      if (matchingBlock) {
        openFullCheckInForBlock(matchingBlock, 'manual');
      } else {
        openCloseDayModalForDate(day);
      }
      return;
    }

    // PRD v0.3.61 Part J3: Materialize template block into a concrete DailyCardItem on first interaction
    let it: DailyCardItem = rawIt;
    if (rawIt.isTemplateBlock) {
      it = materializeTemplateBlock({
        templateItem: rawIt,
        date: day,
        silentUndo: true,
      });
    }

    const decision = evaluateStartTaskStep({
      item: it,
      options,
      activeRunningTask: currentBlock,
      scheduleBlocks: scheduleBlocks || [],
      nowMins,
      defaultDurationMins: defaultTaskDurationMins,
    });

    if (decision.outcome === 'prompt') {
      setStartConflictModal({
        item: it,
        type: decision.modalType,
        options: decision.preservedOptions,
        runningTask: decision.runningTask,
        nextTask: decision.nextTask,
        overrunMins: decision.overrunMins,
        gapMins: decision.gapMins,
      });
      return;
    }

    const startHM = toTime(nowMins);
    if (decision.shouldReplaceRunning && currentBlock) {
      updateScheduleEntry(
        currentBlock.id,
        {
          endTime: startHM,
          status: 'partly_done',
          returnPoint: currentBlock.title,
          timeboxEndOutcome: 'continue_later',
          extra: {
            ...((currentBlock.extra as Record<string, unknown>) || {}),
            startedAt: undefined,
          },
        },
        { updateDailyCardItem, setBlocks, dailyCardItems }
      );
    }

    const dur = decision.durationMins;
    const extra = (it.extra as Record<string, unknown> | undefined) || {};

    updateScheduleEntry(
      it.id,
      {
        startTime: decision.effectiveStart,
        endTime: decision.effectiveEnd,
        status: 'in_progress',
        extra: {
          ...extra,
          startedAt: Date.now(),
          estimateMins: dur,
          parallelOf: decision.isParallel && currentBlock ? currentBlock.id : undefined,
        },
        ...((it.date !== day ? { date: day } : {}) as any),
      },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );

    // PRD v0.3.61 Part I Rule 1 & v0.3.63 A-2: Pin focus task and request clock open cleanly (Main computes & pushes state)
    setFocusTaskId(it.id);

    openClockWindowWithSync();

    showToast?.(t('journal:startedTaskToast', { title: it.text, mins: dur, defaultValue: `▶ Bắt đầu "${it.text}" (${dur}p)` }));
    setStartConflictModal(null);
  };

  const handleStopRunningItem = (it: DailyCardItem) => {
    const matchingBlock = (scheduleBlocks || []).find(b => b.id === it.id);
    if (!matchingBlock) {
      showToast?.(t('checkin.itemNotFound', 'Không tìm thấy thông tin công việc.'));
      return;
    }
    setCheckInBlock(matchingBlock);
    setCheckInModalOpen(true);
  };

  // Multi-row selection & actions (PRD FIX v0.3.32 Part C3)
  const {
    selectedIds,
    selectRow,
    clearSelection,
    selectAll,
    deleteSelected,
    copySelected,
    undoToast,
    handleUndo,
    handleRowPointerDown,
    handleRowPointerEnter,
  } = useRowSelection({
    items,
    isEditing: editing !== null,
    onDeleteItems: toDelete => {
      toDelete.forEach(it => removeDailyCardItem(it.id));
    },
    onRestoreItems: restored => {
      restored.forEach(it => {
        addDailyCardItem({
          text: it.text,
          date: it.date,
          start: it.start,
          end: it.end,
          goalId: it.goalId,
          goalName: it.goalName,
          milestoneId: it.milestoneId,
          milestoneName: it.milestoneName,
          status: it.status,
          extra: it.extra,
        });
      });
    },
  });

  const handlePerformDrop = (newStart?: string, options?: { fitGap?: boolean; targetBlockId?: string }) => {
    if (!draggedItemId) return;

    // Check if dragging multi-select
    if (selectedIds.has(draggedItemId) && selectedIds.size > 1) {
      const selectedList = items.filter(i => selectedIds.has(i.id));
      const anchor = selectedList.find(i => i.id === draggedItemId) || selectedList[0];
      const anchorStartMins = anchor.start ? toMins(anchor.start) : nowMins;
      const targetStartMins = newStart ? toMins(newStart) : nowMins;
      const delta = targetStartMins - anchorStartMins;

      selectedList.forEach((it, idx) => {
        if (!newStart) {
          moveItemToTime(it.id, undefined, { isBatch: true });
        } else {
          const itStartMins = it.start ? toMins(it.start) + delta : targetStartMins + idx * 30;
          const clamped = Math.max(0, Math.min(23 * 60 + 30, itStartMins));
          moveItemToTime(it.id, toTime(clamped), {
            fitGap: options?.fitGap,
            targetBlockId: options?.targetBlockId,
            isBatch: true,
          });
        }
      });

      showToast?.(
        language === 'vi' ? `Đã dời ${selectedList.length} việc` : `Moved ${selectedList.length} tasks`,
        undefined,
        'confirmation'
      );
    } else {
      moveItemToTime(draggedItemId, newStart, {
        fitGap: options?.fitGap,
        targetBlockId: options?.targetBlockId,
      });
    }

    handleDragEnd();
  };

  // Keyboard navigation for shifting time (Requirement D2.9)
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;

      if (e.code === 'Space' && selectedIds.size > 0 && !keyboardShiftState) {
        const firstSelectedId = Array.from(selectedIds)[0];
        const it = items.find(i => i.id === firstSelectedId);
        if (it && it.start) {
          e.preventDefault();
          const sMins = toMins(it.start);
          setKeyboardShiftState({
            itemId: it.id,
            currentStartMins: sMins,
            initialStartMins: sMins,
            durationMins: durationOf(it) || 30,
          });
          showToast?.(
            language === 'vi' ? 'Dời giờ: Phím Lên/Xuống để chỉnh, Enter để chốt, Esc để hủy' : 'Shift time: Arrow keys to adjust, Enter to drop, Esc to cancel',
            undefined,
            'confirmation'
          );
        }
      } else if (keyboardShiftState) {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setKeyboardShiftState(prev => prev ? {
            ...prev,
            currentStartMins: Math.max(0, prev.currentStartMins - 15),
          } : null);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setKeyboardShiftState(prev => prev ? {
            ...prev,
            currentStartMins: Math.min(23 * 60 + 30, prev.currentStartMins + 15),
          } : null);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const targetTime = toTime(keyboardShiftState.currentStartMins);
          moveItemToTime(keyboardShiftState.itemId, targetTime);
          setKeyboardShiftState(null);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setKeyboardShiftState(null);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedIds, items, keyboardShiftState, language, showToast]);

  const handlePasteMultiLine = (e: React.ClipboardEvent<HTMLInputElement>, isFlex: boolean = false) => {
    const pasted = e.clipboardData.getData('text');
    if (pasted && pasted.includes('\n')) {
      e.preventDefault();
      const rawLines = pasted.split('\n').map(l => l.trim()).filter(Boolean);
      rawLines.forEach(line => {
        commitQuickLine(line, day, { addDailyCardItem, goals, defaultDurationMins: defaultTaskDurationMins });
      });
      if (isFlex) setFlexDraft('');
      else setDraft('');
    }
  };

  const touchTimerRef = useRef<NodeJS.Timeout | null>(null);
  const handleTouchStart = (id: string) => {
    touchTimerRef.current = setTimeout(() => {
      try { navigator.vibrate?.(40); } catch {}
      setHoveredHandleItemId(id);
      selectRow(id, false, true);
    }, 600);
  };
  const handleTouchEnd = () => {
    if (touchTimerRef.current) {
      clearTimeout(touchTimerRef.current);
      touchTimerRef.current = null;
    }
  };

  const handleCarrySelectedToTomorrow = () => {
    const d = new Date(day);
    d.setDate(d.getDate() + 1);
    const tomorrowStr = getDeviceCalendarDate(d);
    const toCarry = items.filter(i => selectedIds.has(i.id));
    toCarry.forEach(it => {
      updateDailyCardItem(it.id, {
        date: tomorrowStr,
        carryCount: (it.carryCount || 0) + 1,
        carriedFromId: it.carriedFromId || it.id,
      });
    });
    clearSelection();
  };

  const parsed = parseTimedText(draft);
  const suggested = parsed.time && parsed.rest && !parsed.durationMins ? suggestDuration(parsed.rest, undefined, dailyCardItems) : null;

  const commitDraft = (shouldRefocus: boolean = true) => {
    if (!draft.trim()) return;
    const p = parseTimedText(draft);
    if (!p.rest && !p.time) return;

    // Use unified commitQuickLine (FIX v0.3.28 A1 & A3 & v0.3.61 H2/H3)
    const createdId = commitQuickLine(draft, day, {
      addDailyCardItem,
      goals,
      defaultDurationMins: defaultTaskDurationMins,
    });
    setPill(null);

    const dur = p.durationMins ?? pill ?? (p.time ? defaultTaskDurationMins : undefined);
    const end = dur && p.time ? toTime(toMins(p.time) + dur) : undefined;
    if (createdId && p.time) {
      applyPastTaskBehavior(createdId, p.rest || draft.trim(), p.time, end, dur);
    }

    setDraft(end ? `${nextFreeStart([...timed, { id: createdId || 'new', start: p.time, end } as DailyCardItem], toMins(end))} ` : '');
    if (shouldRefocus) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  const saveEdit = (it: DailyCardItem & { isTemplateBlock?: boolean }, keepEditing: boolean = false) => {
    const p = parseTimedText(editText);
    if (!p.rest && !p.time) {
      if (it.isTemplateBlock) {
        if (!keepEditing) setEditing(null);
        return;
      }
      removeDailyCardItem(it.id);
      setEditing(null);
      return;
    }

    // PRD v0.3.61 Part J4: Day close block allows editing ONLY time and duration (title stays locked)
    if (it.id === 'b-user-dayclose' || it.id === 'b-ritual-close') {
      const nextTime = p.time || it.start || '22:30';
      const nextDur = p.durationMins ?? durationOf(it) ?? 15;
      const nextEnd = toTime((toMins(nextTime) + nextDur) % 1440);
      setDayCloseOverrides(prev => ({
        ...prev,
        [day]: {
          ...(prev[day] || {}),
          time: nextTime,
          endTime: nextEnd,
          durationMins: nextDur,
        },
      }));
      if (p.rest && p.rest.trim() !== it.text.trim()) {
        showToast?.(t('journal:dayCloseTitleLocked', 'Khung Khép lại ngày giữ nguyên tên; đã cập nhật giờ và thời lượng.'));
      }
      if (!keepEditing) setEditing(null);
      return;
    }

    // Goal tag detection on edit (FIX v0.3.28 A3)
    let goalId = it.goalId;
    let goalName = it.goalName;
    let milestoneId = it.milestoneId;
    let milestoneName = it.milestoneName;
    let text = p.rest;
    const goalTagMatch = text.match(/#([a-zA-Zà-ỹÀ-Ỹ0-9_]+)/g);
    if (goalTagMatch && goals.length) {
      for (const rawTagWithHash of goalTagMatch) {
        const tag = rawTagWithHash.slice(1);
        if (/^[1-9]$/.test(tag)) continue;
        const matchedGoal = matchGoalByTag(tag, goals);
        if (matchedGoal) {
          goalId = matchedGoal.id;
          goalName = matchedGoal.name;
          milestoneId = undefined;
          milestoneName = undefined;
          text = text.replace(rawTagWithHash, ' ').replace(/\s+/g, ' ').trim();
        }
      }
    }

    // PRD v0.3.61 Part J3: Editing a template block materializes a new concrete DailyCardItem for this day only
    if (it.isTemplateBlock) {
      materializeTemplateBlock({
        templateItem: it,
        date: day,
        overrideText: text || it.text,
        overrideStart: p.time || it.start,
        overrideDurationMins: p.durationMins,
      });
      if (!keepEditing) setEditing(null);
      return;
    }

    const oldDur = durationOf(it);
    const existingExtra = (it.extra as Record<string, unknown> | undefined) || {};
    const oldEst = typeof existingExtra.estimateMins === 'number' ? existingExtra.estimateMins : undefined;
    const dur = p.durationMins ?? oldDur ?? oldEst ?? (p.time ? defaultTaskDurationMins : undefined);
    const oldStartMins = it.start ? toMins(it.start) : null;
    const newStartMins = p.time ? toMins(p.time) : null;

    if (p.time) {
      const newExtra: Record<string, unknown> = { ...existingExtra };
      if (dur) newExtra.estimateMins = dur;
      if (p.durationMins) {
        newExtra.isDefaultEstimate = false;
      }
      const newEnd = dur ? toTime(toMins(p.time) + dur) : undefined;
      const updated = updateDailyCardItem(it.id, {
        text,
        goalId,
        goalName,
        milestoneId,
        milestoneName,
        start: p.time,
        end: newEnd,
        isDefaultEstimate: p.durationMins ? false : it.isDefaultEstimate,
        extra: newExtra,
      });
      if (!updated) {
        showToast?.(t('journal:saveFailed', 'Không lưu được thay đổi. Đã giữ nguyên nội dung để bạn thử lại.'), undefined, 'error');
        return;
      }

      // PRD v0.3.35 E3: Auto-shift subsequent tasks if switch is ON
      if (autoShiftAfter && oldStartMins !== null && newStartMins !== null && oldStartMins !== newStartMins) {
        const delta = newStartMins - oldStartMins;
        const subsequentTasks = timed.filter(t => 
          t.id !== it.id && 
          t.start && 
          toMins(t.start) > oldStartMins &&
          !t.isTemplateBlock &&
          !(t as any).isScheduledEvent &&
          !boundIds.has(t.id)
        );

        for (const subTask of subsequentTasks) {
          if (!subTask.start) continue;
          const subStartMins = toMins(subTask.start) + delta;
          const subDur = durationOf(subTask) || defaultTaskDurationMins || 30;
          const clampedStartMins = Math.max(0, Math.min(23 * 60 + 30, subStartMins));
          const clampedEndMins = Math.min(23 * 60 + 59, clampedStartMins + subDur);
          const nextStartStr = toTime(clampedStartMins);
          const nextEndStr = toTime(clampedEndMins);
          updateDailyCardItem(subTask.id, {
            start: nextStartStr,
            end: nextEndStr,
          });
        }
      }
    } else {
      // Time removed -> unscheduled
      const newExtra = { ...existingExtra };
      if (p.durationMins ?? oldEst) {
        newExtra.estimateMins = p.durationMins ?? oldEst;
      } else {
        delete newExtra.estimateMins;
      }
      const updated = updateDailyCardItem(it.id, {
        text,
        goalId,
        goalName,
        milestoneId,
        milestoneName,
        start: undefined,
        end: undefined,
        extra: newExtra,
      });
      if (!updated) {
        showToast?.(t('journal:saveFailed', 'Không lưu được thay đổi. Đã giữ nguyên nội dung để bạn thử lại.'), undefined, 'error');
        return;
      }
    }
    if (!keepEditing) {
      setEditing(null);
    }
  };

  const lineText = (it: DailyCardItem) => {
    const est = (it.extra as Record<string, unknown> | undefined)?.estimateMins as number | undefined;
    if (it.start) {
      return `${it.start} ${it.text}${durationOf(it) ? ` ${durationOf(it)}p` : ''}`;
    }
    return est ? `${it.text} ${est}p` : it.text;
  };

  const pillStyle: React.CSSProperties = { border: `1px solid ${c.line}`, color: c.muted };

  const renderGoalBadge = (it: DailyCardItem, isEditingLine: boolean) => {
    const hasGoal = !!it.goalId;
    const extra = (it.extra as Record<string, unknown> | undefined) || {};
    // PRD v0.3.37 Part C1 & C2: Chip is default hidden on line unless high-confidence and user enabled inline chip
    const sug = (!hasGoal && !extra.dismissGoalSuggestion)
      ? findHighConfidenceGoalSuggestion(isEditingLine ? editText : it.text, goals)
      : null;
    const isPickerOpen = pickerItemId === it.id;

    const goalLabel = it.goalName
      ? `${it.goalName}${it.milestoneName ? ` › ${it.milestoneName}` : ''}`
      : null;

    return (
      <div className="relative inline-flex items-center gap-1 shrink-0">
        {hasGoal ? (
          <button
            type="button"
            onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
            onClick={() => setPickerItemId(isPickerOpen ? null : it.id)}
            className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium shrink-0 flex items-center gap-1 transition-colors border border-slate-200/60"
            title="Bấm để đổi hoặc bỏ gắn mục tiêu"
          >
            <span className="truncate max-w-[150px]">{goalLabel}</span>
          </button>
        ) : sug ? (
          <div className="inline-flex items-center rounded-lg border border-dashed border-amber-300 bg-amber-50/70 text-amber-900 text-[10.5px] overflow-hidden shrink-0">
            <span
              className="px-1.5 py-0.5 font-normal text-amber-800/90 truncate max-w-[130px]"
              title={`Gợi ý tự động từ từ khóa "${sug.matchedWord}"`}
            >
              Gợi ý: {sug.goal.name}{sug.milestone ? ` › ${sug.milestone.name}` : ''}
            </span>
            <button
              type="button"
              onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
              onClick={() => {
                updateDailyCardItem(it.id, {
                  goalId: sug.goal.id,
                  goalName: sug.goal.name,
                  milestoneId: sug.milestone?.id,
                  milestoneName: sug.milestone?.name,
                });
              }}
              className="px-1.5 py-0.5 font-bold hover:bg-emerald-100 text-emerald-700 transition-colors"
              title="Nhận gợi ý"
            >
              ✓
            </button>
            <button
              type="button"
              onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
              onClick={() => {
                updateDailyCardItem(it.id, {
                  extra: { ...extra, dismissGoalSuggestion: true }
                });
              }}
              className="px-1.5 py-0.5 font-bold hover:bg-slate-200 text-slate-500 hover:text-slate-800 border-l border-amber-200/80 transition-colors"
              title="Bỏ gợi ý"
            >
              ×
            </button>
            <button
              type="button"
              onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
              onClick={() => setPickerItemId(isPickerOpen ? null : it.id)}
              className="px-1 py-0.5 border-l border-amber-200/80 hover:bg-amber-100 text-amber-700"
              title="Chọn mục tiêu khác"
            >
              ▾
            </button>
          </div>
        ) : (
          <button
            type="button"
            onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
            onClick={() => setPickerItemId(isPickerOpen ? null : it.id)}
            className="text-[10.5px] px-1.5 py-0.5 rounded border border-dashed border-slate-300 hover:border-slate-400 hover:bg-slate-50 text-slate-500 font-normal shrink-0 transition-colors"
            title="Bấm để gắn mục tiêu hoặc gõ #tên"
          >
            Gắn mục tiêu
          </button>
        )}

        {isPickerOpen && (
          <GoalPicker
            taskTitle={isEditingLine ? editText : it.text}
            currentGoalId={it.goalId}
            currentMilestoneId={it.milestoneId}
            initialSearch={hashFilter}
            onSelect={(gId, gName, mId, mName) => {
              let updatedText = isEditingLine ? editText : it.text;
              if (hashFilter) {
                updatedText = updatedText.replace(new RegExp(`#${hashFilter}\\b|#${hashFilter}$`), '').trim();
                if (isEditingLine) setEditText(updatedText);
              }
              if ((it as DailyCardItem & { isTemplateBlock?: boolean }).isTemplateBlock && it.id !== 'b-user-dayclose') {
                const materialized = materializeTemplateBlock({
                  templateItem: it as DailyCardItem & { isTemplateBlock?: boolean },
                  date: day,
                  overrideText: updatedText,
                });
                updateDailyCardItem(materialized.id, {
                  goalId: gId,
                  goalName: gName,
                  milestoneId: mId,
                  milestoneName: mName,
                });
              } else {
                updateScheduleEntry(
                  it.id,
                  {
                    title: updatedText,
                    goalId: gId,
                    goalName: gName,
                    milestoneId: mId,
                    milestoneName: mName,
                  },
                  { updateDailyCardItem, setBlocks, dailyCardItems }
                );
              }
              setPickerItemId(null);
              setHashFilter('');
            }}
            onClose={() => {
              setPickerItemId(null);
              setHashFilter('');
            }}
            className="right-0 top-full mt-1"
          />
        )}
      </div>
    );
  };

  const renderText = (it: DailyCardItem & { isTemplateBlock?: boolean }) =>
    editing === it.id ? (
      <div className="flex-1 flex items-center gap-2 min-w-0 relative">
        <input
          autoFocus value={editText}
          onChange={e => {
            const val = e.target.value;
            setJustCommittedId(null); // rule F2.2: typing resets commit stage
            setSavedTooltipId(null);
            setEditText(val);
            const hashMatch = val.match(/#([a-zA-Zà-ỹÀ-Ỹ0-9_-]*)$/);
            if (hashMatch) {
              setPickerItemId(it.id);
              setHashFilter(hashMatch[1]);
            } else if (pickerItemId === it.id && hashFilter) {
              setPickerItemId(null);
              setHashFilter('');
            }
          }}
          onBlur={() => {
            if (pickerItemId !== it.id) {
              saveEdit(it, false);
              setJustCommittedId(null);
              setSavedTooltipId(null);
            }
          }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              if (pickerItemId !== it.id) {
                e.preventDefault();
                if (justCommittedId === it.id) {
                  // Rule F2.2: Enter #2 on the same line opens subtask breakdown below
                  setJustCommittedId(null);
                  setSavedTooltipId(null);
                  setEditing(null);
                  setExpandedSubTaskIds(prev => new Set(prev).add(it.id));
                  setSubTaskInputOpenId(it.id);
                  setAutoFocusSubTaskId(it.id);
                } else {
                  // Rule F2.1: Enter #1 saves/commits line and keeps cursor, showing "Đã cập nhật" tooltip for 2s
                  saveEdit(it, true);
                  setJustCommittedId(it.id);
                  setSavedTooltipId(it.id);
                  if (savedTooltipTimeoutRef.current) clearTimeout(savedTooltipTimeoutRef.current);
                  savedTooltipTimeoutRef.current = setTimeout(() => {
                    setSavedTooltipId(null);
                    setJustCommittedId(null);
                  }, 2000);
                }
              }
            }
            if (e.key === 'Escape') {
              if (pickerItemId === it.id) {
                setPickerItemId(null);
                setHashFilter('');
              } else {
                setEditing(null);
                setJustCommittedId(null);
                setSavedTooltipId(null);
              }
            }
          }}
          className="flex-1 bg-transparent outline-none min-w-0" style={{ color: c.ink }}
        />
        {savedTooltipId === it.id && (
          <div className="absolute right-0 -top-7 z-30 pointer-events-none flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/90 text-white text-[11px] font-semibold shadow-lg backdrop-blur-xs border border-white/10 animate-in fade-in slide-in-from-bottom-1 duration-150">
            <Check className="w-3 h-3 text-emerald-400 stroke-[2.5]" />
            <span>{t('journal:updated', 'Đã cập nhật')}</span>
          </div>
        )}
        {showCommittedCheckmark === it.id && (
          <span className="text-[11px] font-bold text-emerald-600 animate-in fade-in duration-150">✓</span>
        )}
        {renderGoalBadge(it, true)}
      </div>
    ) : (
      <span
        className="flex-1 min-w-0 cursor-text flex items-center flex-wrap gap-1.5"
        style={{
          textDecoration: it.status === 'done'
            ? 'line-through'
            : it.status === 'auto_done'
              ? 'line-through'
              : undefined,
          textDecorationStyle: it.status === 'auto_done' ? 'dotted' : undefined,
          opacity: it.status === 'done'
            ? 0.5
            : it.status === 'auto_done'
              ? 0.72
              : it.isTemplateBlock
                ? 0.68
                : 1,
        }}
        onClick={() => { setEditing(it.id); setEditText(lineText(it)); }}
      >
        <span>{it.text.replace(/#\d\b/, '').trim()}</span>
        {priorityOf(it.text) < 99 && <span className="text-xs font-semibold" style={{ color: c.muted }}>#{priorityOf(it.text)}</span>}
        {it.status === 'auto_done' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setReviewAutoItemId(reviewAutoItemId === it.id ? null : it.id);
            }}
            className="text-[10.5px] px-1.5 py-0.5 rounded-full border border-dashed border-slate-400 text-slate-600 hover:bg-slate-100 font-medium shrink-0 cursor-pointer"
            title={t('journal:autoElapsed.clickToReview', 'Chạm để xác nhận hoặc chỉnh sửa')}
          >
            {t('journal:autoElapsed.badgeAutoDone', 'Ghi hộ')}
          </button>
        )}
        {it.status === 'awaiting_confirm' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setReviewAutoItemId(reviewAutoItemId === it.id ? null : it.id);
            }}
            className="text-[10.5px] px-1.5 py-0.5 rounded-full border border-dashed border-amber-500 text-amber-700 hover:bg-amber-50 font-semibold shrink-0 cursor-pointer"
            title={t('journal:autoElapsed.clickToReview', 'Chạm để xác nhận hoặc chỉnh sửa')}
          >
            {t('journal:autoElapsed.badgeAwaiting', 'Chờ xác nhận')}
          </button>
        )}
        {renderGoalBadge(it, false)}
      </span>
    );

  const taken = new Set<string>(skipped);
  const freeTotal = gaps.reduce((s, g) => s + g.mins, 0);

  const handleToggleItem = (it: DailyCardItem & { isTemplateBlock?: boolean }) => {
    if (it.id === 'b-user-dayclose' || it.id === 'b-ritual-close') {
      openCloseDayModalForDate(day);
      return;
    }
    if (it.status === 'auto_done' || it.status === 'awaiting_confirm') {
      updateDailyCardItem(it.id, {
        status: 'done',
        confirmedAt: Date.now(),
      });
      setReviewAutoItemId(null);
      return;
    }
    if (it.isTemplateBlock) {
      materializeTemplateBlock({
        templateItem: it,
        date: day,
        overrideStatus: it.status === 'done' ? 'open' : 'done',
      });
    } else {
      toggleDailyCardItem(it.id);
    }
  };

  const renderRowActionsMenu = (it: DailyCardItem & { isTemplateBlock?: boolean }, hoverGroupClass: string) => {
    if (it.isTemplateBlock) return null;
    const isMenuOpen = rowMenuItemId === it.id;
    const isDatePickerOpen = dateChangeItemId === it.id;
    const hasCarryInfo = (it.carryCount || 0) > 0 || !!it.originalDate || (it.carryHistory && it.carryHistory.length > 0);
    const fmtFull = (d: string) => {
      const p = d.split('-');
      return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : d;
    };
    const fmtShort = (d: string) => {
      const p = d.split('-');
      return p.length === 3 ? `${p[2]}/${p[1]}` : d;
    };

    return (
      <div className="relative flex items-center gap-1 shrink-0">
        {hasCarryInfo && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDateChangeItemId(null);
              setRowMenuItemId(isMenuOpen ? null : it.id);
            }}
            title={`${t('journal:dateChange.originalDate', 'Ngày gốc:')} ${fmtFull(it.originalDate || it.date)} · ${t('journal:dateChange.movedTimes', { count: it.carryCount || 1, defaultValue: `Đã dời ${it.carryCount || 1} lần` })}`}
            className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100/80 text-amber-800 hover:bg-amber-200/80 cursor-pointer transition-colors"
          >
            ↻{it.carryCount || 1}
          </button>
        )}

        <button
          type="button"
          title={t('journal:dateChange.moreActions', 'Thao tác khác (Đổi ngày, chi tiết)')}
          onClick={(e) => {
            e.stopPropagation();
            setDateChangeItemId(null);
            setRowMenuItemId(isMenuOpen ? null : it.id);
          }}
          className={`p-1 rounded-md hover:bg-black/10 text-slate-500 hover:text-slate-800 transition-all cursor-pointer ${
            isMenuOpen || isDatePickerOpen || selectedIds.has(it.id)
              ? 'opacity-100'
              : `opacity-70 sm:opacity-0 ${hoverGroupClass}:opacity-100`
          }`}
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>

        {isMenuOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute right-0 top-7 z-50 bg-white border border-slate-200 shadow-xl rounded-xl p-1.5 min-w-[180px] text-xs text-slate-800 space-y-1"
          >
            <button
              type="button"
              onClick={() => {
                setRowMenuItemId(null);
                setDateChangeItemId(it.id);
              }}
              className="w-full text-left px-2.5 py-1.5 hover:bg-slate-100 rounded-lg font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>{t('journal:dateChange.changeDate', 'Đổi ngày')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRowMenuItemId(null);
                setExpandedSubTaskIds(prev => new Set(prev).add(it.id));
                setSubTaskInputOpenId(it.id);
                setAutoFocusSubTaskId(it.id);
              }}
              className="w-full text-left px-2.5 py-1.5 hover:bg-slate-100 rounded-lg font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>{t('journal:dateChange.addSubtask', 'Thêm việc con')}</span>
            </button>
            {hasCarryInfo && (
              <div className="mt-1 pt-1.5 px-2.5 pb-1 border-t border-slate-100 text-[11px] text-slate-600 space-y-0.5">
                <div className="font-semibold text-slate-700 flex items-center gap-1">
                  <History className="w-3 h-3 text-amber-600" />
                  <span>{t('journal:dateChange.dateHistory', 'Lịch sử dời ngày')}</span>
                </div>
                <div>
                  {t('journal:dateChange.originalDate', 'Ngày gốc:')} <span className="font-semibold text-slate-800">{fmtFull(it.originalDate || it.date)}</span>
                </div>
                <div>
                  {t('journal:dateChange.movedTimes', { count: it.carryCount || 1, defaultValue: `Đã dời ${it.carryCount || 1} lần` })}
                </div>
                {it.carryHistory && it.carryHistory.length > 0 && (
                  <div className="text-[10px] text-slate-400 space-y-0.5 pt-0.5">
                    {it.carryHistory.slice(-3).map((h, idx) => (
                      <div key={idx}>{fmtShort(h.from)} → {fmtShort(h.to)}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {isDatePickerOpen && (
          <DateChangePopover
            currentDate={it.date}
            language={language}
            onSelectDate={(targetDate) => handleChangeDateForIds([it.id], targetDate)}
            onClose={() => setDateChangeItemId(null)}
            className="absolute right-0 top-7"
          />
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-2 text-[15px] leading-snug" style={{ color: c.ink }}>
      {/* PRD FIX v0.3.28 C1: LiveClockStrip at top of DaySheet */}
      <LiveClockStrip compact />

      {/* PRD FEATURE v0.3.31 B1 / v0.3.35 A3.4: Motivation Sticker at head of "Hôm nay" sheet */}
      {!isStickerCollapsed && (
        <MotivationSticker
          slotKey="start_day_sheet"
          context="start_day"
          size="note"
          className="mb-1"
          palette={c}
          collapsible
          isCollapsed={false}
          onToggleCollapse={() => {
            setIsStickerCollapsed(true);
            try { localStorage.setItem('taio_sheet_sticker_collapsed', 'true'); } catch {}
          }}
        />
      )}

      {/* Part E3.3 / v0.3.35 A3.4 / v0.3.61 Part J2: Summary line counts only real tasks */}
      <div className="flex items-center justify-between text-xs px-1 gap-2" style={{ color: c.muted }}>
        <span className="text-[11.5px] font-semibold shrink-0">
          {realTimedCount} {t('journal:summary.timedLabel', 'việc có giờ')} · {flex.length} {t('journal:summary.flexLabel', 'linh động')}
        </span>
        {isStickerCollapsed && (
          <div className="flex-1 min-w-0">
            <MotivationSticker
              slotKey="start_day_sheet"
              context="start_day"
              size="line"
              palette={c}
              collapsible
              isCollapsed={true}
              onToggleCollapse={() => {
                setIsStickerCollapsed(false);
                try { localStorage.setItem('taio_sheet_sticker_collapsed', 'false'); } catch {}
              }}
              className="!py-0.5 !px-1.5 !text-[11px] !border-none !bg-transparent"
            />
          </div>
        )}
        <button
          onClick={() => setShowTemplateBlocks(v => !v)}
          className="text-[11px] hover:underline cursor-pointer shrink-0"
          style={{ color: c.ink }}
        >
          {showTemplateBlocks ? t('journal:template.hide', 'Ẩn khung cố định') : t('journal:template.show', 'Hiện khung cố định')}
        </button>
      </div>

      {/* PRD v0.3.61 Part E7: Past unclosed day status banner & one-click Day Close trigger */}
      {day < today && getDayCloseStatus(closedDays, day) !== 'closed' && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border border-dashed border-amber-400/70 bg-amber-50/70 text-xs text-amber-900">
          <span className="font-medium">
            {t('journal:dayClose.pastUnclosedBanner', 'Ngày này chưa khép')}
          </span>
          <button
            type="button"
            onClick={() => openCloseDayModalForDate(day)}
            className="font-semibold underline underline-offset-2 text-amber-950 hover:opacity-80 cursor-pointer shrink-0"
          >
            {t('journal:dayClose.closeThisDayCta', 'Khép ngày này')}
          </button>
        </div>
      )}

      {/* PRD v0.3.61 Part H5: One-click confirm all auto-recorded tasks of this day */}
      {autoConfirmableItems.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border border-dashed border-slate-300 bg-white/70 text-xs text-slate-700">
          <span>
            {t('journal:autoElapsed.dayPendingCount', {
              count: autoConfirmableItems.length,
              defaultValue: `Có ${autoConfirmableItems.length} việc tự ghi nhận khi hết giờ`,
            })}
          </span>
          <button
            type="button"
            onClick={() => {
              const snapshot = autoConfirmableItems.map(i => ({ id: i.id, status: i.status, confirmedAt: i.confirmedAt }));
              const ts = Date.now();
              autoConfirmableItems.forEach(i => {
                updateDailyCardItem(i.id, { status: 'done', confirmedAt: ts });
              });
              showToast?.(
                t('journal:autoElapsed.confirmedAllToast', {
                  count: autoConfirmableItems.length,
                  defaultValue: `Đã xác nhận ${autoConfirmableItems.length} việc đã xong`,
                }),
                () => {
                  snapshot.forEach(s => {
                    updateDailyCardItem(s.id, { status: s.status, confirmedAt: s.confirmedAt });
                  });
                },
                'confirmation',
                t('common.undo', 'Hoàn tác')
              );
            }}
            className="font-semibold underline underline-offset-2 text-slate-900 hover:opacity-80 cursor-pointer shrink-0"
          >
            {t('journal:autoElapsed.confirmAllDay', 'Xác nhận tất cả của ngày này')}
          </button>
        </div>
      )}

      {/* PRD v0.3.61 Part H3: Inline prompt when added timed task started before now and hasn't ended yet */}
      {ongoingPastPrompt && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border border-blue-200 bg-blue-50/80 text-xs text-blue-900">
          <span className="font-medium truncate">
            {t('journal:autoElapsed.ongoingQuestion', {
              start: ongoingPastPrompt.start,
              defaultValue: `Bạn đang làm việc này từ ${ongoingPastPrompt.start}?`,
            })}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const dur = Math.max(5, (toMins(ongoingPastPrompt.end) - toMins(ongoingPastPrompt.start) + 1440) % 1440 || defaultTaskDurationMins || 30);
                updateDailyCardItem(ongoingPastPrompt.itemId, {
                  status: 'in_progress',
                  extra: { startedAt: Date.now(), estimateMins: dur },
                });
                setFocusTaskId(ongoingPastPrompt.itemId);
                setOngoingPastPrompt(null);
              }}
              className="px-2 py-0.5 rounded-lg bg-[var(--taio-brand)] text-[var(--taio-on-brand)] font-semibold cursor-pointer"
            >
              {t('journal:autoElapsed.yesRunning', 'Đúng, đang làm')}
            </button>
            <button
              type="button"
              onClick={() => setOngoingPastPrompt(null)}
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              {t('journal:autoElapsed.justNote', 'Chỉ ghi giờ')}
            </button>
          </div>
        </div>
      )}

      {/* Part A2 #4 & v0.3.58 Part C3-C4: Leftover tasks banner with expandable list */}
      {leftover.length > 0 && (() => {
        const yesterday = getPreviousDay(day);
        const onlyYesterday = leftover.every(i => i.date === yesterday);
        const label = onlyYesterday
          ? t('journal:dateChange.leftoverYesterday', { count: leftover.length, defaultValue: `Còn ${leftover.length} việc từ hôm qua đang chờ bạn` })
          : t('journal:dateChange.leftoverPrevious', { count: leftover.length, defaultValue: `Còn ${leftover.length} việc từ những ngày trước đang chờ bạn` });
        const fmtShort = (d: string) => {
          const parts = d.split('-');
          return parts.length === 3 ? `${parts[2]}/${parts[1]}` : d;
        };
        return (
          <div className="py-1 space-y-1.5">
            <div className="flex items-center gap-2 text-xs" style={{ color: c.muted }}>
              <button
                type="button"
                onClick={() => setLeftoverExpanded(v => !v)}
                className="flex-1 flex items-center gap-1 text-left font-medium hover:underline cursor-pointer"
                style={{ color: c.muted }}
              >
                {leftoverExpanded ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                <span>{label}</span>
              </button>
              <button
                type="button"
                className="underline underline-offset-2 font-semibold cursor-pointer shrink-0"
                style={{ color: c.ink }}
                onClick={() => handleChangeDateForIds(leftover.map(i => i.id), day)}
              >
                {t('journal:dateChange.moveToToday', 'Làm tiếp hôm nay')}
              </button>
              <span>·</span>
              <button
                type="button"
                className="underline underline-offset-2 font-semibold cursor-pointer shrink-0"
                style={{ color: c.ink }}
                onClick={() => setCloseDayModalOpen(true)}
              >
                {t('journal:dateChange.review', 'Xem lại')}
              </button>
            </div>
            {leftoverExpanded && (
              <div className="rounded-xl border border-black/10 bg-white/60 p-2 space-y-1 text-xs max-h-44 overflow-y-auto">
                {leftover.map(item => (
                  <div key={item.id} className="flex items-center justify-between gap-2 py-0.5 px-1 rounded hover:bg-black/5">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span className="truncate font-medium" style={{ color: c.ink }}>{item.text}</span>
                      {item.status === 'left' && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 shrink-0">
                          {t('journal:dateChange.statusLeft', 'Để lại')}
                        </span>
                      )}
                      {item.status === 'in_progress' && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 shrink-0">
                          {t('journal:dateChange.statusInProgress', 'Đang làm')}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10.5px]" style={{ color: c.muted }}>
                        {fmtShort(item.originalDate || item.date)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          ensureDayStickiesForDates([item.date]);
                          openStickyBoard(item.date, `day-${item.date}`);
                        }}
                        className="text-[10.5px] font-semibold underline underline-offset-2 cursor-pointer"
                        style={{ color: c.ink }}
                      >
                        {t('journal:dateChange.openSheet', 'Mở phiếu')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* PRD v0.3.45 Part B2: All-day events horizontal banner cards */}
      {allDayOccurrences.length > 0 && (
        <div className="space-y-1.5 pb-2 mb-2 border-b border-dashed border-slate-300/60">
          {allDayOccurrences.map(ev => {
            const isExt = ev.source?.startsWith('external');
            return (
              <div
                key={ev.eventId}
                onClick={() => setSelectedEventOccurrence(ev)}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-orange-50/90 hover:bg-orange-100/80 border border-orange-200 text-xs text-orange-950 font-medium cursor-pointer transition-all shadow-2xs group"
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="p-1 rounded-lg bg-white/90 text-[var(--taio-brand)] shrink-0 shadow-2xs">
                    <Calendar className="w-3.5 h-3.5" />
                  </span>
                  <span className="font-bold truncate text-slate-900">{ev.title}</span>
                  {isExt && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white text-slate-600 border border-slate-200 shrink-0 flex items-center gap-1 font-semibold">
                      <span>📱</span>
                      <span>Lịch iPhone</span>
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-bold text-orange-800 bg-orange-100 px-2 py-0.5 rounded-full shrink-0 border border-orange-200">
                  Cả ngày
                </span>
              </div>
            );
          })}
        </div>
      )}

      {timelineEntries.map(entry => {
        if (entry.kind === 'gap') {
          const gap = entry.gap;
          const sug = !gap.isStandaloneSlot ? suggestForGap(flex, taken, gap.mins, dailyCardItems) : undefined;
          if (sug) taken.add(sug.id);
          const isExpanded = Boolean(expandedSuggestionGaps[entry.key]);
          const visibleTplSuggestions = isExpanded ? gap.suggestions : gap.suggestions.slice(0, 2);
          const hiddenCount = Math.max(0, gap.suggestions.length - visibleTplSuggestions.length);

          return (
            <div key={entry.key} className="space-y-1">
              {activeGapInput?.start === gap.start ? (
                <div className="flex items-center gap-2 py-1 px-2 my-0.5 rounded-lg bg-amber-50/90 border border-amber-300 shadow-2xs">
                  <span className="font-semibold text-xs font-mono text-amber-900 shrink-0">{gap.start}</span>
                  <input
                    type="text"
                    autoFocus
                    enterKeyHint="done"
                    value={activeGapInput.text}
                    onChange={(e) => setActiveGapInput({ ...activeGapInput, text: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCommitGapInput(gap);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setActiveGapInput(null);
                      }
                    }}
                    onBlur={() => {
                      if (activeGapInput?.text.trim()) {
                        handleCommitGapInput(gap);
                      } else {
                        setActiveGapInput(null);
                      }
                    }}
                    placeholder={t('journal:gap.inputPlaceholder', 'Làm gì trong lúc này?')}
                    className="flex-1 bg-transparent border-none outline-none text-sm text-slate-800 placeholder-amber-700/50"
                  />
                  <span className="text-[11px] text-amber-700/70 font-mono shrink-0">
                    {t('journal:gap.maxMins', { mins: gap.mins, defaultValue: `tối đa ${gap.mins}p` })}
                  </span>
                </div>
              ) : (
                <div
                  onClick={() => setActiveGapInput({ start: gap.start, text: '' })}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverTarget?.time !== gap.start) {
                      setDragOverTarget({ type: 'gap', time: gap.start });
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverTarget?.time === gap.start) setDragOverTarget(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handlePerformDrop(gap.start, { fitGap: true });
                  }}
                  className={`group flex items-center gap-2 text-sm py-1 px-1.5 rounded-lg transition-all cursor-pointer hover:bg-amber-50/60 ${
                    dragOverTarget?.type === 'gap' && dragOverTarget.time === gap.start
                      ? 'bg-amber-100/70 border-2 border-dashed border-[var(--taio-brand)]'
                      : ''
                  }`}
                  style={{ color: c.muted }}
                  title={t('journal:gap.clickToAddTitle', 'Bấm để gõ nhanh việc vào khung giờ này')}
                >
                  {dragOverTarget?.type === 'gap' && dragOverTarget.time === gap.start ? (
                    <div className="flex items-center gap-2 w-full text-[var(--taio-brand)] font-semibold text-xs">
                      <div className="h-0.5 flex-1 bg-[var(--taio-brand)] rounded-full" />
                      <span className="px-2 py-0.5 bg-[var(--taio-brand)] text-[var(--taio-on-brand)] font-mono rounded font-bold shadow-2xs">
                        {gap.start}
                      </span>
                      <span className="text-[11px]">{t('journal:gap.dropHere', 'Thả vào khoảng trống')}</span>
                      <div className="h-0.5 flex-1 bg-[var(--taio-brand)] rounded-full" />
                    </div>
                  ) : (
                    <>
                      <span className="font-semibold tabular-nums">{gap.start}</span>
                      <IconHourglass color={c.muted} />
                      <span className="group-hover:text-amber-800 transition-colors text-[13px]">
                        {gap.isStandaloneSlot
                          ? t('journal:gap.standaloneFree', {
                              start: gap.start,
                              end: gap.end,
                              defaultValue: `Trống ${gap.start}–${gap.end}`,
                            })
                          : t('journal:gap.freeRange', {
                              duration: fmtDuration(gap.mins),
                              end: gap.end,
                              defaultValue: `Bạn có ${fmtDuration(gap.mins)} trống đến ${gap.end}`,
                            })}
                      </span>
                    </>
                  )}
                </div>
              )}

              {/* Flex task suggestion inside inter-task gap */}
              {sug && (() => {
                const dur = durationForPlacement(sug, dailyCardItems);
                const fits = dur <= gap.mins;
                return (
                  <div className="flex items-center gap-2 text-[13px] pl-10" style={{ color: c.ink }}>
                    <IconSpark color={c.muted} />
                    <span className="flex-1 min-w-0 truncate">
                      {t('journal:gap.suggestPrefix', 'Gợi ý:')} {sug.text.replace(/#\d\b/, '').trim()} · {fits ? fmtDuration(dur) : `${fmtDuration(dur)} / ${fmtDuration(gap.mins)}`}
                    </span>
                    {fits ? (
                      <button
                        type="button"
                        className="underline underline-offset-2 font-semibold text-[12px] cursor-pointer"
                        onClick={() => moveItemToTime(sug.id, gap.start, { fitGap: true })}
                      >
                        {t('journal:gap.placeBtn', 'Xếp vào')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="underline underline-offset-2 font-semibold text-[12px] cursor-pointer"
                        onClick={() => moveItemToTime(sug.id, gap.start, { fitGap: true, customDuration: gap.mins })}
                      >
                        {t('journal:gap.placeFitBtn', { mins: gap.mins, defaultValue: `Xếp ${gap.mins}p` })}
                      </button>
                    )}
                    <button type="button" className="text-[12px] cursor-pointer" style={{ color: c.muted }} onClick={() => setSkipped(new Set([...skipped, sug.id]))}>
                      {t('journal:gap.otherBtn', 'Khác')}
                    </button>
                  </div>
                );
              })()}

              {/* PRD v0.3.62 Part A2, A4, A5, A6: Template & Day-Close suggestions ONLY inside free gaps */}
              {visibleTplSuggestions.map(tplSug => {
                const isDayCloseSug = tplSug.kind === 'dayclose';
                const hasCustomDayCloseTime = Boolean(dayCloseOverrides?.[day]?.time);
                const sugKey = `${entry.key}-${tplSug.id}-${tplSug.freeStart}`;
                return (
                  <div
                    key={sugKey}
                    className="flex flex-wrap items-center gap-2 text-[12.5px] pl-10 py-0.5 opacity-80"
                    style={{ color: c.muted }}
                  >
                    <Repeat className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="tabular-nums text-[11.5px] font-medium shrink-0">
                      {tplSug.freeStart}–{tplSug.freeEnd}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (isDayCloseSug) {
                          openCloseDayModalForDate(day);
                        } else {
                          handleAcceptTemplateSuggestion(tplSug);
                        }
                      }}
                      className="text-left hover:underline truncate max-w-[220px] cursor-pointer font-normal"
                      style={{ color: c.ink }}
                    >
                      {t('journal:gap.suggestPrefix', 'Gợi ý:')} {tplSug.title}
                    </button>

                    {isDayCloseSug ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openCloseDayModalForDate(day)}
                          className="underline underline-offset-2 font-semibold text-[12px] cursor-pointer shrink-0"
                          style={{ color: c.ink }}
                        >
                          {t('journal:dayClose.closeNowLink', 'Khép ngày')}
                        </button>
                        {editingDayCloseTimeGapKey === sugKey ? (
                          <span className="inline-flex items-center gap-1.5">
                            <input
                              type="time"
                              defaultValue={dayCloseOverrides?.[day]?.time || dayCloseConfig.time || '21:30'}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (!val) return;
                                const dur = dayCloseOverrides?.[day]?.durationMins || dayCloseConfig.durationMins || 30;
                                setDayCloseOverrides(prev => ({
                                  ...prev,
                                  [day]: {
                                    ...(prev[day] || {}),
                                    time: val,
                                    endTime: toTime((toMins(val) + dur) % 1440),
                                    durationMins: dur,
                                  },
                                }));
                              }}
                              onBlur={() => setEditingDayCloseTimeGapKey(null)}
                              autoFocus
                              className="px-1.5 py-0.5 rounded border border-slate-300 bg-white text-[11px] font-mono text-slate-800"
                            />
                            {hasCustomDayCloseTime && (
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setDayCloseOverrides(prev => {
                                    const next = { ...prev };
                                    delete next[day];
                                    return next;
                                  });
                                  setEditingDayCloseTimeGapKey(null);
                                }}
                                className="text-[11px] underline text-amber-700 cursor-pointer"
                              >
                                {t('journal:dayClose.resetDefaultTime', 'Về mặc định')}
                              </button>
                            )}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditingDayCloseTimeGapKey(sugKey)}
                            className="text-[11.5px] hover:underline cursor-pointer shrink-0"
                            style={{ color: c.muted }}
                          >
                            {t('journal:dayClose.changeTodayTime', 'Đổi giờ hôm nay')}
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAcceptTemplateSuggestion(tplSug)}
                        className="underline underline-offset-2 font-semibold text-[12px] cursor-pointer shrink-0"
                        style={{ color: c.ink }}
                      >
                        {t('journal:template.addSuggestionBtn', 'Thêm')}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => dismissSuggestionForDay(tplSug.id)}
                      className="text-[11px] hover:underline cursor-pointer shrink-0"
                      style={{ color: c.muted }}
                      title={t('journal:template.hideSuggestionToday', 'Ẩn gợi ý này hôm nay')}
                    >
                      {t('journal:template.hideSuggestionTodayShort', 'Ẩn hôm nay')}
                    </button>
                  </div>
                );
              })}

              {hiddenCount > 0 && (
                <div className="pl-10">
                  <button
                    type="button"
                    onClick={() => setExpandedSuggestionGaps(prev => ({ ...prev, [entry.key]: true }))}
                    className="text-[11px] hover:underline cursor-pointer"
                    style={{ color: c.muted }}
                  >
                    {t('journal:template.moreSuggestionsCount', {
                      count: hiddenCount,
                      defaultValue: `+${hiddenCount} gợi ý khác`,
                    })}
                  </button>
                </div>
              )}
            </div>
          );
        }

        const it = entry.item;
        // PRD v0.3.45 Part B2: Timed Scheduled Event row (No Play/Dừng button)
        if ((it as any).isScheduledEvent) {
          const occ = (it as any).occurrence as EventOccurrence;
          const isExt = occ?.source?.startsWith('external');
          return (
            <React.Fragment key={it.id}>
              <div
                onClick={() => setSelectedEventOccurrence(occ)}
                className="group/row flex items-center justify-between gap-2 px-2.5 py-1.5 -mx-1 rounded-xl bg-orange-50/70 hover:bg-orange-100/60 border border-orange-200/70 text-xs transition-all cursor-pointer shadow-2xs"
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="font-bold font-mono text-orange-950 shrink-0">{it.start}</span>
                  <span className="p-0.5 rounded text-[var(--taio-brand)] shrink-0">
                    <Calendar className="w-3.5 h-3.5" />
                  </span>
                  <span className="font-semibold text-slate-900 truncate">{it.text}</span>
                  {isExt ? (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white text-slate-600 border border-slate-200 shrink-0 flex items-center gap-1">
                      <span>📱</span>
                      <span>Lịch iPhone</span>
                    </span>
                  ) : (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-200 shrink-0 font-medium">
                      Sự kiện
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0 text-slate-400 group-hover/row:text-slate-600">
                  <span className="text-[11px] font-mono">{it.start} – {it.end}</span>
                </div>
              </div>
            </React.Fragment>
          );
        }

        const gap = gapAfter.get(it.id);
        const isNowRunning = it.start && it.end && toMins(it.start) <= nowMins && nowMins < toMins(it.end) && it.status !== 'done' && it.status !== 'left' && it.status !== 'dropped';
        const isParallel = Boolean(it.parallelOf || (it.extra as Record<string, unknown> | undefined)?.parallelOf);
        const isBeingDragged = draggedItemId === it.id;
        const isDragTarget = dragOverTarget?.type === 'task' && dragOverTarget.targetId === it.id;

        return (
          <React.Fragment key={it.id}>
            <div
              onMouseEnter={() => handleRowMouseEnter(it.id)}
              onMouseLeave={() => handleRowMouseLeave(it.id)}
              onDragOver={(e) => {
                if (draggedItemId && draggedItemId !== it.id) {
                  e.preventDefault();
                  if (dragOverTarget?.targetId !== it.id) {
                    setDragOverTarget({ type: 'task', targetId: it.id, time: it.start });
                  }
                }
              }}
              onDragLeave={() => {
                if (dragOverTarget?.targetId === it.id) setDragOverTarget(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                handlePerformDrop(it.start, { targetBlockId: it.id });
              }}
              onPointerDown={e => handleRowPointerDown(it.id, e)}
              onPointerEnter={() => handleRowPointerEnter(it.id)}
              onTouchStart={() => handleTouchStart(it.id)}
              onTouchEnd={handleTouchEnd}
              className={`group/row flex items-center gap-2 px-1.5 py-0.5 -mx-1 rounded-lg transition-all relative ${
                isParallel ? 'ml-5 pl-2.5 border-l-2 border-slate-300' : ''
              } ${
                isBeingDragged ? 'opacity-40' : ''
              } ${
                isDragTarget ? 'ring-2 ring-indigo-400 bg-indigo-50/50' : ''
              } ${
                selectedIds.has(it.id) ? 'bg-black/10 ring-1 ring-black/15' : 'hover:bg-black/[0.03]'
              }`}
            >
              {isParallel && (
                <span className="shrink-0 text-xs font-mono font-bold text-slate-500" title="Việc làm song song (Làm kèm)">
                  ∥
                </span>
              )}
              {/* PRD v0.3.37 Part D: 6-dot Drag Handle (2x3) */}
              <div
                draggable={true}
                onDragStart={(e) => handleDragStart(it.id, e)}
                onDragEnd={handleDragEnd}
                title={language === 'vi' ? 'Nắm kéo để dời giờ' : 'Drag to reschedule'}
                className={`w-3.5 h-4 flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing transition-opacity ${
                  hoveredHandleItemId === it.id || (isDragging && draggedItemId === it.id)
                    ? 'opacity-80 hover:opacity-100'
                    : 'opacity-0 pointer-events-none'
                }`}
              >
                <GripVertical className="w-3.5 h-3.5 text-slate-400 hover:text-slate-700" />
              </div>
              {/* PRD v0.3.35 D3: Expand/collapse arrow for subtasks */}
              {Boolean(it.children?.length || editing === it.id) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedSubTaskIds(prev => {
                      const next = new Set(prev);
                      if (next.has(it.id)) next.delete(it.id);
                      else next.add(it.id);
                      return next;
                    });
                  }}
                  className="p-0.5 -mr-1 rounded hover:bg-black/10 text-slate-400 hover:text-slate-700 transition-colors shrink-0 cursor-pointer"
                  title={expandedSubTaskIds.has(it.id) ? (language === 'vi' ? 'Thu gọn việc con' : 'Collapse subtasks') : (language === 'vi' ? 'Mở việc con' : 'Expand subtasks')}
                >
                  <ChevronRight className={`w-3 h-3 transition-transform duration-200 ${expandedSubTaskIds.has(it.id) ? 'rotate-90' : ''}`} />
                </button>
              )}
              {/* PRD v0.3.37 Part B: Check and Delete buttons at line start */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title={it.status === 'done' ? (language === 'vi' ? 'Đánh dấu chưa xong' : 'Mark undone') : (language === 'vi' ? 'Đánh dấu xong' : 'Mark done')}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleItem(it);
                  }}
                  className={`w-4 h-4 rounded flex items-center justify-center transition-colors cursor-pointer ${
                    it.status === 'done'
                      ? 'text-emerald-600 hover:text-emerald-700 font-bold'
                      : 'text-slate-400 hover:text-slate-700'
                  }`}
                >
                  <Check className={`w-3.5 h-3.5 ${it.status === 'done' ? 'stroke-[2.5]' : 'stroke-[1.5]'}`} />
                </button>
                <button
                  type="button"
                  title={language === 'vi' ? 'Xóa việc' : 'Delete task'}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteItemWithUndo(it);
                  }}
                  className={`w-4 h-4 rounded flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-black/5 transition-all cursor-pointer ${
                    selectedIds.has(it.id)
                      ? 'opacity-100'
                      : 'opacity-0 group-hover/row:opacity-100'
                  }`}
                >
                  <X className="w-3 h-3 stroke-[1.5]" />
                </button>
              </div>

              {renderGroupDot(it)}
              <button title="Chạm để đánh dấu xong" onClick={() => handleToggleItem(it)}
                className="font-semibold tabular-nums shrink-0 cursor-pointer" style={{ color: c.ink }}>{it.start}</button>
              {renderText(it)}
              {isNowRunning ? (
                <>
                  <span className="shrink-0 text-[10.5px] px-1.5 py-0.5 rounded bg-black/5 text-slate-500 font-normal select-none">
                    {t('journal:runningTag', 'đang làm')}
                  </span>
                  <button
                    type="button"
                    title={t('journal:stopTaskTitle', 'Dừng / Kết thúc việc này')}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleStopRunningItem(it);
                    }}
                    className="p-1 rounded-md bg-rose-100 hover:bg-rose-200 text-rose-700 transition-all shrink-0 cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-rose-700 stroke-none" />
                  </button>
                </>
              ) : (it.status !== 'done' && it.status !== 'dropped' && it.status !== 'auto_done' && it.status !== 'awaiting_confirm') ? (
                <button
                  type="button"
                  title={t('journal:startTaskTitle', 'Bắt đầu việc này ngay')}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleStartItemNow(it);
                  }}
                  className="p-1 rounded-md hover:bg-black/10 text-slate-700 transition-all shrink-0 cursor-pointer opacity-70 hover:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <Play className="w-3.5 h-3.5 fill-slate-700 stroke-none" />
                </button>
              ) : null}
              {durationOf(it) && (
                <span
                  className="shrink-0 h-5 px-2 rounded-full text-[11.5px] font-medium flex items-center cursor-pointer transition-transform hover:scale-105"
                  style={pillStyle}
                  title={formatExtensionHistory(it.extensions, language) || undefined}
                  onClick={(e) => {
                    const hist = formatExtensionHistory(it.extensions, language);
                    if (hist) {
                      e.stopPropagation();
                      showToast?.(hist);
                    }
                  }}
                >
                  {fmtDuration(durationOf(it)!, language as 'vi' | 'en')}
                  {it.extensions && it.extensions.length > 0 && (
                    <span className="ml-1 text-[10px] font-bold text-amber-600">
                      +{it.extensions.reduce((sum, ext) => sum + ext.mins, 0)}p
                    </span>
                  )}
                </span>
              )}
              {boundIds.has(it.id) && <span className="shrink-0" title="Đã lên lịch trước"><IconLock color={c.muted} /></span>}
              {overlapIds.has(it.id) && (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOverlapTargetId(overlapTargetId === it.id ? null : it.id);
                    }}
                    className="cursor-pointer p-0.5 hover:bg-amber-100 rounded transition-colors"
                    title="Chồng giờ với việc trước — Bấm để: Làm song song hoặc Dời việc sau"
                  >
                    <IconOverlap color={c.muted} />
                  </button>
                  {overlapTargetId === it.id && (
                    <div className="absolute z-30 left-0 top-6 bg-white border border-slate-200 shadow-xl rounded-xl p-1.5 min-w-[140px] text-xs space-y-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMakeParallel(it);
                          setOverlapTargetId(null);
                        }}
                        className="w-full text-left px-2 py-1.5 hover:bg-slate-100 rounded-lg font-semibold text-slate-800 flex items-center gap-1.5"
                      >
                        <span className="font-mono font-bold text-slate-500">∥</span>
                        <span>{language === 'vi' ? 'Làm song song' : 'Run in parallel'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleShiftAfter(it);
                          setOverlapTargetId(null);
                        }}
                        className="w-full text-left px-2 py-1.5 hover:bg-slate-100 rounded-lg font-semibold text-slate-800 flex items-center gap-1.5"
                      >
                        <Clock className="w-3.5 h-3.5 text-slate-500" />
                        <span>{language === 'vi' ? 'Dời việc sau' : 'Postpone start'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
              {renderRowActionsMenu(it, 'group-hover/row')}
            </div>

            {/* PRD v0.3.61 Part H5: Inline 4-option confirm/review panel for auto_done & awaiting_confirm items */}
            {(reviewAutoItemId === it.id && (it.status === 'auto_done' || it.status === 'awaiting_confirm')) && (
              <div className="ml-6 my-1 px-2.5 py-2 rounded-xl border border-dashed border-slate-300 bg-white/90 text-xs flex flex-wrap items-center gap-1.5 shadow-xs">
                <button
                  type="button"
                  onClick={() => {
                    updateDailyCardItem(it.id, { status: 'done', confirmedAt: Date.now() });
                    setReviewAutoItemId(null);
                  }}
                  className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold cursor-pointer"
                >
                  {t('journal:autoElapsed.optConfirmed', 'Đúng, đã xong')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const prevSnapshot = { status: it.status, start: it.start, end: it.end, recordSource: it.recordSource, extra: it.extra };
                    const cleanExtra = { ...((it.extra as Record<string, unknown> | undefined) || {}) };
                    delete cleanExtra.actualMinutes;
                    delete cleanExtra.recordSource;
                    updateDailyCardItem(it.id, {
                      status: 'open',
                      start: undefined,
                      end: undefined,
                      recordSource: 'user',
                      confirmedAt: undefined,
                      extra: cleanExtra,
                    });
                    setReviewAutoItemId(null);
                    showToast?.(
                      t('journal:autoElapsed.clearedTimeToast', 'Đã bỏ giờ tự ghi và chuyển việc về Mở'),
                      () => updateDailyCardItem(it.id, prevSnapshot),
                      'confirmation',
                      t('common.undo', 'Hoàn tác')
                    );
                  }}
                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
                >
                  {t('journal:autoElapsed.optNotDone', 'Chưa làm')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReviewAutoItemId(null);
                    setEditing(it.id);
                    setEditText(lineText(it));
                  }}
                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
                >
                  {t('journal:autoElapsed.optEditDuration', 'Sửa thời lượng')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateDailyCardItem(it.id, { status: 'left', confirmedAt: Date.now() });
                    setReviewAutoItemId(null);
                  }}
                  className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-medium cursor-pointer"
                >
                  {t('journal:autoElapsed.optContinueLater', 'Cần làm tiếp')}
                </button>
              </div>
            )}

            {/* PRD v0.3.35 Part D & v0.3.37 Part F: SubTask list for timed item */}
            {(expandedSubTaskIds.has(it.id) || autoFocusSubTaskId === it.id || subTaskInputOpenId === it.id) && (
              <SubTaskList
                parentId={it.id}
                childrenItems={it.children}
                onUpdateChildren={(newChildren) => {
                  setExpandedSubTaskIds(prev => new Set(prev).add(it.id));
                  updateDailyCardItem(it.id, { children: newChildren });
                  updateScheduleEntry(it.id, { children: newChildren }, { updateDailyCardItem, setBlocks, dailyCardItems });

                  // Auto-extend parent task if subtasks total duration exceeds current duration and gap exists
                  const totalSubMins = newChildren.reduce((s, c) => s + (c.estimatedMinutes || 0), 0);
                  const curDur = durationOf(it) || 30;
                  if (totalSubMins > curDur && gap && gap.start && gap.end && it.start) {
                    const availableGapMins = (toMins(gap.end) - toMins(gap.start) + 1440) % 1440;
                    if (availableGapMins > 0) {
                      const addMins = Math.min(totalSubMins - curDur, availableGapMins);
                      const newEndMins = (toMins(it.end || toTime(toMins(it.start) + curDur)) + addMins) % 1440;
                      const newEndTime = toTime(newEndMins);
                      updateScheduleEntry(it.id, { endTime: newEndTime }, { updateDailyCardItem, setBlocks, dailyCardItems });
                    }
                  }
                }}
                isInputOpen={subTaskInputOpenId === it.id}
                onCloseInput={() => setSubTaskInputOpenId(null)}
                onFocusParent={() => {
                  setEditing(it.id);
                  setEditText(lineText(it));
                }}
                autoFocusNew={autoFocusSubTaskId === it.id}
                onDoneAutoFocus={() => setAutoFocusSubTaskId(null)}
                parentDurationMins={durationOf(it) || 30}
                gapToNextMins={gap ? (toMins(gap.end) - toMins(gap.start) + 1440) % 1440 : undefined}
                className="mb-1"
              />
            )}
          </React.Fragment>
        );
      })}

      {/* composer */}
      <div className="flex items-center gap-2 flex-wrap">
        <input
          ref={inputRef} value={draft} placeholder="Hôm nay bạn muốn làm xong điều gì?"
          enterKeyHint="done"
          onChange={e => { setDraft(e.target.value); setPill(null); }}
          onPaste={e => handlePasteMultiLine(e, false)}
          onBlur={() => {
            if (draft.trim()) commitDraft(false);
          }}
          onKeyDown={e => {
            if (e.key === 'Tab' && suggested && pill === null) { e.preventDefault(); setPill(suggested); }
            if (e.key === 'Enter') commitDraft(true);
          }}
          className="flex-1 min-w-[160px] bg-transparent outline-none placeholder:opacity-60" style={{ color: c.ink }}
        />
        {suggested && (
          <button onClick={() => setPill(pill ? null : suggested)}
            className="h-6 px-2.5 rounded-full text-xs font-medium flex items-center"
            style={pill ? { border: `1px solid ${c.muted}`, color: c.ink } : { border: `1.5px dashed ${c.line}`, color: c.muted }}>
            {fmtDuration(suggested)}{pill ? '' : ' · Tab'}
          </button>
        )}
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (dragOverTarget?.type !== 'flex') {
            setDragOverTarget({ type: 'flex' });
          }
        }}
        onDragLeave={() => {
          if (dragOverTarget?.type === 'flex') setDragOverTarget(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          handlePerformDrop(undefined);
        }}
        className={`mt-2 flex items-center gap-2 p-1 rounded-lg transition-colors ${
          dragOverTarget?.type === 'flex' ? 'bg-amber-100/70 ring-2 ring-dashed ring-amber-400' : ''
        }`}
      >
        <span className="text-[11.5px] font-semibold tracking-wide" style={{ color: c.muted }}>
          {dragOverTarget?.type === 'flex'
            ? (language === 'vi' ? 'THẢ VÀO ĐÂY ĐỂ BỎ GIỜ (CHUYỂN VỀ LINH ĐỘNG)' : 'DROP HERE TO REMOVE TIME (CONVERT TO FLEXIBLE)')
            : (language === 'vi' ? 'CHƯA XẾP GIỜ · LÀM KHI CÓ HỨNG' : 'UNSCHEDULED · DO WHEN INSPIRED')}
        </span>
        <span className="flex-1 h-px" style={{ background: c.line }} />
        {/* PRD v0.3.38 Part A2: Nút Quẹt thẻ ngay khi mục có từ 3 việc trở lên */}
        <SwipeEntryCard variant="button" customCount={flex.length} minThreshold={3} />
      </div>
      {flex.map(it => {
        const est = (it.extra as Record<string, unknown> | undefined)?.estimateMins as number | undefined;
        const isBeingDragged = draggedItemId === it.id;

        return (
          <React.Fragment key={it.id}>
            <div
              onMouseEnter={() => handleRowMouseEnter(it.id)}
              onMouseLeave={() => handleRowMouseLeave(it.id)}
              onPointerDown={e => handleRowPointerDown(it.id, e)}
              onPointerEnter={() => handleRowPointerEnter(it.id)}
              onTouchStart={() => handleTouchStart(it.id)}
              onTouchEnd={handleTouchEnd}
              className={`group/flex flex items-center gap-2 px-1.5 py-0.5 -mx-1 rounded-lg transition-all ${
                isBeingDragged ? 'opacity-40' : ''
              } ${
                selectedIds.has(it.id) ? 'bg-black/10 ring-1 ring-black/15' : 'hover:bg-black/[0.03]'
              }`}
            >
              {/* PRD v0.3.37 Part D: 6-dot Drag Handle (2x3) */}
              <div
                draggable={true}
                onDragStart={(e) => handleDragStart(it.id, e)}
                onDragEnd={handleDragEnd}
                title={language === 'vi' ? 'Nắm kéo để dời giờ' : 'Drag to reschedule'}
                className={`w-3.5 h-4 flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing transition-opacity ${
                  hoveredHandleItemId === it.id || (isDragging && draggedItemId === it.id)
                    ? 'opacity-80 hover:opacity-100'
                    : 'opacity-0 pointer-events-none'
                }`}
              >
                <GripVertical className="w-3.5 h-3.5 text-slate-400 hover:text-slate-700" />
              </div>
              {/* PRD v0.3.35 D3: Expand/collapse arrow for subtasks */}
              {Boolean(it.children?.length || editing === it.id) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedSubTaskIds(prev => {
                      const next = new Set(prev);
                      if (next.has(it.id)) next.delete(it.id);
                      else next.add(it.id);
                      return next;
                    });
                  }}
                  className="p-0.5 -mr-1 rounded hover:bg-black/10 text-slate-400 hover:text-slate-700 transition-colors shrink-0 cursor-pointer"
                  title={expandedSubTaskIds.has(it.id) ? (language === 'vi' ? 'Thu gọn việc con' : 'Collapse subtasks') : (language === 'vi' ? 'Mở việc con' : 'Expand subtasks')}
                >
                  <ChevronRight className={`w-3 h-3 transition-transform duration-200 ${expandedSubTaskIds.has(it.id) ? 'rotate-90' : ''}`} />
                </button>
              )}
              {/* PRD v0.3.37 Part B: Check and Delete buttons at line start */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title={it.status === 'done' ? (language === 'vi' ? 'Đánh dấu chưa xong' : 'Mark undone') : (language === 'vi' ? 'Đánh dấu xong' : 'Mark done')}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleDailyCardItem(it.id);
                  }}
                  className={`w-4 h-4 rounded flex items-center justify-center transition-colors cursor-pointer ${
                    it.status === 'done'
                      ? 'text-emerald-600 hover:text-emerald-700 font-bold'
                      : 'text-slate-400 hover:text-slate-700'
                  }`}
                >
                  <Check className={`w-3.5 h-3.5 ${it.status === 'done' ? 'stroke-[2.5]' : 'stroke-[1.5]'}`} />
                </button>
                <button
                  type="button"
                  title={language === 'vi' ? 'Xóa việc' : 'Delete task'}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteItemWithUndo(it);
                  }}
                  className={`w-4 h-4 rounded flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-black/5 transition-all cursor-pointer ${
                    selectedIds.has(it.id)
                      ? 'opacity-100'
                      : 'opacity-0 group-hover/flex:opacity-100'
                  }`}
                >
                  <X className="w-3 h-3 stroke-[1.5]" />
                </button>
              </div>
              {renderGroupDot(it)}
              {renderText(it)}
              {/* v0.3.34 Part B: Play button on selected row / hover */}
              <button
                type="button"
                title={language === 'vi' ? 'Bắt đầu việc này ngay' : 'Start this task now'}
                onClick={(e) => {
                  e.stopPropagation();
                  handleStartItemNow(it);
                }}
                className="opacity-0 group-hover/flex:opacity-100 hover:opacity-100 focus:opacity-100 p-1 rounded hover:bg-black/10 text-slate-700 transition-opacity shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-slate-700 stroke-none" />
              </button>
              {est && (
                <span className="shrink-0 h-5 px-2 rounded-full text-[11.5px] font-medium flex items-center" style={pillStyle}>
                  {fmtDuration(est)}
                </span>
              )}
              {renderRowActionsMenu(it, 'group-hover/flex')}
            </div>

            {/* PRD v0.3.35 Part D & v0.3.37 Part F: SubTask list for flex item */}
            {(expandedSubTaskIds.has(it.id) || autoFocusSubTaskId === it.id || subTaskInputOpenId === it.id) && (
              <SubTaskList
                parentId={it.id}
                childrenItems={it.children}
                onUpdateChildren={(newChildren) => {
                  setExpandedSubTaskIds(prev => new Set(prev).add(it.id));
                  updateDailyCardItem(it.id, { children: newChildren });
                }}
                parentDurationMins={durationOf(it) || 30}
                isInputOpen={subTaskInputOpenId === it.id}
                onCloseInput={() => setSubTaskInputOpenId(null)}
                onFocusParent={() => {
                  setEditing(it.id);
                  setEditText(lineText(it));
                }}
                autoFocusNew={autoFocusSubTaskId === it.id}
                onDoneAutoFocus={() => setAutoFocusSubTaskId(null)}
                className="mb-1"
              />
            )}
          </React.Fragment>
        );
      })}
      <input
        value={flexDraft} placeholder="thêm việc chưa xếp giờ…"
        enterKeyHint="done"
        onChange={e => setFlexDraft(e.target.value)}
        onPaste={e => handlePasteMultiLine(e, true)}
        onBlur={() => {
          if (flexDraft.trim()) {
            commitQuickLine(flexDraft, day, { addDailyCardItem, goals });
            setFlexDraft('');
          }
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && flexDraft.trim()) {
            commitQuickLine(flexDraft, day, { addDailyCardItem, goals });
            setFlexDraft('');
          }
        }}
        className="bg-transparent outline-none placeholder:opacity-60" style={{ color: c.ink }}
      />

      <div className="mt-2 pt-2 flex items-center justify-between text-[11.5px]" style={{ borderTop: `1px solid ${c.line}`, color: c.muted }}>
        <span>
          {isToday
            ? t('journal:dateChange.autoSavedToday', { count: items.length, defaultValue: `Tự lưu · ${items.length} việc hôm nay` })
            : t('journal:dateChange.autoSavedDate', { count: items.length, date: `${day.slice(8, 10)}/${day.slice(5, 7)}`, defaultValue: `Tự lưu · ${items.length} việc (${day.slice(8, 10)}/${day.slice(5, 7)})` })}
        </span>
        <span>{t('journal:dateChange.freeTime', 'Còn trống:')} {fmtDuration(freeTotal)}</span>
      </div>

      {/* 5-second Undo Toast (PRD FIX v0.3.32 C3 #3) */}
      {undoToast && (
        <div className="sticky bottom-1 left-0 right-0 mx-auto px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs shadow-lg flex items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-2 z-40">
          <span>Đã xóa {undoToast.count} dòng</span>
          <button
            type="button"
            onClick={handleUndo}
            className="font-bold underline underline-offset-2 text-amber-300 hover:text-amber-200"
          >
            Hoàn tác
          </button>
        </div>
      )}

      {/* iPhone Multi-row Selection Action Bar (PRD FIX v0.3.32 C4 #2) */}
      {selectedIds.size > 0 && (
        <div className="sticky bottom-1 left-0 right-0 mx-auto p-2 rounded-2xl bg-white border border-slate-300 shadow-xl flex items-center justify-between gap-2 z-40 animate-in fade-in slide-in-from-bottom-3 text-slate-800">
          <span className="text-xs font-semibold px-1 text-slate-600">
            {selectedIds.size} việc
          </span>
          <div className="flex items-center gap-1">
            {/* PRD v0.3.35 E3: "Lùi các việc sau" switch (default: true) */}
            <label className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer select-none hover:bg-slate-100 transition-colors">
              <input
                type="checkbox"
                checked={autoShiftAfter}
                onChange={(e) => {
                  setAutoShiftAfter(e.target.checked);
                  try {
                    sessionStorage.setItem('taio_auto_shift_after', String(e.target.checked));
                  } catch {}
                }}
                className="w-3.5 h-3.5 rounded text-orange-600 focus:ring-0 cursor-pointer"
              />
              <span className="hidden sm:inline">{language === 'vi' ? 'Lùi các việc sau' : 'Shift subsequent'}</span>
              <span className="sm:hidden">{language === 'vi' ? 'Lùi sau' : 'Shift'}</span>
            </label>

            {/* PRD v0.3.35 D2.2: "+ Việc con" button on single-row selection */}
            {selectedIds.size === 1 && (
              <button
                type="button"
                onClick={() => {
                  const singleId = Array.from(selectedIds)[0];
                  setExpandedSubTaskIds(prev => new Set(prev).add(singleId));
                  setAutoFocusSubTaskId(singleId);
                }}
                className="px-2.5 py-1 rounded-xl bg-orange-50 hover:bg-orange-100 text-[var(--taio-brand)] font-medium text-xs flex items-center gap-1 transition-colors"
                title={language === 'en' ? 'Add subtask' : 'Thêm việc con'}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{language === 'en' ? '+ Subtask' : '+ Việc con'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={deleteSelected}
              className="px-2.5 py-1 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 font-medium text-xs flex items-center gap-1 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Xóa</span>
            </button>
            <button
              type="button"
              onClick={copySelected}
              className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-xs flex items-center gap-1 transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Chép</span>
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setBatchDateChangeOpen(v => !v)}
                className="px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-medium text-xs flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>{t('journal:dateChange.changeDate', 'Đổi ngày')}</span>
              </button>
              {batchDateChangeOpen && (
                <DateChangePopover
                  currentDate={day}
                  language={language}
                  title={t('journal:dateChange.changeDateBatch', { count: selectedIds.size, defaultValue: `Đổi ngày ${selectedIds.size} việc` })}
                  onSelectDate={(targetDate) => {
                    handleChangeDateForIds(Array.from(selectedIds), targetDate);
                    clearSelection();
                    setBatchDateChangeOpen(false);
                  }}
                  onClose={() => setBatchDateChangeOpen(false)}
                  className="absolute right-0 bottom-full mb-2"
                />
              )}
            </div>
            <button
              type="button"
              onClick={clearSelection}
              className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 ml-1"
              title="Bỏ chọn"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* v0.3.34 Part B: Overrun Warning & Task Conflict Modal */}
      {startConflictModal && (
        <div 
          onClick={() => setStartConflictModal(null)}
          className="fixed app-overlay-safe z-[100] bg-black/40 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150 cursor-pointer"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-3xl w-full max-w-sm shadow-2xl p-5 text-slate-900 space-y-3.5 cursor-default"
          >
            {startConflictModal.type === 'already_running' ? (
              <>
                <div className="flex items-center gap-2 text-amber-700 font-bold text-xs uppercase tracking-wide">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>{language === 'vi' ? 'Đang có việc chạy' : 'Task in progress'}</span>
                </div>
                <div className="text-xs space-y-1 text-slate-700">
                  <p>
                    {language === 'vi' ? 'Việc đang làm:' : 'Currently running:'} <strong className="text-slate-900">"{startConflictModal.runningTask?.title}"</strong>
                  </p>
                  <p className="text-slate-500">
                    {language === 'vi' ? 'Bạn muốn chuyển đổi thế nào với' : 'How would you like to handle'} "{startConflictModal.item.text}"?
                  </p>
                </div>
                <div className="space-y-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => handleStartItemNow(startConflictModal.item, { ...startConflictModal.options, mode: 'replace', alreadyRunningConfirmed: true })}
                    className="w-full py-2.5 px-3 rounded-xl bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs taio-btn-primary"
                  >
                    <span>{t('now.replaceTask', 'Thay việc đang làm (Tạm dừng việc cũ)')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartItemNow(startConflictModal.item, { ...startConflictModal.options, mode: 'parallel', alreadyRunningConfirmed: true })}
                    className="w-full py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span className="font-mono font-bold text-slate-500">∥</span>
                    <span>{t('now.runParallel', 'Làm kèm (Hai việc cùng lúc)')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStartConflictModal(null);
                    }}
                    className="w-full py-1.5 text-center text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {t('now.cancel', 'Huỷ')}
                  </button>
                </div>
              </>
            ) : startConflictModal.type === 'past_time' ? (
              <>
                <div className="flex items-center gap-2 text-blue-700 font-bold text-xs uppercase tracking-wide">
                  <Clock className="w-4 h-4 text-blue-600" />
                  <span>{t('now.pastTimeTitle', 'Việc đã qua giờ đặt')}</span>
                </div>
                <div className="text-xs space-y-1 text-slate-700">
                  <p>
                    <strong className="text-slate-900">"{startConflictModal.item.text}"</strong>{' '}
                    {t('now.pastTimeBody', {
                      time: startConflictModal.item.start,
                      now: toTime(nowMins),
                      defaultValue: `được đặt lúc ${startConflictModal.item.start}. Bạn muốn dời giờ bắt đầu về bây giờ (${toTime(nowMins)}) hay giữ nguyên?`,
                    })}
                  </p>
                </div>
                <div className="space-y-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => handleStartItemNow(startConflictModal.item, { ...startConflictModal.options, keepOriginalTime: false, pastTimeConfirmed: true })}
                    className="w-full py-2.5 px-3 rounded-xl bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs taio-btn-primary"
                  >
                    <span>{t('now.moveToNow', { now: toTime(nowMins), defaultValue: `Dời về bây giờ (${toTime(nowMins)})` })}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartItemNow(startConflictModal.item, { ...startConflictModal.options, keepOriginalTime: true, pastTimeConfirmed: true })}
                    className="w-full py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>{t('now.keepOriginalTime', { time: startConflictModal.item.start, defaultValue: `Giữ nguyên giờ đặt (${startConflictModal.item.start})` })}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStartConflictModal(null);
                    }}
                    className="w-full py-1.5 text-center text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {t('now.cancel', 'Huỷ')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 text-amber-700 font-bold text-xs uppercase tracking-wide">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>{t('now.overtimeWarningTitle', 'Cảnh báo lấn giờ')}</span>
                </div>
                <div className="text-xs space-y-1 text-slate-700">
                  <p className="font-semibold text-slate-900">
                    {t('now.overrunBody', {
                      mins: startConflictModal.overrunMins,
                      nextTitle: startConflictModal.nextTask?.title,
                      defaultValue: `Sẽ lấn ${startConflictModal.overrunMins}p sang: "${startConflictModal.nextTask?.title}"`,
                    })}
                  </p>
                  <p className="text-slate-500 text-[11px]">
                    {t('now.overrunGapLeft', {
                      mins: startConflictModal.gapMins,
                      defaultValue: `Khoảng trống chỉ còn ${startConflictModal.gapMins} phút tới việc tiếp theo.`,
                    })}
                  </p>
                </div>
                <div className="space-y-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => handleStartItemNow(startConflictModal.item, { ...startConflictModal.options, fitGap: true, overrunConfirmed: true })}
                    className="w-full py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <span>{t('now.fitGapBtn', { mins: startConflictModal.gapMins, defaultValue: `Cắt cho vừa (${startConflictModal.gapMins}p)` })}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartItemNow(startConflictModal.item, { ...startConflictModal.options, fitGap: false, overrunConfirmed: true })}
                    className="w-full py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>{t('now.startAnywayBtn', 'Vẫn bắt đầu')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStartConflictModal(null);
                    }}
                    className="w-full py-1.5 text-center text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {t('now.cancel', 'Huỷ')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <TemplateScheduleModal
        isOpen={templateModalOpen}
        onClose={() => setTemplateModalOpen(false)}
      />

      {/* PRD v0.3.45 Part B: Event Detail Modal */}
      <EventDetailModal
        occurrence={selectedEventOccurrence}
        onClose={() => setSelectedEventOccurrence(null)}
      />
    </div>
  );
};
