'use client';

import React, { useMemo } from 'react';
import { useApp } from '@/context/AppContext';
import { useT } from '@/i18n/useT';
import { getDeviceCalendarDate } from '@/core/clock';
import { findGaps, toMins } from '@/features/sticky/model/timeline';
import {
  budgetVsActual,
  computeFourWeekGroupTrend,
  getCalendarWeekRange,
} from '../model/budgetVsActual';
import { resolveBudgetForDate } from '../model/workGroup';
import { BarChart3, Sparkles, SlidersHorizontal, AlertCircle, Layers } from 'lucide-react';

export interface WorkGroupAnalyticsCardProps {
  compact?: boolean;
}

function formatDeltaHours(delta: number, hUnit: string): string {
  const absStr = String(Math.abs(delta)).replace('.', ',');
  if (delta > 0) return `+${absStr}${hUnit}`;
  if (delta < 0) return `−${absStr}${hUnit}`;
  return `0${hUnit}`;
}

export const WorkGroupAnalyticsCard: React.FC<WorkGroupAnalyticsCardProps> = ({ compact = false }) => {
  const { t } = useT();
  const {
    dailyCardItems,
    goals,
    workGroups,
    weeklyBudgetHours,
    workGroupBudgetHistory,
    updateWorkGroupPercent,
    setSwipePriorityGroupId,
    setIsSwipeModalOpen,
    showToast,
  } = useApp();

  const todayStr = getDeviceCalendarDate();
  const weekRange = useMemo(() => getCalendarWeekRange(todayStr), [todayStr]);
  const activeBudget = useMemo(
    () => resolveBudgetForDate(workGroupBudgetHistory, workGroups, weeklyBudgetHours, weekRange.endDate),
    [workGroupBudgetHistory, workGroups, weeklyBudgetHours, weekRange.endDate]
  );

  const weeklyReport = useMemo(
    () => budgetVsActual(dailyCardItems, workGroups, activeBudget, weekRange, goals),
    [dailyCardItems, workGroups, activeBudget, weekRange, goals]
  );

  const fourWeekTrend = useMemo(
    () => computeFourWeekGroupTrend(dailyCardItems, workGroups, workGroupBudgetHistory, weeklyBudgetHours, todayStr, goals),
    [dailyCardItems, workGroups, workGroupBudgetHistory, weeklyBudgetHours, todayStr, goals]
  );

  const hUnit = t('goals:workgroups.hShort', 'g');
  const maxBarHours = Math.max(
    1,
    ...weeklyReport.rows.map(r => Math.max(r.plannedHours, r.actualHours)),
    weeklyReport.uncategorizedRow.actualHours
  );

  const shortfallGroups = fourWeekTrend.filter(tr => tr.needsAdjustmentSuggestion);

  const handleHabitAdjust = (groupId: string, groupName: string) => {
    setSwipePriorityGroupId(groupId);
    setIsSwipeModalOpen(true);

    // Also suggest an open gap slot today for that group (PRD B4.4)
    const todayTimed = dailyCardItems.filter(i => i.date === todayStr && i.start && i.status !== 'dropped');
    const gapsToday = findGaps(todayTimed, 15).filter(g => toMins(g.end) - toMins(g.start) >= 30);
    if (gapsToday.length > 0) {
      const slot = gapsToday[0];
      showToast(
        t('goals:workgroups.habitSuggestionToast', {
          group: groupName,
          start: slot.start,
          end: slot.end,
          defaultValue: `Ưu tiên thẻ nhóm "${groupName}" trong Quẹt thẻ · Gợi ý khung trống hôm nay: ${slot.start}–${slot.end}`,
        })
      );
    }
  };

  const handlePlanAdjust = (groupId: string, groupName: string, suggestedPercent: number) => {
    updateWorkGroupPercent(groupId, suggestedPercent);
    showToast(
      t('goals:workgroups.planAdjustedToast', {
        group: groupName,
        percent: suggestedPercent,
        defaultValue: `Đã điều chỉnh kế hoạch "${groupName}" về ${suggestedPercent}% từ tuần này (tuần cũ giữ nguyên).`,
      })
    );
  };

  if (compact) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-4 shadow-xs space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-slate-500" />
            <span>{t('goals:workgroups.compactTitle', 'Ngân sách nhóm tuần này')}</span>
          </h4>
          <span className="text-[11px] text-slate-500 tabular-nums">
            {weeklyReport.totalActualHours}{hUnit} / {weeklyReport.budgetHoursTotal}{hUnit}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
          {weeklyReport.rows.map(r => (
            <div key={r.groupId} className="p-2 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: r.color }} />
                <span className="truncate text-[11px] font-semibold text-slate-800">{r.name}</span>
              </div>
              <div className="flex items-center justify-between text-[11px] tabular-nums">
                <span className="text-slate-600">{r.actualHours}{hUnit} / {r.plannedHours}{hUnit}</span>
                <span className={r.deltaHours >= 0 ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
                  {formatDeltaHours(r.deltaHours, hUnit)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-5">
      {/* Header & Hour Source Legend (B4.3: 3 distinct hour colors) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[var(--taio-brand)]" />
            <span>{t('goals:workgroups.weeklyComparisonTitle', 'Đối chiếu ngân sách & thực tế theo nhóm tuần này')}</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {weekRange.startDate} → {weekRange.endDate} · {t('goals:workgroups.totalBudgetedSummary', {
              actual: weeklyReport.totalActualHours,
              budget: weeklyReport.budgetHoursTotal,
              defaultValue: `Thực tế ${weeklyReport.totalActualHours}g / Quỹ ${weeklyReport.budgetHoursTotal}g`,
            })}
          </p>
        </div>

        {/* 3 color legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 shrink-0">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" />
            {t('goals:workgroups.legendMeasured', 'Giờ đo thật')}
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" />
            {t('goals:workgroups.legendLogged', 'Ghi hộ · ghi bù')}
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-400 inline-block" />
            {t('goals:workgroups.legendUnclear', 'Chưa rõ')}
          </span>
        </div>
      </div>

      {/* Paired Planned vs Actual Bars per WorkGroup */}
      <div className="space-y-3.5">
        {weeklyReport.rows.map(row => {
          const planPctWidth = Math.min(100, (row.plannedHours / maxBarHours) * 100);
          const measuredPctWidth = Math.min(100, ((row.measuredMinutes / 60) / maxBarHours) * 100);
          const loggedPctWidth = Math.min(100 - measuredPctWidth, ((row.loggedMinutes / 60) / maxBarHours) * 100);
          const unclearPctWidth = Math.min(100 - measuredPctWidth - loggedPctWidth, ((row.unclearMinutes / 60) / maxBarHours) * 100);

          return (
            <div key={row.groupId} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                  <span className="font-semibold text-slate-800 truncate">{row.name}</span>
                  <span className="text-[11px] text-slate-400">({row.targetPercent}%)</span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                  <span className="text-slate-600 text-[11px]">
                    {t('goals:workgroups.planShort', 'Kế hoạch')}: {row.plannedHours}{hUnit} · {t('goals:workgroups.actualShort', 'Thực tế')}: {row.actualHours}{hUnit}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    row.deltaHours >= 0
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-rose-50 text-rose-700'
                  }`}>
                    {formatDeltaHours(row.deltaHours, hUnit)}
                  </span>
                </div>
              </div>

              {/* Dual Bar: Planned (light track) & Actual (3 color segments) */}
              <div className="space-y-1">
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-slate-300"
                    style={{ width: `${planPctWidth}%` }}
                  />
                </div>
                <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden flex">
                  {measuredPctWidth > 0 && (
                    <div className="h-full bg-blue-600" style={{ width: `${measuredPctWidth}%` }} />
                  )}
                  {loggedPctWidth > 0 && (
                    <div className="h-full bg-amber-400" style={{ width: `${loggedPctWidth}%` }} />
                  )}
                  {unclearPctWidth > 0 && (
                    <div className="h-full bg-slate-400" style={{ width: `${unclearPctWidth}%` }} />
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* Uncategorized blind spot bar (B4.3 & Acceptance 3) */}
        <div className="pt-2 border-t border-slate-100 space-y-1.5">
          <div className="flex items-center justify-between text-xs gap-2">
            <div className="flex items-center gap-2 text-slate-600">
              <span className="w-2.5 h-2.5 rounded-full bg-slate-400 shrink-0" />
              <span className="font-semibold text-slate-700">
                {t('goals:workgroups.uncategorized', 'Chưa gắn nhóm')}
              </span>
            </div>
            <span className="text-[11px] text-slate-600 tabular-nums">
              {weeklyReport.uncategorizedRow.actualHours}{hUnit}
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden flex">
            <div
              className="h-full bg-slate-400 rounded-full"
              style={{ width: `${Math.min(100, (weeklyReport.uncategorizedRow.actualHours / maxBarHours) * 100)}%` }}
            />
          </div>
        </div>
      </div>

      {/* 4-Week Trend Matrix (B4.3) */}
      <div className="pt-3 border-t border-slate-100 space-y-2">
        <h4 className="text-xs font-bold text-slate-700">
          {t('goals:workgroups.fourWeekTrendTitle', 'Xu hướng 4 tuần gần nhất')}
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {fourWeekTrend.map(tr => (
            <div
              key={tr.groupId}
              className={`p-2.5 rounded-2xl border text-xs space-y-1.5 ${
                tr.needsAdjustmentSuggestion
                  ? 'border-amber-200 bg-amber-50/50'
                  : 'border-slate-100 bg-slate-50/60'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: tr.color }} />
                  <span className="font-semibold text-slate-800 truncate">{tr.name}</span>
                </div>
                {tr.needsAdjustmentSuggestion && (
                  <span className="text-[10px] text-amber-700 font-semibold shrink-0">
                    {t('goals:workgroups.twoWeeksUnder', 'Thiếu 2+ tuần')}
                  </span>
                )}
              </div>
              <div className="flex items-end gap-1.5 h-8 pt-1">
                {tr.weeks.map(w => {
                  const pct = w.plannedHours > 0 ? Math.min(100, Math.round((w.actualHours / w.plannedHours) * 100)) : 0;
                  return (
                    <div key={w.weekStart} className="flex-1 flex flex-col items-center gap-0.5" title={`${w.weekStart}: ${w.actualHours}${hUnit} / ${w.plannedHours}${hUnit}`}>
                      <div className="w-full h-5 bg-slate-200/70 rounded-sm overflow-hidden flex items-end">
                        <div
                          className="w-full rounded-sm transition-all"
                          style={{
                            height: `${Math.max(10, pct)}%`,
                            backgroundColor: pct >= 85 ? tr.color : '#F59E0B',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* B4.4 Two-Week Shortfall User-Controlled Suggestions */}
      {shortfallGroups.length > 0 && (
        <div className="space-y-2.5 pt-2">
          {shortfallGroups.map(sg => (
            <div
              key={sg.groupId}
              className="p-3.5 rounded-2xl border border-amber-200 bg-amber-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-bold text-amber-950">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {t('goals:workgroups.shortfallCardTitle', {
                      group: sg.name,
                      defaultValue: `"${sg.name}" thiếu giờ 2 tuần liền`,
                    })}
                  </span>
                </div>
                <p className="text-amber-900/80 pl-5">
                  {t('goals:workgroups.shortfallCardDesc', 'Chọn một hướng điều chỉnh phù hợp — app chỉ thay đổi khi bạn quyết định:')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 pl-5 sm:pl-0">
                <button
                  type="button"
                  onClick={() => handleHabitAdjust(sg.groupId, sg.name)}
                  className="px-3 py-1.5 rounded-xl bg-[var(--taio-brand)] text-[var(--taio-on-brand)] font-semibold flex items-center gap-1 cursor-pointer taio-btn-primary"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('goals:workgroups.adjustHabitBtn', 'Sửa thói quen')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePlanAdjust(sg.groupId, sg.name, sg.suggestedReducedPercent)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-950 hover:bg-amber-100/70 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>
                    {t('goals:workgroups.adjustPlanBtn', {
                      percent: sg.suggestedReducedPercent,
                      defaultValue: `Sửa kế hoạch (${sg.suggestedReducedPercent}%)`,
                    })}
                  </span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
