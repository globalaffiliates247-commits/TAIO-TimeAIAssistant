'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '@/context/AppContext';
import { clockState } from '@/features/clock';
import { updateScheduleEntry, commitQuickLine, SubTaskList, getSubTaskProgress, extendTask, formatExtensionHistory } from '@/features/tasks';
import { NowClockRing } from './NowClockRing';
import { MotivationSticker } from '@/features/motivation';
import { quoteRegistry } from '@/features/motivation/model/quoteRegistry';
import { getDeviceCalendarDate, getDeviceTimeMinutes, timeToMinutes, minutesToTime, openClockWindowWithSync } from '@/core/clock';
import { fmtDuration } from '@/features/sticky/model/timeline';
import { formatDuration, formatDurationClock } from '@/i18n/format';
import { computeUnassignedTime } from './unassignedTime';
import { findHighConfidenceGoalSuggestion, getGoalTargetHours } from '@/features/goals';
import { useHighlight } from '@/features/prefs';
import { useT } from '@/i18n/useT';
import { 
  Pin, 
  ChevronRight, 
  MoreHorizontal, 
  Plus, 
  CheckCircle2, 
  Pause, 
  Play, 
  Target, 
  Clock, 
  Bookmark, 
  AlertTriangle,
  RotateCcw,
  Sparkles,
  X,
  Hourglass,
  Coffee,
  BarChart2,
  ArrowRight,
  AlertCircle,
  Layers,
  Pencil,
  ArrowLeftRight
} from 'lucide-react';
import type { TimeBlock, TaskEndType, DodItem, UserRole } from '@/types';

export interface NowCurrentCardProps {
  size?: 'card' | 'mini';
}

export const NowCurrentCard: React.FC<NowCurrentCardProps> = ({ size = 'card' }) => {
  const { 
    scheduleBlocks, 
    dayTemplate, 
    goals, 
    setGoals, 
    dailyCardItems, 
    addDailyCardItem,
    updateDailyCardItem, 
    toggleDailyCardItem,
    setBlocks,
    setCheckInBlock,
    setCheckInModalOpen,
    openFullCheckInForBlock,
    markTaskDone,
    overtimeBannerBlock,
    dismissOvertimeBanner,
    focusTaskId,
    setFocusTaskId,
    materializeTemplateBlock,
    defaultTaskDurationMins,
    activeReturnPoint,
    isOffPlan,
    toggleOffPlan,
    currentUserRole,
    setCurrentUserRole,
    palette,
    language,
    showToast,
    isNativePlatform,
    setCurrentTab,
    setTimeLedger,
    timeLedger
  } = useApp();

  const { t } = useT();
  const isCool = palette === 'cool' || palette === 'bright-blue' || palette === 'calm-blue';
  const { highlightStyle } = useHighlight();

  // 1-second live clock ticker for active countdown / countup (PRD v0.3.36 & v0.3.42)
  const [nowSec, setNowSec] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNowSec(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const now = new Date(nowSec);
  const todayStr = getDeviceCalendarDate(now);
  const nowMins = getDeviceTimeMinutes(now);
  const state = clockState(scheduleBlocks, dayTemplate, now, language as 'vi' | 'en', focusTaskId, dailyCardItems);

  // Active block
  const activeTask: TimeBlock | undefined = state.block;
  const isCountDown = state.isCountDown;

  // Pin state
  const [isPinned, setIsPinned] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('taio_lockscreen_clock_enabled');
      if (saved !== null) return saved === 'true';
    }
    return false;
  });

  // Unified popover state (PRD v0.3.61 Part B1: Only 1 popover open at a time)
  const [openPopover, setOpenPopover] = useState<'running' | 'switcher' | 'goal' | 'menu' | null>(null);
  // Task detail modal state
  const [detailOpen, setDetailOpen] = useState(false);
  // "Tôi đang làm việc khác" modal
  const [doingOtherOpen, setDoingOtherOpen] = useState(false);
  const [otherTaskInput, setOtherTaskInput] = useState('');

  // Paused state for count-up
  const [isPaused, setIsPaused] = useState(false);
  // v0.3.34 Part E1: Task return point editing
  const [isEditingReturnPoint, setIsEditingReturnPoint] = useState(false);
  const [returnPointDraft, setReturnPointDraft] = useState('');

  // v0.3.35 Part A2: Check if StartDayCard is displaying a quote on screen (if so, NowCard hides quote to avoid duplicate)
  const [hasMorningQuote, setHasMorningQuote] = useState(() => quoteRegistry.isSlotActive('start_day_card'));
  useEffect(() => {
    return quoteRegistry.subscribe(() => {
      setHasMorningQuote(quoteRegistry.isSlotActive('start_day_card'));
    });
  }, []);

  // PRD v0.3.35 Part D: Show/hide subtasks checklist in NowCurrentCard
  const [showSubTasks, setShowSubTasks] = useState(false);

  // PRD v0.3.57 Part E: Transition banner
  const [taskTransitionBanner, setTaskTransitionBanner] = useState<{ completed: string; continuing: string } | null>(null);
  const prevActiveTaskRef = useRef<{ id: string; title: string } | null>(null);

  // PRD v0.3.57 Part H2.5, H3, H4: Idle next-task suggestions & quick task inline edit
  const [dismissedNextSuggestions, setDismissedNextSuggestions] = useState(false);
  const [isEditingTaskTitle, setIsEditingTaskTitle] = useState(false);
  const [taskTitleDraft, setTaskTitleDraft] = useState('');

  const handleSwitchToDailyTask = (item: (typeof dailyCardItems)[number]) => {
    const startHM = minutesToTime(nowMins);
    const estDur = (item.extra as Record<string, unknown> | undefined)?.estimateMins as number | undefined
      || (item.start && item.end ? Math.max(15, (timeToMinutes(item.end) - timeToMinutes(item.start) + 1440) % 1440) : 30);
    const endHM = minutesToTime((nowMins + estDur) % 1440);

    if (activeTask && !activeTask.isTemplateBlock && activeTask.blockKind !== 'ritual' && activeTask.id !== item.id) {
      updateScheduleEntry(
        activeTask.id,
        {
          endTime: startHM,
          status: 'partly_done',
          returnPoint: activeTask.title,
          timeboxEndOutcome: 'continue_later',
          extra: { ...((activeTask.extra as Record<string, unknown>) || {}), startedAt: undefined },
        },
        { updateDailyCardItem, setBlocks, dailyCardItems }
      );
    }

    updateScheduleEntry(
      item.id,
      {
        startTime: startHM,
        endTime: endHM,
        status: 'in_progress',
        extra: { ...((item.extra as Record<string, unknown>) || {}), startedAt: Date.now(), estimateMins: estDur },
      },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );
    setFocusTaskId(item.id);
    setOpenPopover(null);
    showToast?.(t('now.startedTask', { title: item.text, defaultValue: `▶ Đang làm "${item.text}"` }));
  };

  const handleSaveTaskTitle = (newTitle: string) => {
    setIsEditingTaskTitle(false);
    const trimmed = newTitle.trim();
    if (!activeTask || !trimmed || trimmed === activeTask.title) return;
    updateScheduleEntry(
      activeTask.id,
      { title: trimmed },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );
    showToast?.(t('now.renamedTo', { title: trimmed, defaultValue: `Đã đổi tên thành "${trimmed}"` }));
  };

  useEffect(() => {
    if (prevActiveTaskRef.current && activeTask && prevActiveTaskRef.current.id !== activeTask.id) {
      const prevBlock = scheduleBlocks.find(b => b.id === prevActiveTaskRef.current?.id);
      if (prevBlock && prevBlock.status === 'done') {
        setTaskTransitionBanner({
          completed: prevActiveTaskRef.current.title,
          continuing: activeTask.title,
        });
        const timer = setTimeout(() => {
          setTaskTransitionBanner(null);
        }, 5000);
        return () => clearTimeout(timer);
      }
    }
    if (activeTask) {
      prevActiveTaskRef.current = { id: activeTask.id, title: activeTask.title };
    }
  }, [activeTask?.id, scheduleBlocks]);

  // v0.3.34 Part E4: Three view modes (remaining, elapsed, goal)
  const [viewMode, setViewMode] = useState<'remaining' | 'elapsed' | 'goal'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('taio_clock_three_view_mode');
      if (saved === 'remaining' || saved === 'elapsed' || saved === 'goal') return saved;
    }
    return 'remaining';
  });

  const handleSetViewMode = (mode: 'remaining' | 'elapsed' | 'goal') => {
    setViewMode(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('taio_clock_three_view_mode', mode);
    }
  };

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenPopover(null);
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === '1') handleSetViewMode('remaining');
      if (e.key === '2') handleSetViewMode('elapsed');
      if (e.key === '3') handleSetViewMode('goal');
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  // v0.3.34 Part E7: Unassigned gap declaration state
  const [unassignedInput, setUnassignedInput] = useState('');
  const [pendingStartChoice, setPendingStartChoice] = useState<{
    title: string;
    itemId?: string;
  } | null>(null);

  const togglePin = () => {
    const next = !isPinned;
    setIsPinned(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('taio_lockscreen_clock_enabled', String(next));
      if (next) {
        openClockWindowWithSync({
          taskId: state.block?.id || null,
          title: state.title,
          subtitle: state.subtitle,
          startedAt: state.startedAt,
          endsAt: state.endsAt,
          mode: state.mode,
          remaining: formatDurationClock(state.remainingSeconds),
          lang: language,
          isCountDown: state.isCountDown ?? true,
        });
      }
    }
    showToast?.(next 
      ? (language === 'en' ? 'Clock pinned (floating / lockscreen)' : 'Đã ghim đồng hồ')
      : (language === 'en' ? 'Clock unpinned' : 'Đã bỏ ghim đồng hồ')
    );
  };

  // Switch task end type
  const cycleEndType = () => {
    if (!activeTask) return;
    const cur = activeTask.taskEndType || 'timebox';
    const next: TaskEndType = 
      cur === 'timebox' ? 'until_done_pausable' :
      cur === 'until_done_pausable' ? 'until_done_atomic' : 'timebox';
    
    updateScheduleEntry(
      activeTask.id,
      { taskEndType: next },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );
  };

  // PRD v0.3.36 Part B: Unified Task Extension
  const [showCustomExtend, setShowCustomExtend] = useState(false);
  const [customExtendMins, setCustomExtendMins] = useState(20);

  const handleExtend = (mins: number) => {
    if (!activeTask) return;
    const res = extendTask(activeTask.id, mins, {
      updateDailyCardItem,
      setBlocks,
      dailyCardItems,
      goals,
      setGoals,
    });
    if (res) {
      showToast?.(language === 'en' ? `Extended +${mins}m (ends at ${res.newEndTime})` : `Đã thêm +${mins} phút (kết thúc lúc ${res.newEndTime})`);
    }
  };

  // Finish task
  const handleFinish = () => {
    if (activeTask) {
      setCheckInBlock(activeTask);
      setCheckInModalOpen(true);
    }
  };

  // Switch to doing another task (Part F)
  const handleStartOtherTask = (title: string) => {
    if (!title.trim()) return;
    if (activeTask) {
      // Revert current planned task status
      updateScheduleEntry(
        activeTask.id,
        { status: 'planned', extra: { ...(activeTask.extra || {}), startedAt: undefined } },
        { updateDailyCardItem, setBlocks, dailyCardItems }
      );
    }
    // Set new task in_progress with startedAt timestamp
    const nowTimeStr = `${String(Math.floor(nowMins / 60)).padStart(2, '0')}:${String(nowMins % 60).padStart(2, '0')}`;
    const endTimeStr = `${String(Math.floor((nowMins + 30) / 60)).padStart(2, '0')}:${String((nowMins + 30) % 60).padStart(2, '0')}`;
    
    updateScheduleEntry(
      `dc-${Date.now()}`,
      { 
        title: title.trim(),
        startTime: nowTimeStr,
        endTime: endTimeStr,
        status: 'in_progress',
        extra: { startedAt: Date.now() }
      },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );

    setDoingOtherOpen(false);
    setOtherTaskInput('');
    showToast?.(language === 'en' ? `Switched to: ${title}` : `Đã chuyển sang: ${title}`);
  };

  // Format countdown / countup (PRD v0.3.36 Part C2.1: H:MM:SS if >= 60m, MM:SS if < 60m)
  const formatTime = (secs: number) => {
    return formatDurationClock(secs);
  };

  const endTypeLabel = 
    activeTask?.taskEndType === 'until_done_atomic' ? (language === 'en' ? 'One Sitting' : 'Làm liền mạch') :
    activeTask?.taskEndType === 'until_done_pausable' ? (language === 'en' ? 'Until Done' : 'Đến khi xong') :
    (language === 'en' ? 'Ends on Time' : 'Hết giờ phải xong');

  const linkedGoal = goals.find(g => g.id === activeTask?.goalId);

  // Remaining / Elapsed string
  const totalDurationMins = activeTask ? Math.max(5, (timeToMinutes(activeTask.endTime) - timeToMinutes(activeTask.startTime) + 1440) % 1440) : 30;
  const remSec = state.remainingSeconds;
  const elapsedSec = Math.max(0, (totalDurationMins * 60) - remSec);
  const percent = totalDurationMins > 0 ? ((totalDurationMins * 60 - remSec) / (totalDurationMins * 60)) * 100 : 0;
  const isOverrunTime = remSec <= 0 && activeTask !== undefined;
  const overrunMins = Math.max(1, Math.floor((nowMins - (activeTask ? timeToMinutes(activeTask.endTime) : nowMins) + 1440) % 1440));

  // Goal metrics for Mode 3
  const targetGoal = goals.find(g => g.id === activeTask?.goalId);
  const targetHours = targetGoal ? getGoalTargetHours(targetGoal) : 40;
  const goalSpentMinutes = (targetGoal?.actualMinutesTotal || 0) + Math.floor(elapsedSec / 60);
  const goalHours = Math.floor(goalSpentMinutes / 60);
  const goalRemainingMins = goalSpentMinutes % 60;
  const goalPercent = Math.min(100, (goalSpentMinutes / (targetHours * 60)) * 100);
  const goalExceededHours = Math.max(0, Math.floor((goalSpentMinutes - targetHours * 60) / 60));

  // PRD v0.3.36 Part A1 & A2: True unassigned / undeclared time calculation via merged intervals
  const unassignedInfo = React.useMemo(() => {
    return computeUnassignedTime({
      dailyCardItems,
      scheduleBlocks,
      dayTemplate,
      todayStr,
      nowMins,
      activeTaskId: activeTask?.id,
    });
  }, [dailyCardItems, scheduleBlocks, dayTemplate, todayStr, nowMins, activeTask?.id]);

  const unassignedMins = unassignedInfo.elapsedSinceLastDeclaredMins;
  const unassignedSecs = unassignedMins * 60 + now.getSeconds();
  const unassignedStartStr = unassignedInfo.unassignedStartStr;
  const unscheduledOptions = dailyCardItems
    .filter(i => i.date === todayStr && !i.start && i.status === 'open')
    .slice(0, 3);

  const handleStartUnassigned = (title: string, fromStart: boolean, itemId?: string) => {
    const startHM = fromStart ? unassignedStartStr : minutesToTime(nowMins);
    const endHM = minutesToTime((timeToMinutes(startHM) + 30) % 1440);
    const idToUse = itemId || `dc-${Date.now()}`;

    if (itemId) {
      updateDailyCardItem(itemId, {
        start: startHM,
        end: endHM,
        status: 'open',
        extra: { startedAt: fromStart ? (Date.now() - unassignedMins * 60000) : Date.now(), estimateMins: 30 }
      });
    } else {
      commitQuickLine(`${startHM} ${title} 30p`, todayStr, { addDailyCardItem, goals });
    }
    setPendingStartChoice(null);
    setUnassignedInput('');
    showToast?.(language === 'vi' ? `▶ Bắt đầu "${title}"` : `▶ Started "${title}"`);
  };

  const handleLogRest = () => {
    if (unassignedMins <= 0) return;
    setTimeLedger(prev => [
      ...prev,
      {
        id: `rest-${Date.now()}`,
        date: todayStr,
        startTime: unassignedStartStr,
        endTime: minutesToTime(nowMins),
        activityName: language === 'vi' ? 'Nghỉ ngơi' : 'Rest break',
        quadrant: 4,
        category: 'break',
        durationMinutes: unassignedMins,
        isBreak: true
      } as any
    ]);
    showToast?.(language === 'vi' ? `✓ Đã ghi nhận đoạn nghỉ ngơi ${unassignedMins}p.` : `✓ Logged ${unassignedMins}m rest break.`);
  };

  // PRD v0.3.36 Part A3: Long-running open task detection & gentle check-in prompt
  const [dismissedOverdueIds, setDismissedOverdueIds] = useState<Record<string, boolean>>({});
  const [pickingDoneTimeTaskId, setPickingDoneTimeTaskId] = useState<string | null>(null);
  const [customDoneTimeInput, setCustomDoneTimeInput] = useState<string>('');

  const overdueOpenTask = React.useMemo(() => {
    return dailyCardItems.find(item => {
      if (item.date !== todayStr || item.status !== 'open' || dismissedOverdueIds[item.id]) return false;
      const extra = (item.extra as Record<string, unknown> | undefined) || {};
      let sM: number | null = null;
      if (typeof extra.startedAt === 'number') {
        const d = new Date(extra.startedAt);
        sM = d.getHours() * 60 + d.getMinutes();
      } else if (item.start) {
        sM = timeToMinutes(item.start);
      }
      if (sM === null || sM >= nowMins) return false;
      const estM = typeof extra.estimateMins === 'number'
        ? extra.estimateMins
        : (item.start && item.end ? Math.max(5, (timeToMinutes(item.end) - timeToMinutes(item.start) + 1440) % 1440) : 15);
      return (sM + estM < nowMins);
    });
  }, [dailyCardItems, todayStr, nowMins, dismissedOverdueIds]);

  const handleMarkOverdueDone = (taskId: string, chosenEnd: string) => {
    updateScheduleEntry(
      taskId,
      { status: 'done', endTime: chosenEnd },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );
    setPickingDoneTimeTaskId(null);
    showToast?.(language === 'vi' ? `✓ Đã xong lúc ${chosenEnd}` : `✓ Done at ${chosenEnd}`);
  };

  const handleKeepDoingOverdue = (task: any) => {
    setDismissedOverdueIds(prev => ({ ...prev, [task.id]: true }));
    updateScheduleEntry(
      task.id,
      { status: 'in_progress', extra: { ...(task.extra || {}), startedAt: Date.now() } },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );
    showToast?.(language === 'vi' ? `Đang tiếp tục "${task.text}"` : `Continuing "${task.text}"`);
  };

  const renderOverduePrompt = () => {
    if (!overdueOpenTask) return null;
    const extra = (overdueOpenTask.extra as Record<string, unknown> | undefined) || {};
    let sM = overdueOpenTask.start ? timeToMinutes(overdueOpenTask.start) : (8 * 60);
    if (typeof extra.startedAt === 'number') {
      const d = new Date(extra.startedAt);
      sM = d.getHours() * 60 + d.getMinutes();
    }
    const estM = typeof extra.estimateMins === 'number' ? extra.estimateMins : 15;
    const suggestedEnd = minutesToTime((sM + estM) % 1440);
    const nowTimeStr = minutesToTime(nowMins);

    return (
      <div className="p-3 rounded-2xl bg-amber-50/90 border border-amber-200/90 text-amber-950 text-xs space-y-2 animate-in fade-in duration-200">
        <div className="flex items-center gap-2 font-medium">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            {language === 'vi'
              ? `"${overdueOpenTask.text}" đã chạy quá lâu, đã xong chưa?`
              : `"${overdueOpenTask.text}" has run past its estimate. Is it finished?`}
          </span>
        </div>

        {pickingDoneTimeTaskId === overdueOpenTask.id ? (
          <div className="pt-1.5 border-t border-amber-200/70 space-y-2">
            <span className="text-[11px] font-semibold text-amber-800 block">
              {language === 'vi' ? 'Chọn giờ xong thực tế:' : 'Select actual completion time:'}
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => handleMarkOverdueDone(overdueOpenTask.id, suggestedEnd)}
                className="py-1 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer shadow-2xs"
              >
                {suggestedEnd} ({language === 'vi' ? 'theo ước tính' : 'as estimated'})
              </button>
              <button
                type="button"
                onClick={() => handleMarkOverdueDone(overdueOpenTask.id, nowTimeStr)}
                className="py-1 px-2.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-semibold text-xs cursor-pointer"
              >
                {nowTimeStr} ({language === 'vi' ? 'vừa xong' : 'just now'})
              </button>
              <div className="flex items-center gap-1">
                <input
                  type="time"
                  value={customDoneTimeInput || suggestedEnd}
                  onChange={e => setCustomDoneTimeInput(e.target.value)}
                  className="py-0.5 px-2 rounded-lg border border-amber-300 bg-white text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => handleMarkOverdueDone(overdueOpenTask.id, customDoneTimeInput || suggestedEnd)}
                  className="py-1 px-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs cursor-pointer"
                >
                  {language === 'vi' ? 'Lưu' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => setPickingDoneTimeTaskId(null)}
                  className="text-amber-700 hover:text-amber-900 text-xs underline px-1 cursor-pointer"
                >
                  {language === 'vi' ? 'Hủy' : 'Cancel'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                setPickingDoneTimeTaskId(overdueOpenTask.id);
                setCustomDoneTimeInput(suggestedEnd);
              }}
              className="py-1.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors shadow-2xs cursor-pointer"
            >
              {language === 'vi' ? 'Đã xong lúc…' : 'Done at…'}
            </button>
            <button
              type="button"
              onClick={() => handleKeepDoingOverdue(overdueOpenTask)}
              className="py-1.5 px-3 rounded-xl bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 font-semibold text-xs transition-colors cursor-pointer"
            >
              {language === 'vi' ? 'Vẫn đang làm' : 'Still working'}
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderOvertimeBanner = () => {
    if (!overtimeBannerBlock) return null;
    return (
      <div className="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2 animate-in fade-in slide-in-from-top-1">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span className="truncate font-medium">
            {t('now.overtimeBannerLabel', {
              title: overtimeBannerBlock.title,
              defaultValue: `Hết giờ "${overtimeBannerBlock.title}" · Xong chưa?`,
            })}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              markTaskDone(overtimeBannerBlock.id);
              dismissOvertimeBanner(overtimeBannerBlock.id);
            }}
            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
          >
            {t('now.overtimeDoneBtn', 'Xong')}
          </button>
          <button
            type="button"
            onClick={() => {
              openFullCheckInForBlock(overtimeBannerBlock, 'manual');
              dismissOvertimeBanner(overtimeBannerBlock.id);
            }}
            className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 font-semibold text-[11px] cursor-pointer"
          >
            {t('now.overtimeDetailsBtn', 'Chưa xong / Chi tiết')}
          </button>
          <button
            type="button"
            onClick={() => dismissOvertimeBanner(overtimeBannerBlock.id)}
            className="p-1 text-amber-600 hover:text-amber-900 cursor-pointer"
            title={t('common.close', 'Đóng')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  // 1 & 2. GAP / IDLE / TEMPLATE STATE (v0.3.34 Part E7: Unassigned Time Clock)
  if (state.mode === 'gap' || state.mode === 'template_or_current') {
    return (
      <div className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-md space-y-4 select-none animate-in fade-in duration-200">
        {renderOvertimeBanner()}
        {/* Top line with Mode Switcher */}
        <div className="flex items-center justify-between text-xs text-slate-500 font-semibold border-b border-slate-100 pb-2.5">
          <span className="flex items-center gap-1.5 text-amber-600 font-bold uppercase tracking-wider">
            <Coffee className="w-3.5 h-3.5" />
            <span>{language === 'vi' ? 'Thời gian chưa xử lý' : 'Untracked Time'}</span>
          </span>

          {/* 3 View Mode Switcher Buttons */}
          <div className="flex items-center p-0.5 rounded-xl bg-slate-100 border border-slate-200/80 gap-0.5">
            <button
              type="button"
              onClick={() => handleSetViewMode('remaining')}
              title={language === 'vi' ? 'Chưa xử lý (Phím 1)' : 'Untracked time (Key 1)'}
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                viewMode === 'remaining' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Hourglass className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('elapsed')}
              title={language === 'vi' ? 'Còn lại tới việc tiếp theo (Phím 2)' : 'Until next task (Key 2)'}
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                viewMode === 'elapsed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('goal')}
              title={language === 'vi' ? 'Hôm nay: Tổng đã ghi nhận (Phím 3)' : 'Today: Total logged (Key 3)'}
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                viewMode === 'goal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* PRD v0.3.36 Part A3: Overdue check-in prompt */}
        {renderOverduePrompt()}

        {/* Ring Clock for Gap state */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-5 py-1">
          <NowClockRing
            mode={viewMode}
            elapsedFraction={
              viewMode === 'remaining'
                ? Math.min(1, Math.max(0, unassignedMins / 60))
                : viewMode === 'elapsed'
                ? (state.next ? Math.min(1, Math.max(0, 1 - (timeToMinutes(state.next.startTime) - nowMins) / 60)) : 1)
                : Math.min(1, unassignedMins / (9 * 60))
            }
            timeText={
              viewMode === 'remaining'
                ? formatTime(unassignedSecs)
                : viewMode === 'elapsed'
                ? (state.next ? formatDuration(Math.max(0, timeToMinutes(state.next.startTime) - nowMins), language) : (language === 'vi' ? 'Hết việc' : 'Done'))
                : formatDuration(unassignedMins, language)
            }
            subText={
              viewMode === 'remaining'
                ? (language === 'vi' ? 'chưa xử lý' : 'untracked')
                : viewMode === 'elapsed'
                ? (language === 'vi' ? 'tới việc kế tiếp' : 'until next task')
                : (language === 'vi' ? '/ 9g thời gian thức' : '/ 9h awake')
            }
            isOverrun={false}
            isCool={isCool}
          />

          <div className="flex-1 min-w-0 space-y-3 w-full sm:w-auto">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                {state.next
                  ? `${language === 'vi' ? 'Tiếp theo lúc' : 'Next at'} ${state.next.startTime}: ${state.next.title}`
                  : (language === 'vi' ? 'Không còn việc có giờ hôm nay' : 'No more scheduled tasks today')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {language === 'vi' ? `Tính từ ${unassignedStartStr} (${formatDuration(unassignedMins, language)})` : `Since ${unassignedStartStr} (${formatDuration(unassignedMins, language)})`}
              </p>
            </div>

            {/* 1-Tap Declaration Box (v0.3.34 Part E7) */}
            {pendingStartChoice ? (
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs space-y-2">
                <span className="font-bold text-amber-950 block">
                  {language === 'vi' ? 'Bắt đầu việc:' : 'Start task:'} "{pendingStartChoice.title}"
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleStartUnassigned(pendingStartChoice.title, true, pendingStartChoice.itemId)}
                    className="flex-1 py-1.5 px-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors shadow-2xs"
                  >
                    {language === 'vi' ? `Tính từ ${unassignedStartStr} (${unassignedMins}p)` : `From ${unassignedStartStr} (${unassignedMins}m)`}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartUnassigned(pendingStartChoice.title, false, pendingStartChoice.itemId)}
                    className="py-1.5 px-2.5 rounded-xl bg-white hover:bg-amber-100/70 border border-amber-300 text-amber-900 font-semibold text-xs transition-colors"
                  >
                    {language === 'vi' ? 'Tính từ bây giờ' : 'From now'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingStartChoice(null)}
                    className="p-1.5 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (unassignedInput.trim()) {
                      setPendingStartChoice({ title: unassignedInput.trim() });
                    }
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={unassignedInput}
                    onChange={(e) => setUnassignedInput(e.target.value)}
                    placeholder={language === 'vi' ? 'Bạn đang làm gì? (Gõ tên việc hoặc #mục-tiêu)' : 'What are you doing? (Type task or #goal)'}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:bg-white placeholder:text-slate-400"
                  />
                  <button
                    type="button"
                    onClick={handleLogRest}
                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors shrink-0"
                    title="Ghi nhận đoạn này là nghỉ ngơi"
                  >
                    {language === 'vi' ? 'Đang nghỉ' : 'Resting'}
                  </button>
                </form>

                    {/* Suggestions from unscheduled items */}
                {unscheduledOptions.length > 0 && (
                  <div className="flex items-center gap-1 flex-wrap pt-0.5">
                    <span className="text-[10.5px] text-slate-400 font-medium">
                      {language === 'vi' ? 'Gợi ý:' : 'Picks:'}
                    </span>
                    {unscheduledOptions.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setPendingStartChoice({ title: item.text, itemId: item.id })}
                        className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium transition-colors truncate max-w-[150px]"
                      >
                        {item.text}
                      </button>
                    ))}
                  </div>
                )}

                {/* PRD v0.3.61 Part J1 / I Rule 4: Untouched template frame surfaced gently as routine suggestion */}
                {state.suggestedTemplateBlock && (
                  <div className="mt-1 p-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                        {t('now.routineSuggestionLabel', 'Khung cố định gợi ý')}
                      </span>
                      <span className="font-semibold text-slate-700 truncate block">
                        {state.suggestedTemplateBlock.title} ({state.suggestedTemplateBlock.startTime}–{state.suggestedTemplateBlock.endTime})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const tb = state.suggestedTemplateBlock!;
                        const card = materializeTemplateBlock({
                          templateItem: {
                            id: tb.id,
                            text: tb.title,
                            date: todayStr,
                            start: tb.startTime,
                            end: tb.endTime,
                            status: 'open',
                            carryCount: 0,
                            origin: 'planned',
                            isTemplateBlock: true,
                          },
                          date: todayStr,
                          overrideStatus: 'in_progress',
                          silentUndo: true,
                        });
                        const dur = (card.extra as Record<string, unknown> | undefined)?.estimateMins as number | undefined || defaultTaskDurationMins || 30;
                        updateDailyCardItem(card.id, {
                          start: minutesToTime(nowMins),
                          end: minutesToTime((nowMins + dur) % 1440),
                          extra: { ...((card.extra as Record<string, unknown>) || {}), startedAt: Date.now() },
                        });
                        setFocusTaskId(card.id);
                        showToast?.(t('now.startedTask', { title: card.text, defaultValue: `▶ Đang làm "${card.text}"` }));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-[11px] shrink-0 cursor-pointer flex items-center gap-1"
                    >
                      <Play className="w-3 h-3" />
                      <span>{t('now.startRoutineBtn', 'Bắt đầu')}</span>
                    </button>
                  </div>
                )}

                {/* PRD v0.3.57 Part H3: Next-task suggestion strip after stopping/finishing a task */}
                {!dismissedNextSuggestions && (() => {
                  const nextCandidates = dailyCardItems
                    .filter(i => i.date === todayStr && (i.status === 'open' || i.status === 'left'))
                    .sort((a, b) => (a.start || '23:59').localeCompare(b.start || '23:59'))
                    .slice(0, 3);
                  if (nextCandidates.length === 0) return null;
                  return (
                    <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-600">
                          {t('now.whatsNext', 'Làm việc gì tiếp?')}
                        </span>
                        {nextCandidates.map(item => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSwitchToDailyTask(item)}
                            className="px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200/80 text-[11px] font-semibold transition-colors flex items-center gap-1 cursor-pointer max-w-[190px]"
                          >
                            <Play className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{item.text}</span>
                            {item.start && <span className="text-[10px] font-mono text-blue-600 shrink-0">{item.start}</span>}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setDismissedNextSuggestions(true)}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                        title={t('now.dismiss', 'Bỏ qua')}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Action: Start next task early if present */}
            {state.next && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (state.block) {
                      updateScheduleEntry(
                        state.block.id,
                        { status: 'in_progress', extra: { ...(state.block.extra || {}), startedAt: Date.now() } },
                        { updateDailyCardItem, setBlocks, dailyCardItems }
                      );
                    }
                  }}
                  className="py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-xs transition-all flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>{language === 'en' ? `Start early: ${state.next.title}` : `Bắt đầu sớm: ${state.next.title}`}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {!hasMorningQuote && (
          <MotivationSticker slotKey="clock_idle" context="break" size="line" className="pt-2 border-t border-slate-100" />
        )}
      </div>
    );
  }

  // 3. ACTIVE TASK STATE ("ĐANG LÀM")
  return (
    <div className="p-5 rounded-3xl bg-white border border-slate-200/90 shadow-md space-y-4 select-none relative animate-in fade-in duration-200">
      {openPopover !== null && (
        <div
          onClick={() => setOpenPopover(null)}
          className="fixed inset-0 z-30 bg-black/20 sm:bg-transparent"
        />
      )}
      {renderOvertimeBanner()}
      {/* PRD v0.3.57 Part E: Task transition notice */}
      {taskTransitionBanner && (
        <div className="p-2.5 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-blue-900 font-medium flex items-center justify-between gap-2 animate-in fade-in slide-in-from-top-1">
          <div className="flex items-center gap-1.5 truncate">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="truncate">
              {t('now.taskTransition', {
                completed: taskTransitionBanner.completed,
                continuing: taskTransitionBanner.continuing,
                defaultValue: `Đã xong "${taskTransitionBanner.completed}" · Đang tiếp tục "${taskTransitionBanner.continuing}"`,
              })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTaskTransitionBanner(null)}
            className="text-blue-500 hover:text-blue-700 p-0.5 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top line: ĐANG LÀM · 06:30–06:45 + End type badge */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-600 tracking-wider uppercase flex-wrap">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
          <span style={highlightStyle}>{language === 'en' ? 'IN PROGRESS' : 'ĐANG LÀM'}</span>
          {activeTask && (
            <span className="text-slate-400 font-semibold tabular-nums">
              · {activeTask.startTime}–{activeTask.endTime}
            </span>
          )}
          {(() => {
            const allRunning = state.runningTasks || [];
            if (allRunning.length <= 1) return null;
            return (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setOpenPopover(p => p === 'running' ? null : 'running')}
                  className="ml-1 px-2 py-0.5 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[10.5px] font-bold tracking-normal normal-case flex items-center gap-1 transition-colors cursor-pointer"
                  title={t('now.parallelRunningTooltip', 'Xem các việc đang chạy song song')}
                >
                  <Layers className="w-3 h-3" />
                  <span>{t('now.parallelRunningTasks', { count: allRunning.length, defaultValue: `${allRunning.length} việc đang chạy` })}</span>
                </button>
                {openPopover === 'running' && (
                  <div className="fixed inset-x-3 bottom-3 sm:inset-auto sm:absolute sm:left-0 sm:top-full sm:mt-1 z-40 sm:w-[min(256px,calc(100vw-32px))] max-h-72 overflow-y-auto p-2.5 bg-white rounded-2xl shadow-xl border border-slate-200 text-xs normal-case tracking-normal animate-in fade-in zoom-in-95">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 px-1">
                      {t('now.parallelRunningHeader', 'Việc đang chạy song song')}
                    </p>
                    <div className="space-y-1">
                      {allRunning.map(task => (
                        <button
                          key={task.id}
                          type="button"
                          className={`w-full text-left p-2 rounded-xl flex items-start justify-between gap-2 cursor-pointer transition-colors ${
                            task.id === activeTask?.id ? 'bg-blue-50 text-blue-900 font-bold' : 'hover:bg-slate-50 text-slate-700 font-medium'
                          }`}
                          onClick={() => {
                            setFocusTaskId(task.id);
                            setOpenPopover(null);
                            showToast?.(t('now.focusingTask', { title: task.title, defaultValue: `Đang tập trung "${task.title}"` }));
                          }}
                        >
                          <span className="line-clamp-2 flex-1">{task.title}</span>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0 pt-0.5">{task.startTime}–{task.endTime}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        <div className="flex items-center gap-1.5">
          {/* v0.3.34 Part E4: 3 View Mode Switcher Buttons */}
          <div className="flex items-center p-0.5 rounded-xl bg-slate-100 border border-slate-200/80 gap-0.5">
            <button
              type="button"
              onClick={() => handleSetViewMode('remaining')}
              title={language === 'vi' ? 'Còn lại (Phím 1)' : 'Remaining (Key 1)'}
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                viewMode === 'remaining' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Hourglass className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('elapsed')}
              title={language === 'vi' ? 'Đã dùng (Phím 2)' : 'Elapsed (Key 2)'}
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                viewMode === 'elapsed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('goal')}
              title={language === 'vi' ? 'Tổng cho mục tiêu (Phím 3)' : 'Goal progress (Key 3)'}
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                viewMode === 'goal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Menu ⋯ button */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenPopover(p => p === 'menu' ? null : 'menu')}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {openPopover === 'menu' && (
              <div className="fixed inset-x-3 bottom-3 sm:inset-auto sm:absolute sm:right-0 sm:top-8 z-40 sm:w-[min(220px,calc(100vw-32px))] rounded-2xl bg-white border border-slate-200 shadow-xl py-1.5 text-xs text-slate-700 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => { setDoingOtherOpen(true); setOpenPopover(null); }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 font-semibold flex items-center gap-2"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                    <span>{language === 'en' ? "I'm doing something else" : 'Tôi đang làm việc khác'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { toggleOffPlan(); setOpenPopover(null); }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 font-semibold flex items-center gap-2"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
                    <span>{isOffPlan ? 'Trở lại kế hoạch' : 'Báo lệch kế hoạch'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setDetailOpen(true); setOpenPopover(null); }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 font-semibold flex items-center gap-2 border-t border-slate-100"
                  >
                    <Bookmark className="w-3.5 h-3.5 text-blue-500" />
                    <span>{language === 'en' ? 'Task details & criteria' : 'Chi tiết việc & tiêu chí'}</span>
                  </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Task Name with inline edit (H4), task switcher (H2.5), › and Pin Icon */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          {isEditingTaskTitle && activeTask ? (
            <input
              type="text"
              autoFocus
              enterKeyHint="done"
              value={taskTitleDraft}
              onChange={e => setTaskTitleDraft(e.target.value)}
              onBlur={() => handleSaveTaskTitle(taskTitleDraft)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleSaveTaskTitle(taskTitleDraft);
                if (e.key === 'Escape') setIsEditingTaskTitle(false);
              }}
              className="flex-1 min-w-0 font-bold text-lg sm:text-xl text-slate-900 bg-slate-50 border border-blue-300 rounded-xl px-2.5 py-1 outline-none focus:ring-2 focus:ring-blue-400"
            />
          ) : (() => {
            const displayTitle = activeTask?.title || state.title;
            const isDefaultQuickName = displayTitle === 'Việc tập trung nhanh' || displayTitle === 'Quick focus task';
            return (
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    if (isDefaultQuickName && activeTask) {
                      setTaskTitleDraft('');
                      setIsEditingTaskTitle(true);
                    } else {
                      setDetailOpen(true);
                    }
                  }}
                  className="text-left font-black text-xl sm:text-2xl text-slate-900 hover:text-blue-600 transition-colors flex items-center gap-1.5 group min-w-0"
                >
                  <span
                    className={`truncate ${isDefaultQuickName ? 'opacity-65' : ''}`}
                    style={highlightStyle}
                  >
                    {displayTitle}
                  </span>
                  {isDefaultQuickName ? (
                    <span className="text-xs font-medium text-slate-400 shrink-0">
                      ({t('now.clickToName', 'bấm để đặt tên')})
                    </span>
                  ) : (
                    <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-blue-600 shrink-0 transition-transform group-hover:translate-x-0.5" />
                  )}
                </button>
                {activeTask && !isDefaultQuickName && (
                  <button
                    type="button"
                    onClick={() => {
                      setTaskTitleDraft(activeTask.title);
                      setIsEditingTaskTitle(true);
                    }}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
                    title={t('now.renameTask', 'Đổi tên việc')}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })()}

          <div className="flex items-center gap-1.5 shrink-0">
            {/* PRD v0.3.57 Part H2.5 & v0.3.61 Part B: Switch task directly from clock */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenPopover(p => p === 'switcher' ? null : 'switcher')}
                className="h-9 px-2.5 rounded-xl flex items-center gap-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 text-xs font-semibold transition-colors cursor-pointer"
                title={t('now.switchTaskTooltip', 'Đổi sang việc khác hôm nay')}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('now.switchTask', 'Đổi việc')}</span>
              </button>
              {openPopover === 'switcher' && (() => {
                const switchable = dailyCardItems
                  .filter(i => i.date === todayStr && i.id !== activeTask?.id && (i.status === 'open' || i.status === 'left'))
                  .sort((a, b) => (a.start || '23:59').localeCompare(b.start || '23:59'));
                return (
                  <div className="fixed inset-x-3 bottom-3 sm:inset-auto sm:absolute sm:right-0 sm:top-full sm:mt-1 z-40 sm:w-[min(256px,calc(100vw-32px))] max-h-64 overflow-y-auto p-2.5 bg-white rounded-2xl shadow-xl border border-slate-200 text-xs">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-1.5 pb-1">
                      {t('now.switchTaskHeader', 'Đổi sang việc hôm nay')}
                    </p>
                    {switchable.length === 0 ? (
                      <p className="px-2 py-2 text-slate-400 text-[11px]">
                        {t('now.noRemainingToday', 'Không còn việc nào đang chờ hôm nay')}
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {switchable.map(item => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSwitchToDailyTask(item)}
                            className="w-full text-left px-2 py-1.5 rounded-xl hover:bg-blue-50 text-slate-700 hover:text-blue-900 flex items-start justify-between gap-2 cursor-pointer"
                          >
                            <span className="line-clamp-2 font-medium flex-1">{item.text}</span>
                            {item.start && <span className="font-mono text-[10px] text-slate-400 shrink-0 pt-0.5">{item.start}</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Pin icon */}
            <button
              type="button"
              onClick={togglePin}
              className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all shrink-0 border ${
                isPinned 
                  ? 'bg-amber-100 border-amber-300 text-amber-800 shadow-xs' 
                  : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-400'
              }`}
              title={isPinned ? 'Bỏ ghim đồng hồ' : 'Ghim đồng hồ'}
            >
              <Pin className={`w-4 h-4 ${isPinned ? 'fill-amber-700' : ''}`} />
            </button>
          </div>
        </div>

        {/* PRD v0.3.57 Part H4.4 & v0.3.61 Part B: Optional goal link right on clock when task has no goal */}
        {activeTask && !activeTask.goalId && goals.length > 0 && (
          <div className="relative inline-block">
            <button
              type="button"
              onClick={() => setOpenPopover(p => p === 'goal' ? null : 'goal')}
              className="px-2 py-0.5 rounded-lg border border-slate-200 hover:border-blue-300 text-[11px] font-medium text-slate-500 hover:text-blue-700 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Target className="w-3 h-3" />
              <span>{t('now.linkGoal', '+ Gắn mục tiêu')}</span>
            </button>
            {openPopover === 'goal' && (
              <div className="fixed inset-x-3 bottom-3 sm:inset-auto sm:absolute sm:left-0 sm:top-full sm:mt-1 z-40 sm:w-[min(256px,calc(100vw-32px))] max-h-56 overflow-y-auto p-1.5 bg-white rounded-2xl shadow-xl border border-slate-200 text-xs space-y-0.5">
                {goals.map(g => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      updateScheduleEntry(
                        activeTask.id,
                        { goalId: g.id },
                        { updateDailyCardItem, setBlocks, dailyCardItems }
                      );
                      setOpenPopover(null);
                      showToast?.(t('now.linkedGoal', { name: g.name, defaultValue: `Đã gắn mục tiêu "${g.name}"` }));
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-slate-50 text-slate-700 line-clamp-2 font-medium cursor-pointer"
                  >
                    {g.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* PRD v0.3.36 Part A3: Overdue check-in prompt */}
      {renderOverduePrompt()}

      {/* PRD v0.3.35 Part D: SubTask Progress Bar & Expandable List */}
      {(() => {
        const children = activeTask?.children || [];
        if (children.length === 0) return null;
        const { done, total, percent } = getSubTaskProgress(children);

        return (
          <div className="pt-0.5">
            <button
              type="button"
              onClick={() => setShowSubTasks(v => !v)}
              className="flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors w-full group/sub cursor-pointer"
            >
              <span className="tabular-nums font-bold text-slate-700">
                {done}/{total} {language === 'en' ? 'subtasks' : 'việc con'}
              </span>
              <div className="flex-1 h-1.5 rounded-full bg-slate-100 border border-slate-200/80 overflow-hidden max-w-[120px]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isCool ? 'bg-blue-600' : 'bg-[var(--taio-brand)]'}`}
                  style={{ width: `${percent}%` }}
                />
              </div>
              <ChevronRight className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${showSubTasks ? 'rotate-90' : ''}`} />
            </button>

            {showSubTasks && (
              <div className="mt-2 pt-2 border-t border-slate-100">
                <SubTaskList
                  parentId={activeTask!.id}
                  childrenItems={children}
                  parentDurationMins={activeTask ? (timeToMinutes(activeTask.endTime) - timeToMinutes(activeTask.startTime) + 1440) % 1440 : 30}
                  onUpdateChildren={(newChildren) => {
                    updateScheduleEntry(
                      activeTask!.id,
                      { children: newChildren },
                      { updateDailyCardItem, setBlocks, dailyCardItems }
                    );
                  }}
                />
              </div>
            )}
          </div>
        );
      })()}

      {/* v0.3.34 Part E1: Return Point belongs to each task, dismissable with × and clickable to edit */}
      {(() => {
        const taskReturnPoint = activeTask?.nextStep || activeTask?.returnPoint;
        if (!taskReturnPoint || !activeTask) return null;

        const handleSaveReturnPoint = (newVal: string) => {
          setIsEditingReturnPoint(false);
          updateScheduleEntry(
            activeTask.id,
            { returnPoint: newVal.trim(), nextStep: newVal.trim() },
            { updateDailyCardItem, setBlocks, dailyCardItems }
          );
        };

        const handleDismissReturnPoint = () => {
          updateScheduleEntry(
            activeTask.id,
            { returnPoint: '', nextStep: '' },
            { updateDailyCardItem, setBlocks, dailyCardItems }
          );
          showToast(language === 'vi' ? 'Đã bỏ điểm quay lại.' : 'Return point cleared.');
        };

        return (
          <div className="p-3 rounded-2xl bg-orange-50/90 border border-orange-200/80 text-orange-950 text-xs space-y-1 relative group">
            <div className="flex items-center justify-between font-bold text-orange-800">
              <div className="flex items-center gap-1.5">
                <Bookmark className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                <span>{t('checkin.return_point_title', 'Bắt đầu từ nơi bạn đã dừng lại')}</span>
              </div>
              <button
                type="button"
                onClick={handleDismissReturnPoint}
                className="w-5 h-5 rounded-md hover:bg-orange-200/60 text-orange-700 flex items-center justify-center transition-colors"
                title="Bỏ điểm quay lại"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {isEditingReturnPoint ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSaveReturnPoint(returnPointDraft);
                }}
                className="pt-0.5"
              >
                <input
                  type="text"
                  autoFocus
                  enterKeyHint="done"
                  value={returnPointDraft}
                  onChange={(e) => setReturnPointDraft(e.target.value)}
                  onBlur={() => handleSaveReturnPoint(returnPointDraft)}
                  className="w-full px-2 py-1 bg-white border border-orange-300 rounded-lg text-xs text-orange-950 focus:outline-none focus:ring-1 focus:ring-orange-500"
                  placeholder="Gõ bước tiếp theo..."
                />
              </form>
            ) : (
              <div
                onClick={() => {
                  setReturnPointDraft(taskReturnPoint);
                  setIsEditingReturnPoint(true);
                }}
                className="text-orange-900 hover:text-orange-950 cursor-pointer hover:underline transition-colors"
                title="Bấm để sửa bước tiếp theo"
              >
                {t('checkin.return_point_next', { step: taskReturnPoint, defaultValue: `Bước tiếp theo: ${taskReturnPoint}` })}
              </div>
            )}
          </div>
        );
      })()}

      {/* PRD v0.3.33 Part F2.3 & G2.10: Accompanying side task (Việc kèm) */}
      {(() => {
        const accompanyingSideTask = dailyCardItems.find(i => 
          i.date === todayStr &&
          (i.parallelOf === activeTask?.id || (i.extra as Record<string, unknown> | undefined)?.parallelOf === activeTask?.id) &&
          (i.status === 'open' || i.status === 'in_progress')
        );
        if (!accompanyingSideTask) return null;
        return (
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-xs font-bold text-slate-500">∥</span>
              <span className="font-semibold text-slate-800 truncate">
                {accompanyingSideTask.text}
              </span>
              {accompanyingSideTask.start && (
                <span className="text-[11px] font-mono text-slate-500">
                  ({accompanyingSideTask.start}–{accompanyingSideTask.end})
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => toggleDailyCardItem(accompanyingSideTask.id)}
              className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[10.5px] font-semibold transition-colors shrink-0"
            >
              {language === 'vi' ? 'Kết thúc việc kèm' : 'End side task'}
            </button>
          </div>
        );
      })()}

      {/* Parallel side task line (Part F) */}
      {Boolean(activeTask?.extra?.parallelOf || activeTask?.parallelOf) && (
        <div className="text-xs font-semibold text-slate-600 flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200">
          <span className="font-mono text-slate-400">∥</span>
          <span>{language === 'en' ? 'Side task (parallel)' : 'Việc kèm (song song)'}</span>
        </div>
      )}

      {/* Main Body: Clock Ring + Goal Info */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-5 py-2">
        {/* Ring Clock with Subline */}
        <div className="flex flex-col items-center">
          <NowClockRing
            mode={viewMode}
            elapsedFraction={
              viewMode === 'goal'
                ? goalPercent / 100
                : totalDurationMins > 0 ? Math.min(1, Math.max(0, elapsedSec / (totalDurationMins * 60))) : 0
            }
            timeText={
              viewMode === 'remaining'
                ? (isOverrunTime ? (language === 'vi' ? `quá ${formatDuration(overrunMins, language)}` : `over ${formatDuration(overrunMins, language)}`) : formatTime(remSec))
                : viewMode === 'elapsed'
                ? formatTime(elapsedSec)
                : formatDuration(goalSpentMinutes, language)
            }
            subText={
              viewMode === 'remaining'
                ? (isOverrunTime ? (language === 'vi' ? 'đã quá hạn' : 'overrun') : `${language === 'vi' ? 'còn lại' : 'remaining'} / ${formatDuration(totalDurationMins, language)}`)
                : viewMode === 'elapsed'
                ? `${language === 'vi' ? 'đã dùng' : 'elapsed'} / ${formatDuration(totalDurationMins, language)}`
                : (targetGoal ? (targetGoal.size ? `/ ${targetHours}g · cỡ ${targetGoal.size}` : `/ ${targetHours}g`) : (language === 'vi' ? 'Chưa gắn mục tiêu' : 'No goal linked'))
            }
            isOverrun={viewMode === 'remaining' && isOverrunTime}
            isCool={isCool}
          />

          {/* Subline below ring per E4 table */}
          <div className="mt-2 text-center text-[11px] text-slate-500 font-medium flex items-center justify-center gap-1.5 max-w-[220px]">
            {viewMode === 'remaining' && (
              <span className="truncate">
                {language === 'vi' ? 'hết lúc' : 'ends at'} {activeTask?.endTime} · {language === 'vi' ? 'tiếp:' : 'next:'} {state.next?.title || (language === 'vi' ? 'Hết việc' : 'Done')}
              </span>
            )}
            {viewMode === 'elapsed' && (
              <span>
                {language === 'vi' ? 'bắt đầu lúc' : 'started at'} {activeTask?.startTime}
              </span>
            )}
            {viewMode === 'goal' && (
              <div className="flex items-center gap-1 truncate">
                <span className="truncate">
                  {targetGoal ? targetGoal.name : (language === 'vi' ? 'Chưa gắn mục tiêu' : 'No goal linked')}
                  {goalExceededHours > 0 ? ` (vượt ${goalExceededHours}g)` : ''}
                </span>
                {targetGoal && (
                  <button
                    type="button"
                    onClick={() => setCurrentTab?.('goals')}
                    className="p-0.5 rounded text-slate-400 hover:text-blue-600 transition-colors shrink-0"
                    title={language === 'vi' ? 'Mở hiệu quả mục tiêu' : 'Open goal report'}
                  >
                    <BarChart2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Info: Linked Goal & Progress */}
        <div className="flex-1 min-w-0 space-y-3 w-full sm:w-auto">
          {linkedGoal ? (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800 flex items-center gap-1.5 truncate">
                  <Target className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span className="truncate" style={highlightStyle}>{linkedGoal.name}</span>
                </span>
                <span className="font-bold text-slate-600 tabular-nums">
                  {linkedGoal.progressPercent}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div 
                  className={`h-full rounded-full transition-all duration-300 ${isCool ? 'bg-blue-600' : 'bg-[var(--taio-brand)]'}`}
                  style={{ width: `${Math.min(100, Math.max(0, linkedGoal.progressPercent))}%` }}
                />
              </div>
            </div>
          ) : (() => {
            // v0.3.34 Part E2: Suggested vs Attached Goal
            const extra = (activeTask?.extra as Record<string, unknown> | undefined) || {};
            const isDismissed = !!extra.dismissGoalSuggestion;
            const sug = (!linkedGoal && activeTask && !isDismissed)
              ? findHighConfidenceGoalSuggestion(activeTask.title, goals)
              : null;

            if (sug) {
              return (
                <div className="p-2.5 rounded-2xl border border-dashed border-amber-300 bg-amber-50/70 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex items-center gap-1.5 text-amber-900 truncate">
                    <Target className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span className="truncate">
                      {language === 'vi' ? 'Gợi ý:' : 'Suggested:'} <strong className="font-semibold">{sug.goal.name}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (activeTask) {
                          updateScheduleEntry(activeTask.id, {
                            goalId: sug.goal.id,
                            goalName: sug.goal.name,
                            milestoneId: sug.milestone?.id,
                            milestoneName: sug.milestone?.name,
                          }, { updateDailyCardItem, setBlocks, dailyCardItems });
                          showToast(language === 'vi' ? '✓ Đã gắn mục tiêu.' : '✓ Goal linked.');
                        }
                      }}
                      className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 transition-colors shadow-2xs"
                      title="Nhận gợi ý mục tiêu"
                    >
                      ✓
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeTask) {
                          updateScheduleEntry(activeTask.id, {
                            extra: { ...extra, dismissGoalSuggestion: true }
                          }, { updateDailyCardItem, setBlocks, dailyCardItems });
                        }
                      }}
                      className="px-1.5 py-0.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 transition-colors"
                      title="Bỏ gợi ý"
                    >
                      ×
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <button
                type="button"
                onClick={() => setDetailOpen(true)}
                className="w-full p-3 rounded-2xl border border-dashed border-slate-300 hover:border-slate-400 text-slate-500 hover:text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{language === 'en' ? 'Link goal' : 'Gắn mục tiêu'}</span>
              </button>
            );
          })()}

          {/* PRD v0.3.36 Part B2.5: Extension history banner */}
          {activeTask?.extensions && activeTask.extensions.length > 0 && (
            <div className="text-[11px] text-amber-800 bg-amber-50/80 px-3 py-1.5 rounded-xl border border-amber-200/60 font-medium">
              {formatExtensionHistory(activeTask.extensions, language)}
            </div>
          )}

          {/* Action buttons (PRD v0.3.36 Part B2.3: +5p · +10p · +15p · Chọn… · Finish) */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => handleExtend(5)}
              className="py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition-all border border-slate-200 cursor-pointer"
            >
              +5p
            </button>
            <button
              type="button"
              onClick={() => handleExtend(10)}
              className="py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition-all border border-slate-200 cursor-pointer"
            >
              +10p
            </button>
            <button
              type="button"
              onClick={() => handleExtend(15)}
              className="py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition-all border border-slate-200 cursor-pointer"
            >
              +15p
            </button>
            <button
              type="button"
              onClick={() => setShowCustomExtend(v => !v)}
              className={`py-2 px-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                showCustomExtend ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
              }`}
            >
              {language === 'vi' ? 'Chọn…' : 'Custom…'}
            </button>
            <button
              type="button"
              onClick={handleFinish}
              className={`flex-1 py-2 px-3 rounded-xl font-bold text-xs shadow-xs transition-all cursor-pointer ${
                isCool
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] taio-btn-primary'
              }`}
            >
              {language === 'en' ? 'Finish' : 'Kết thúc'}
            </button>
          </div>

          {/* Custom extend minutes inline bar */}
          {showCustomExtend && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs animate-in fade-in duration-150">
              <span className="font-semibold text-slate-700">
                {language === 'vi' ? 'Số phút gia hạn:' : 'Minutes to add:'}
              </span>
              <input
                type="number"
                min={1}
                max={180}
                value={customExtendMins}
                onChange={e => setCustomExtendMins(Math.max(1, Number(e.target.value)))}
                className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-center font-bold text-slate-800"
              />
              <button
                type="button"
                onClick={() => {
                  handleExtend(customExtendMins);
                  setShowCustomExtend(false);
                }}
                className={`px-3 py-1 rounded-lg font-bold text-xs shadow-2xs cursor-pointer ${
                  isCool
                    ? 'bg-blue-600 hover:bg-blue-700 text-white'
                    : 'bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] taio-btn-primary'
                }`}
              >
                {language === 'vi' ? 'Gia hạn' : 'Add'}
              </button>
              <button
                type="button"
                onClick={() => setShowCustomExtend(false)}
                className="text-slate-400 hover:text-slate-600 text-xs underline cursor-pointer ml-auto"
              >
                {language === 'vi' ? 'Đóng' : 'Close'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Task Details Modal */}
      {detailOpen && activeTask && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-base text-slate-900">Chi tiết công việc</h3>
              <button onClick={() => setDetailOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Tên việc</label>
                <input
                  type="text"
                  value={activeTask.title}
                  onChange={e => updateScheduleEntry(activeTask.id, { title: e.target.value }, { updateDailyCardItem, setBlocks, dailyCardItems })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Bắt đầu</label>
                  <input
                    type="time"
                    value={activeTask.startTime}
                    onChange={e => updateScheduleEntry(activeTask.id, { startTime: e.target.value }, { updateDailyCardItem, setBlocks, dailyCardItems })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Kết thúc</label>
                  <input
                    type="time"
                    value={activeTask.endTime}
                    onChange={e => updateScheduleEntry(activeTask.id, { endTime: e.target.value }, { updateDailyCardItem, setBlocks, dailyCardItems })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Mục tiêu phục vụ</label>
                <select
                  value={activeTask.goalId || ''}
                  onChange={e => {
                    const g = goals.find(goal => goal.id === e.target.value);
                    updateScheduleEntry(activeTask.id, { goalId: g?.id, goalName: g?.name }, { updateDailyCardItem, setBlocks, dailyCardItems });
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-slate-900"
                >
                  <option value="">(Không gắn mục tiêu)</option>
                  {goals.map(g => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <button
              onClick={() => setDetailOpen(false)}
              className="w-full py-2.5 rounded-xl bg-slate-900 text-white font-bold text-xs"
            >
              Xong
            </button>
          </div>
        </div>
      )}

      {/* "Tôi đang làm việc khác" Modal */}
      {doingOtherOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-base text-slate-900">Tôi đang làm việc khác</h3>
              <button onClick={() => setDoingOtherOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Việc đã xếp sẽ được trả về trạng thái chưa bắt đầu và không bị tính giờ.
            </p>

            {/* PRD v0.3.33 Part F1.2: Pick from existing journal tasks */}
            {(() => {
              const pendingJournalTasks = dailyCardItems.filter(i => 
                i.date === todayStr && i.status === 'open' && i.id !== activeTask?.id
              );
              if (pendingJournalTasks.length === 0) return null;
              return (
                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                    {language === 'en' ? 'Or pick from Today Journal:' : 'Hoặc chọn từ Nhật ký hôm nay:'}
                  </span>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {pendingJournalTasks.map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleStartOtherTask(t.text)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center justify-between transition-colors"
                      >
                        <span className="truncate">{t.text}</span>
                        {t.start && <span className="font-mono text-[10px] text-slate-400 shrink-0">{t.start}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            <input
              type="text"
              autoFocus
              enterKeyHint="done"
              value={otherTaskInput}
              onChange={e => setOtherTaskInput(e.target.value)}
              onBlur={() => { if (otherTaskInput.trim()) handleStartOtherTask(otherTaskInput); }}
              onKeyDown={e => { if (e.key === 'Enter') handleStartOtherTask(otherTaskInput); }}
              placeholder="Gõ tên việc bạn đang làm thực tế..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDoingOtherOpen(false)}
                className="flex-1 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => handleStartOtherTask(otherTaskInput)}
                className="flex-1 py-2 rounded-xl bg-slate-900 text-white font-bold text-xs"
              >
                Bắt đầu việc này
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Motivation Quote Line (v0.3.35 A2: hidden if StartDayCard has quote) */}
      {!hasMorningQuote && (
        <MotivationSticker slotKey="free_sheet" context="start_task" size="line" className="pt-2 border-t border-slate-100" />
      )}
    </div>
  );
};
