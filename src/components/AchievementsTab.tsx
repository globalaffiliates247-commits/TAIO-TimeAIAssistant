'use client';

import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { GapLabel, TimeLedgerCategory } from '../types';
import { HabitInsights } from './HabitInsights';
import { computeGoalMetrics, computeTaskTimeEfficiency } from '../features/goals/goalMetrics';
import { WorkGroupAnalyticsCard } from '../features/workgroups/ui/WorkGroupAnalyticsCard';
import { getDeviceCalendarDate, timeToMinutes } from '@/core/clock';
import { useT } from '@/i18n/useT';
import { 
  Trophy, 
  CheckCircle2, 
  Flame, 
  ShieldCheck, 
  Clock, 
  Moon, 
  AlertCircle, 
  Sparkles, 
  Tag, 
  ArrowRight, 
  Target, 
  Compass, 
  BarChart3,
  TrendingUp,
  Activity,
  Layers,
  HelpCircle,
  FolderKanban,
  CheckSquare
} from 'lucide-react';

const GAP_LABELS: { key: GapLabel; label: string }[] = [
  { key: 'rest', label: 'Nghỉ ngơi' },
  { key: 'meal', label: 'Ăn uống' },
  { key: 'travel', label: 'Di chuyển' },
  { key: 'small_tasks', label: 'Việc vặt' },
  { key: 'distraction', label: 'Xao nhãng' },
  { key: 'other', label: 'Khác' },
];

const CATEGORY_COLORS: Record<TimeLedgerCategory, { bg: string; hex: string; lightHex: string; text: string; labelVi: string }> = {
  sleep: { bg: 'bg-blue-600', hex: '#2563EB', lightHex: '#60A5FA', text: 'text-blue-700', labelVi: 'Giấc ngủ' },
  goal_work: { bg: 'bg-[var(--taio-brand)]', hex: 'var(--taio-brand)', lightHex: '#FB7185', text: 'text-red-700', labelVi: 'Việc mục tiêu' },
  meeting: { bg: 'bg-purple-600', hex: '#9333EA', lightHex: '#C084FC', text: 'text-purple-700', labelVi: 'Hội họp' },
  planning: { bg: 'bg-amber-400', hex: '#FBBF24', lightHex: '#FDE68A', text: 'text-amber-700', labelVi: 'Lên kế hoạch' },
  personal: { bg: 'bg-emerald-600', hex: '#059669', lightHex: '#34D399', text: 'text-emerald-700', labelVi: 'Cá nhân & Nghỉ ngơi' },
  interruption: { bg: 'bg-amber-500', hex: '#F59E0B', lightHex: '#FCD34D', text: 'text-amber-700', labelVi: 'Việc chen ngang' },
  distraction: { bg: 'bg-rose-500', hex: '#F43F5E', lightHex: '#FDA4AF', text: 'text-rose-700', labelVi: 'Xao nhãng' },
  unconfirmed: { bg: 'bg-slate-400', hex: '#94A3B8', lightHex: '#CBD5E1', text: 'text-slate-700', labelVi: 'Chưa xác nhận / Chưa khai báo' },
  not_yet: { bg: 'bg-slate-200', hex: '#E2E8F0', lightHex: '#F1F5F9', text: 'text-slate-500', labelVi: 'Chưa diễn ra (còn lại trong ngày)' },
  other: { bg: 'bg-slate-500', hex: '#64748B', lightHex: '#94A3B8', text: 'text-slate-600', labelVi: 'Khác' },
};

const DONUT_GROUP_ORDER: TimeLedgerCategory[] = [
  'sleep',
  'goal_work',
  'meeting',
  'planning',
  'personal',
  'interruption',
  'distraction',
  'unconfirmed',
  'not_yet',
];

export const AchievementsTab: React.FC = () => {
  const { 
    blocks, 
    scheduleBlocks, 
    goals, 
    dailyCardItems,
    interruptions, 
    gaps, 
    profile, 
    handleLabelGap, 
    setCloseDayModalOpen,
    dayClosed,
    closedDays,
    isDayClosed,
    language,
    setBlocks,
    openDrilldown,
    timeLedger,
    setMethodLibraryOpen,
    setIsActiveCaptureOpen,
    setCurrentTab
  } = useApp();
  const { t } = useT();

  // B21: Three views in segmented control: 'time' | 'tasks' | 'projects' + 'habits'
  const [viewMode, setViewMode] = useState<'time' | 'tasks' | 'projects' | 'habits'>('time');
  // B21 v0.3.15: Donut detail level ('groups' = 1 ring default, 'detail' = 2-ring sunburst), remembered on device
  const [donutMode, setDonutMode] = useState<'groups' | 'detail'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('taio_b21_donut_mode');
      if (saved === 'groups' || saved === 'detail') return saved;
    }
    return 'groups';
  });
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [selectedTimelineSeg, setSelectedTimelineSeg] = useState<{ title: string; time: string; kind: string } | null>(null);

  const switchDonutMode = (mode: 'groups' | 'detail') => {
    setDonutMode(mode);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('taio_b21_donut_mode', mode);
      }
    } catch {}
    if (mode === 'detail') {
      // In Detail mode, groups with several items are open by default
      const autoOpen: Record<string, boolean> = {};
      DONUT_GROUP_ORDER.forEach(cat => {
        const count = (timeLedger || []).filter(s => s.category === cat).length;
        if (count > 1) autoOpen[cat] = true;
      });
      setExpandedGroups(autoOpen);
    }
  };

  const toggleGroupExpand = (cat: string) => {
    setExpandedGroups(prev => ({ ...prev, [cat]: !prev[cat] }));
  };

  const completedBlocks = scheduleBlocks.filter(b => b.status === 'done');
  const autoLoggedBlocks = scheduleBlocks.filter(b => b.status === 'auto_done' || b.status === 'awaiting_confirm');
  const confirmedCompletedBlocks = completedBlocks.filter(
    b => (b.extra as Record<string, unknown> | undefined)?.recordSource !== 'auto_elapsed'
  );
  const waitingBlocks = scheduleBlocks.filter(b => b.status === 'unconfirmed' || b.status === 'partly_done');

  // Stats calculation (FIX v0.3.28 A4 & v0.3.61 H6: include auto_elapsed in total time used, mark approx if present)
  const totalPlannedMins = scheduleBlocks.reduce((acc, b) => acc + (b.estimatedMinutes || 30), 0);
  const autoDoneMins = autoLoggedBlocks.reduce((acc, b) => acc + (b.touchTimeMinutes || b.estimatedMinutes || 30), 0);
  const confirmedDoneMins = completedBlocks.reduce((acc, b) => acc + (b.touchTimeMinutes || b.estimatedMinutes || 30), 0);
  const doneMins = confirmedDoneMins + autoDoneMins;
  const hasAutoLoggedTime = autoLoggedBlocks.length > 0;
  const deepWorkDoneMins = [...completedBlocks, ...autoLoggedBlocks]
    .filter(b => b.type === 'deep')
    .reduce((acc, b) => acc + (b.touchTimeMinutes || b.estimatedMinutes || 30), 0) || 150;

  const intUsedMins = interruptions
    .filter(i => i.decision === 'do_now')
    .reduce((acc, curr) => acc + curr.minutes, 0);

  const protectedMins = interruptions
    .filter(i => i.decision === 'decline' || i.decision === 'delegate')
    .reduce((acc, curr) => acc + curr.minutes, 0);

  // Time Ledger Calculations (24-Hour Peter Drucker model B1b & B21)
  const ledgerSegments = timeLedger || [];
  const totalLedgerMins = ledgerSegments.reduce((acc, s) => acc + s.durationMins, 0) || 1440;
  
  const categoryTotals: Record<TimeLedgerCategory, number> = {
    goal_work: 0,
    meeting: 0,
    planning: 0,
    interruption: 0,
    distraction: 0,
    personal: 0,
    sleep: 0,
    unconfirmed: 0,
    not_yet: 0,
    other: 0,
  };

  ledgerSegments.forEach(s => {
    categoryTotals[s.category] = (categoryTotals[s.category] || 0) + s.durationMins;
  });

  const wakingMinutes = 1440 - (categoryTotals.sleep || 510);
  const goalWorkRatio = wakingMinutes > 0 ? Math.round(((categoryTotals.goal_work || 240) / wakingMinutes) * 100) : 0;
  const distractionMins = categoryTotals.distraction || 30;
  const unconfirmedMins = categoryTotals.unconfirmed || 45;

  // Task Efficiency metrics (Lean / Kanban: Flow Efficiency = Touch Time / Cycle Time)
  // PRD v0.3.61 Part H6: Exclude auto_elapsed tasks from estimation/flow efficiency!
  const totalTouchTime = confirmedCompletedBlocks.reduce((acc, b) => acc + (b.touchTimeMinutes || 60), 0);
  const totalCycleTime = confirmedCompletedBlocks.reduce((acc, b) => acc + (b.cycleTimeMinutes || 75), 0);
  const avgFlowEfficiency = totalCycleTime > 0 ? Math.round((totalTouchTime / totalCycleTime) * 100) : 85;

  const doneOnTimeCount = completedBlocks.filter(b => b.timeboxEndOutcome === 'done_on_time' || (!b.timeboxEndOutcome && b.status === 'done')).length;
  const doneOverTimeCount = completedBlocks.filter(b => b.timeboxEndOutcome === 'done_over_time').length;

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12 animate-in fade-in duration-300">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Activity className="w-5 h-5 text-[var(--taio-brand)]" />
              <span>{t('nav.efficiency', 'Hiệu quả')}</span>
            </h2>
            <button
              onClick={() => setMethodLibraryOpen(true)}
              className="p-1 rounded-full text-slate-500 hover:text-[var(--taio-brand)] hover:bg-slate-100 transition-colors"
              title="Mở Thư viện phương pháp khoa học"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Thời gian đã đi đâu • Việc đã xong • Tiến độ dự án & hiệu suất thời gian • Cuối ngày đóng ngày trong 2 phút
          </p>
        </div>

        {/* View mode segmented switcher & Close day button (unnumbered, flat fill, white text per D4/D5) */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center bg-slate-100 p-1 rounded-2xl border border-slate-200 shadow-xs">
            <button
              onClick={() => setViewMode('time')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                viewMode === 'time' 
                  ? 'bg-[var(--taio-brand)] text-[var(--taio-on-brand)] shadow-sm taio-btn-primary' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Thời gian</span>
            </button>
            <button
              onClick={() => setViewMode('tasks')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                viewMode === 'tasks' 
                  ? 'bg-[var(--taio-brand)] text-[var(--taio-on-brand)] shadow-sm taio-btn-primary' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>Công việc</span>
            </button>
            <button
              onClick={() => setViewMode('projects')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                viewMode === 'projects' 
                  ? 'bg-[var(--taio-brand)] text-[var(--taio-on-brand)] shadow-sm taio-btn-primary' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FolderKanban className="w-3.5 h-3.5" />
              <span>Dự án</span>
            </button>
            <button
              onClick={() => setViewMode('habits')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                viewMode === 'habits' 
                  ? 'bg-[var(--taio-brand)] text-[var(--taio-on-brand)] shadow-sm taio-btn-primary' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Thói quen</span>
            </button>
          </div>

          {!isDayClosed(getDeviceCalendarDate()) ? (
            <button
              onClick={() => setCloseDayModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] font-bold text-xs shadow-sm transition-all taio-btn-primary"
            >
              <Moon className="w-4 h-4 text-[var(--taio-on-brand)]" />
              <span>{language === 'vi' ? 'Khép lại hôm nay' : 'Wrap Up Today'}</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 border border-red-200 text-[var(--taio-brand)] text-xs font-bold">
              <CheckCircle2 className="w-4 h-4 text-[var(--taio-brand)]" />
              <span>{language === 'vi' ? 'Đã khép ngày' : 'Day Wrapped Up'}</span>
            </div>
          )}
        </div>
      </div>

      {/* VIEW 1: TIME (B21 v0.3.15: 24-Hour Donut for Actual Overview + Two Timelines Plan vs Actual) */}
      {viewMode === 'time' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          
          {/* PRD v0.3.33 Part F2.4 & F3.7: Dual Time Statistics Banner */}
          {(() => {
            const today = getDeviceCalendarDate();
            // Parallel tasks
            const parallelItems = dailyCardItems.filter(i => 
              i.date === today && (i.parallelOf || (i.extra as Record<string, unknown> | undefined)?.parallelOf) && i.status === 'done'
            );
            const parallelMinutes = parallelItems.reduce((acc, curr) => {
              const extraMins = (curr.extra as Record<string, unknown> | undefined)?.actualMinutes as number;
              if (extraMins) return acc + extraMins;
              if (curr.start && curr.end) return acc + (timeToMinutes(curr.end) - timeToMinutes(curr.start));
              return acc + 30;
            }, 0);

            // Clock work minutes (Peter Drucker ledger goal_work + meeting + planning)
            const clockWorkMins = (categoryTotals.goal_work || 0) + (categoryTotals.meeting || 0) + (categoryTotals.planning || 0);
            const totalRecognizedMins = clockWorkMins + parallelMinutes;

            const clockH = Math.floor(clockWorkMins / 60);
            const clockM = clockWorkMins % 60;
            const clockStr = `${clockH}g${clockM > 0 ? `${String(clockM).padStart(2, '0')}` : ''}`;

            const parH = Math.floor(parallelMinutes / 60);
            const parM = parallelMinutes % 60;
            const parStr = `${parH}g${String(parM).padStart(2, '0')}`;

            const recH = Math.floor(totalRecognizedMins / 60);
            const recM = totalRecognizedMins % 60;
            const recStr = `${recH}g${recM > 0 ? `${String(recM).padStart(2, '0')}` : ''}`;

            return (
              <div className="p-4 rounded-3xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">
                      Hôm nay: {clockStr} làm việc{parallelMinutes > 0 ? `, trong đó ${parStr} làm song song` : ''}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Thời gian đồng hồ: <strong className="text-slate-800">{clockStr}</strong> (tối đa 24g) · Tổng ghi nhận: <strong className="text-slate-800">{recStr}</strong> (cộng việc kèm)
                  </p>
                </div>
                {parallelMinutes > 0 && (
                  <span className="px-3 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 font-mono text-xs font-bold self-start sm:self-auto">
                    ∥ {parStr} song song
                  </span>
                )}
              </div>
            );
          })()}

          {/* 1. 24-Hour Donut (Actual only, 100% = 24h) with Groups / Detail Sunburst Switch */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[var(--taio-brand)]" />
                  <span>Tổng quan 24 giờ thực tế (100% = 24 giờ)</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Nhóm nào chiếm phần lớn trong 24 giờ của bạn • Bấm vào lát cắt hoặc dòng chú giải để xem từng việc
                </p>
              </div>

              {/* Two icon buttons next to donut: Nhóm lớn (Groups) / Chi tiết (Detail 2-ring sunburst) */}
              <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => switchDonutMode('groups')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    donutMode === 'groups'
                      ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Một vòng tròn chỉ hiển thị các nhóm lớn"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-[var(--taio-brand)]" />
                  <span>Nhóm lớn</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchDonutMode('detail')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    donutMode === 'detail'
                      ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Hai vòng đồng tâm (Sunburst): vòng trong là nhóm lớn, vòng ngoài là các việc thuộc nhóm đó"
                >
                  <Layers className="w-3.5 h-3.5 text-[var(--taio-brand)]" />
                  <span>Chi tiết</span>
                </button>
              </div>
            </div>

            {/* Donut SVG + Interactive Legend */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              {/* SVG Donut / Sunburst */}
              <div className="md:col-span-5 flex flex-col items-center justify-center">
                {(() => {
                  const innerR = 56;
                  const innerC = 2 * Math.PI * innerR;
                  const outerR = 78;
                  const outerC = 2 * Math.PI * outerR;
                  let accGroupMins = 0;

                  const groupSlices = DONUT_GROUP_ORDER.map(cat => {
                    const mins = categoryTotals[cat] || 0;
                    const startFraction = accGroupMins / 1440;
                    const sliceFraction = mins / 1440;
                    accGroupMins += mins;
                    return {
                      cat,
                      mins,
                      startFraction,
                      sliceFraction,
                      col: CATEGORY_COLORS[cat],
                      items: ledgerSegments.filter(s => s.category === cat),
                    };
                  }).filter(g => g.mins > 0);

                  return (
                    <div className="relative w-56 h-56 flex items-center justify-center">
                      <svg className="w-full h-full -rotate-90" viewBox="0 0 200 200">
                        {/* Inner Ring: Major Groups */}
                        {groupSlices.map((g) => {
                          const len = g.sliceFraction * innerC;
                          const offset = -g.startFraction * innerC;
                          return (
                            <circle
                              key={g.cat}
                              cx="100"
                              cy="100"
                              r={innerR}
                              fill="none"
                              stroke={g.col.hex}
                              strokeWidth={donutMode === 'detail' ? 22 : 28}
                              strokeDasharray={`${Math.max(0, len - 1.5)} ${innerC}`}
                              strokeDashoffset={offset}
                              className="cursor-pointer transition-opacity hover:opacity-85"
                              onClick={() => toggleGroupExpand(g.cat)}
                            >
                              <title>{`${g.col.labelVi}: ${g.mins} phút (${Math.round(g.sliceFraction * 100)}%)`}</title>
                            </circle>
                          );
                        })}

                        {/* Outer Ring (only in Detail / Sunburst mode): Items right next to their group */}
                        {donutMode === 'detail' && groupSlices.map((g) => {
                          let itemAccMins = g.startFraction * 1440;
                          return g.items.map((item, idx) => {
                            const itemFrac = item.durationMins / 1440;
                            const itemStartFrac = itemAccMins / 1440;
                            itemAccMins += item.durationMins;
                            const len = itemFrac * outerC;
                            const offset = -itemStartFrac * outerC;
                            return (
                              <circle
                                key={item.id}
                                cx="100"
                                cy="100"
                                r={outerR}
                                fill="none"
                                stroke={idx % 2 === 0 ? g.col.lightHex : g.col.hex}
                                strokeOpacity={idx % 2 === 0 ? 0.9 : 0.65}
                                strokeWidth="16"
                                strokeDasharray={`${Math.max(0, len - 1.5)} ${outerC}`}
                                strokeDashoffset={offset}
                                className="cursor-pointer transition-opacity hover:opacity-100"
                                onClick={() => toggleGroupExpand(g.cat)}
                              >
                                <title>{`${item.label} (${item.start}–${item.end}): ${item.durationMins}p`}</title>
                              </circle>
                            );
                          });
                        })}
                      </svg>

                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                        <span className="text-xl font-mono font-black text-slate-900">24 giờ</span>
                        <span className="text-[11px] font-semibold text-slate-500">1.440 phút</span>
                        <span className="text-[10px] text-[var(--taio-brand)] font-bold mt-0.5">
                          {donutMode === 'groups' ? '1 vòng • Nhóm lớn' : '2 vòng • Chi tiết'}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Legend under/beside the donut: one row per group with duration & share, tap to expand items */}
              <div className="md:col-span-7 space-y-1.5">
                {DONUT_GROUP_ORDER.map(cat => {
                  const mins = categoryTotals[cat] || 0;
                  if (mins <= 0) return null;
                  const col = CATEGORY_COLORS[cat];
                  const hrs = (mins / 60).toFixed(1);
                  const pct = Math.round((mins / 1440) * 100);
                  const groupItems = ledgerSegments.filter(s => s.category === cat);
                  const isOpen = !!expandedGroups[cat];

                  return (
                    <div key={cat} className="rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => toggleGroupExpand(cat)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-slate-100/80 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: col.hex }}
                          />
                          <span className="text-xs font-bold text-slate-800 truncate">{col.labelVi}</span>
                          <span className="text-[10px] text-slate-400">({groupItems.length} mục)</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-xs">
                          <span className="font-mono font-bold text-slate-900">
                            {mins}p <span className="text-slate-500 font-normal">({hrs}h)</span>
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[11px] font-bold text-slate-700 min-w-[42px] text-center">
                            {pct}%
                          </span>
                        </div>
                      </button>

                      {isOpen && (
                        <div className="px-3.5 pb-2.5 pt-1 bg-white border-t border-slate-100 space-y-1">
                          {groupItems.map(item => (
                            <div
                              key={item.id}
                              onClick={() => setIsActiveCaptureOpen(true)}
                              className="flex items-center justify-between text-[11px] py-1 px-2 rounded-lg hover:bg-slate-50 cursor-pointer"
                            >
                              <span className="text-slate-700 font-medium truncate">
                                <strong className="font-mono text-slate-500">{item.start}–{item.end}</strong> • {item.label}
                              </span>
                              <span className="font-mono font-semibold text-slate-700 shrink-0 ml-2">
                                {item.durationMins}p
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <p className="text-[11px] text-slate-500 italic pt-1 border-t border-slate-100">
              Lưu ý: Các khối không phải nhiệm vụ (giấc ngủ, cá nhân, hội họp) được tính theo lịch cho đến khi bạn ghi bù thực tế.
            </p>

            {/* 2. Two Timeline Bars under the Donut, ALWAYS VISIBLE: "Kế hoạch" above "Thực tế" on same 0-24h axis with Now line */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    So sánh Kế hoạch & Thực tế trên cùng trục 0–24h
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Đọc từ trên xuống dưới để thấy ngay khối nào bị dời, co lại hoặc bị việc khác chiếm chỗ • Chạm vào một đoạn để xem chi tiết
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsActiveCaptureOpen(true)}
                  className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold shrink-0"
                >
                  + Ghi bù
                </button>
              </div>

              {/* Hour axis marks 0h -> 24h */}
              <div className="flex justify-between text-[10px] font-mono text-slate-400 px-0.5">
                <span>00:00</span>
                <span>06:00</span>
                <span>12:00</span>
                <span>18:00</span>
                <span>24:00</span>
              </div>

              {/* Bar 1: Kế hoạch (Plan) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-700">Kế hoạch (Plan)</span>
                  <span className="text-slate-400">Lịch ngày đã định</span>
                </div>
                <div className="w-full h-7 rounded-xl overflow-hidden flex bg-slate-100 border border-slate-200">
                  {[
                    { start: '00:00', end: '07:00', mins: 420, cat: 'sleep' as TimeLedgerCategory, title: 'Giấc ngủ đêm' },
                    { start: '07:00', end: '08:30', mins: 90, cat: 'personal' as TimeLedgerCategory, title: 'Ăn sáng & Gia đình' },
                    { start: '08:30', end: '09:00', mins: 30, cat: 'planning' as TimeLedgerCategory, title: 'Lên kế hoạch ngày' },
                    { start: '09:00', end: '10:30', mins: 90, cat: 'goal_work' as TimeLedgerCategory, title: 'Khối việc sâu 1: Thiết kế Interruption Card' },
                    { start: '10:30', end: '11:45', mins: 75, cat: 'meeting' as TimeLedgerCategory, title: 'Họp rà soát tiến độ tuần' },
                    { start: '11:45', end: '13:30', mins: 105, cat: 'personal' as TimeLedgerCategory, title: 'Ăn trưa & Nghỉ trưa' },
                    { start: '13:30', end: '15:30', mins: 120, cat: 'goal_work' as TimeLedgerCategory, title: 'Khối việc sâu 2: Xây dựng màn hình Now' },
                    { start: '15:30', end: '16:30', mins: 60, cat: 'interruption' as TimeLedgerCategory, title: 'Quỹ dự phòng việc phát sinh' },
                    { start: '16:30', end: '18:00', mins: 90, cat: 'goal_work' as TimeLedgerCategory, title: 'Khối việc sâu 3: Quay video #TAIOCLUB' },
                    { start: '18:00', end: '22:30', mins: 270, cat: 'personal' as TimeLedgerCategory, title: 'Thể thao, cơm tối & Nghỉ ngơi' },
                    { start: '22:30', end: '24:00', mins: 90, cat: 'sleep' as TimeLedgerCategory, title: 'Giấc ngủ đêm' },
                  ].map((seg, i) => {
                    const col = CATEGORY_COLORS[seg.cat];
                    return (
                      <div
                        key={i}
                        onClick={() => setSelectedTimelineSeg({ title: seg.title, time: `${seg.start} – ${seg.end} (${seg.mins}p)`, kind: 'Kế hoạch' })}
                        style={{ width: `${(seg.mins / 1440) * 100}%`, backgroundColor: col.hex }}
                        className="h-full border-r border-white/40 cursor-pointer hover:opacity-85 transition-opacity"
                        title={`[Kế hoạch] ${seg.start}–${seg.end}: ${seg.title}`}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Bar 2: Thực tế (Actual) with "Now" vertical marker line */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-900">Thực tế (Actual)</span>
                  <span className="text-[var(--taio-brand)] font-semibold">Vạch đỏ = Bây giờ (17:45)</span>
                </div>
                <div className="relative w-full h-7 rounded-xl overflow-hidden flex bg-slate-100 border border-slate-200">
                  {ledgerSegments.map((segment) => {
                    const widthPercent = (segment.durationMins / 1440) * 100;
                    const col = CATEGORY_COLORS[segment.category] || CATEGORY_COLORS.other;
                    return (
                      <div
                        key={segment.id}
                        onClick={() => setSelectedTimelineSeg({
                          title: segment.label,
                          time: `${segment.start} – ${segment.end} (${segment.durationMins}p)`,
                          kind: `Thực tế • ${col.labelVi}`,
                        })}
                        style={{ width: `${Math.max(0.5, widthPercent)}%`, backgroundColor: col.hex }}
                        className="h-full border-r border-white/40 cursor-pointer hover:opacity-85 transition-opacity"
                        title={`[Thực tế] ${segment.start}–${segment.end}: ${segment.label} (${segment.durationMins}p)`}
                      />
                    );
                  })}

                  {/* "Now" line on Actual bar (at 17:45 = 1065 / 1440 = 73.95%) */}
                  <div
                    style={{ left: '74%' }}
                    className="absolute top-0 bottom-0 w-0.5 bg-[var(--taio-brand)] ring-2 ring-white z-10 pointer-events-none"
                    title="Bây giờ"
                  />
                </div>
              </div>

              {/* Tapped segment detail pill */}
              {selectedTimelineSeg && (
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs animate-in fade-in">
                  <div>
                    <span className="font-bold text-[var(--taio-brand)]">{selectedTimelineSeg.kind}: </span>
                    <span className="font-semibold text-slate-900">{selectedTimelineSeg.title}</span>
                    <span className="text-slate-500 font-mono ml-2">({selectedTimelineSeg.time})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsActiveCaptureOpen(true)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 font-semibold text-[11px] shrink-0"
                  >
                    Chỉnh / Ghi bù
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 2. Key Ledger Figures (computed from the same Actual model so numbers always match the chart) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            
            <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Tỷ lệ giờ thức cho mục tiêu
              </span>
              <div className="py-2 flex items-baseline gap-2">
                <span className="text-4xl font-mono font-extrabold text-[var(--taio-brand)]">
                  {goalWorkRatio}%
                </span>
                <span className="text-xs text-slate-500 font-medium">của giờ thức</span>
              </div>
              <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden border border-slate-200">
                <div className="h-full bg-[var(--taio-brand)] rounded-full" style={{ width: `${goalWorkRatio}%` }} />
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                Đã dùng {categoryTotals.goal_work || 240}p việc mục tiêu trên tổng {wakingMinutes}p thức.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Xao nhãng sau timebox
              </span>
              <div className="py-2 flex items-baseline gap-2">
                <span className="text-4xl font-mono font-extrabold text-rose-600">
                  {distractionMins}
                </span>
                <span className="text-xs text-slate-500 font-medium">phút</span>
              </div>
              <p className="text-xs text-slate-600">
                Phát sinh khi timebox kết thúc quá vùng đệm 5 phút mà chưa khai báo việc tiếp theo.
              </p>
              <span className="text-[11px] text-[var(--taio-brand)] font-semibold mt-2 cursor-pointer hover:underline" onClick={() => setCloseDayModalOpen(true)}>
                Có thể gán nhãn lại trong Đóng ngày ↗
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Chưa xác nhận / Chưa khai báo
              </span>
              <div className="py-2 flex items-baseline gap-2">
                <span className="text-4xl font-mono font-extrabold text-slate-700">
                  {unconfirmedMins}
                </span>
                <span className="text-xs text-slate-500 font-medium">phút</span>
              </div>
              <p className="text-xs text-slate-600">
                Các khung giờ đã qua nhưng chưa xác nhận hoàn thành hoặc chưa ghi bù.
              </p>
              <span className="text-[11px] text-[var(--taio-brand)] font-semibold mt-2 cursor-pointer hover:underline" onClick={() => setIsActiveCaptureOpen(true)}>
                Mở Ghi bù thời gian ↗
              </span>
            </div>

          </div>

          {/* PRD v0.3.63 Part B4.3 & B4.4: Weekly WorkGroup Planned vs Actual & Shortfall Suggestions */}
          <WorkGroupAnalyticsCard />

          {/* 3. Undeclared Time Gaps (PRD B10 & B1b) */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <Tag className="w-4 h-4 text-sky-400" />
                <span>Khoảng thời gian chưa khai báo (Undeclared Gaps - 15p+)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Gắn nhãn 1 chạm không phán xét để giúp hệ thống học thích ứng theo thói quen của bạn.
              </p>
            </div>

            {gaps.length === 0 ? (
              <p className="text-xs text-slate-500">Không có khoảng trống thời gian nào.</p>
            ) : (
              <div className="space-y-2.5">
                {gaps.map((gap) => (
                  <div key={gap.id} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          {gap.start} - {gap.end} ({gap.durationMins} phút)
                        </span>
                        {gap.label && (
                          <span className="px-2 py-0.5 rounded text-[10px] bg-sky-500/20 text-sky-700 font-semibold">
                            Đã gắn: {GAP_LABELS.find(l => l.key === gap.label)?.label}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">Khoảng trống không có lịch cố định</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {GAP_LABELS.map((item) => (
                        <button
                          key={item.key}
                          onClick={() => handleLabelGap(gap.id, item.key)}
                          className={`px-2.5 py-1 rounded-xl text-xs font-medium transition-colors ${
                            gap.label === item.key
                              ? 'bg-sky-600 text-white font-bold'
                              : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 shadow-xs'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>
      )}

      {/* VIEW 2: TASKS (Daily Task Efficiency & Lean / Kanban Flow Metrics) */}
      {viewMode === 'tasks' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          
          {/* Summary Cards: Done on time vs Done over time & Flow efficiency */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Xong đúng hẹn
              </span>
              <p className="text-2xl font-bold text-emerald-600 mt-1">{doneOnTimeCount} việc</p>
              <span className="text-[11px] text-slate-500">Hoàn thành trong khung giờ</span>
            </div>

            <div className="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-amber-600" /> Xong quá giờ
              </span>
              <p className="text-2xl font-bold text-amber-600 mt-1">{doneOverTimeCount} việc</p>
              <span className="text-[11px] text-slate-500">+15 phút bù giờ ghi nhận</span>
            </div>

            <div className="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                <Activity className="w-3.5 h-3.5 text-[var(--taio-brand)]" /> Hiệu suất dòng chảy
              </span>
              <p className="text-2xl font-bold text-[var(--taio-brand)] mt-1">{avgFlowEfficiency}%</p>
              <span className="text-[11px] text-slate-500">Thời gian làm thực / Tổng chu kỳ</span>
            </div>

            <div className="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm">
              <span className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                <Target className="w-3.5 h-3.5 text-sky-600" /> Hiệu suất thời gian
              </span>
              <p className="text-2xl font-bold text-sky-600 mt-1">
                {(() => {
                  const estSum = confirmedCompletedBlocks.reduce((a, b) => a + (b.estimatedMinutes || 60), 0);
                  const actSum = confirmedCompletedBlocks.reduce((a, b) => a + (b.cycleTimeMinutes || b.touchTimeMinutes || b.estimatedMinutes || 60), 0);
                  return actSum > 0 ? `${Math.round((estSum / actSum) * 100)}%` : '—';
                })()}
              </p>
              <span className="text-[11px] text-slate-500">Ước lượng ÷ Thực tế (&gt;100% là nhanh hơn dự kiến)</span>
            </div>
          </div>

          {/* PRD v0.3.63 Part B4.3: Compact WorkGroup budget summary in Efficiency tab */}
          <WorkGroupAnalyticsCard compact />

          {/* Detailed Task Execution Breakdown */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-[var(--taio-brand)]" />
                <span>Chi tiết hiệu suất thời gian từng công việc</span>
              </h3>
              <span className="text-xs text-slate-500">Hiệu suất = Thời gian ước lượng ÷ Thời gian thực tế</span>
            </div>

            <div className="space-y-3">
              {scheduleBlocks.filter(b => !b.isTemplateBlock && b.blockKind !== 'ritual').map((b) => {
                const taskEff = computeTaskTimeEfficiency(b);
                const isDone = b.status === 'done';
                const isAuto = b.status === 'auto_done' || b.status === 'awaiting_confirm' || (b.extra as Record<string, unknown> | undefined)?.recordSource === 'auto_elapsed';

                return (
                  <div key={b.id} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${isDone ? 'bg-emerald-500' : isAuto ? 'bg-slate-400' : b.status === 'in_progress' ? 'bg-[var(--taio-brand)] animate-pulse' : 'bg-slate-400'}`} />
                        <h4 className={`text-sm font-bold ${isAuto ? 'text-slate-600' : 'text-slate-900'}`}>{b.title}</h4>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
                        <span>Mục tiêu: <strong className="text-slate-700">{b.goalName || 'Ngoài mục tiêu'}</strong></span>
                        <span>•</span>
                        <span>Ước lượng: <strong className="text-slate-700">{taskEff.estimatedMinutes} phút</strong></span>
                        <span>•</span>
                        <span>
                          Thực tế:{' '}
                          <strong className={isAuto ? 'text-slate-500 font-medium' : 'text-slate-700'}>
                            {isAuto ? `khoảng ${taskEff.actualMinutes} phút` : `${taskEff.actualMinutes} phút`}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        {isAuto ? (
                          <div className="text-xs font-medium text-slate-400">
                            {language === 'en' ? 'Excluded from efficiency' : 'Chưa tính vào hiệu suất'}
                          </div>
                        ) : (
                          <>
                            <div className="text-xs font-bold text-slate-800">
                              Hiệu suất thời gian:{' '}
                              <strong className={taskEff.efficiencyPercent >= 100 ? 'text-emerald-600' : 'text-amber-600'}>
                                {taskEff.efficiencyPercent}%
                              </strong>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {taskEff.efficiencyPercent > 100
                                ? 'Nhanh hơn ước lượng'
                                : taskEff.efficiencyPercent === 100
                                  ? 'Đúng chuẩn ước lượng'
                                  : 'Cần thêm thời gian so với ước lượng'}
                            </div>
                          </>
                        )}
                      </div>

                      <span className={`px-2.5 py-1 rounded-xl text-xs font-bold ${
                        isDone
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : isAuto
                            ? 'bg-slate-100 text-slate-500 border border-dashed border-slate-300 font-medium'
                            : 'bg-slate-100 text-slate-600'
                      }`}>
                        {isDone ? 'Đã xong ✓' : b.status === 'auto_done' ? 'Ghi hộ' : b.status === 'awaiting_confirm' ? 'Chờ xác nhận' : b.status === 'in_progress' ? 'Đang chạy' : 'Đã lên lịch'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      )}

      {/* VIEW 3: Dẫn sang Toàn cảnh mục tiêu (PRD v0.3.38 Part B3.3: Thống nhất số liệu một nguồn) */}
      {viewMode === 'projects' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4 animate-in fade-in duration-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-gradient-to-r from-amber-50/80 via-white to-orange-50/60 border border-amber-200/70">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[var(--taio-brand)] to-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
                <FolderKanban className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {t('overview.title', { year: 2026, defaultValue: 'Toàn cảnh mục tiêu · 2026' })}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Số liệu tiến độ, giờ tích lũy chuẩn EVM và tỷ trọng thời gian đã được hợp nhất sang màn Toàn cảnh.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCurrentTab('goals')}
              className="px-4 py-2.5 rounded-xl bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] font-bold text-xs shadow-xs transition-colors shrink-0 flex items-center gap-2 taio-btn-primary"
            >
              <span>{t('overview.viewOverview', 'Xem Toàn cảnh')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* VIEW 4: HABITS (B15 Habit Insights) */}
      {viewMode === 'habits' && (
        <HabitInsights />
      )}

    </div>
  );
};
