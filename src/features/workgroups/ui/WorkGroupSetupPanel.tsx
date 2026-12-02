'use client';

import React, { useState } from 'react';
import { useApp } from '@/context/AppContext';
import { useT } from '@/i18n/useT';
import {
  WORKGROUP_PRESETS,
  computeReservePercent,
  getRecommendedPresetForProfile,
  suggestGroupIdFromWorkArea,
  type WorkGroupPresetId,
} from '../model/workGroup';
import {
  Layers,
  Megaphone,
  BookOpen,
  Heart,
  Home,
  Users,
  Plus,
  GripVertical,
  ShieldCheck,
  Target,
} from 'lucide-react';

const ICON_MAP: Record<string, React.FC<{ className?: string; style?: React.CSSProperties }>> = {
  Layers,
  Megaphone,
  BookOpen,
  Heart,
  Home,
  Users,
};

const GROUP_COLOR_OPTIONS = ['#2563EB', '#E11D2E', '#7C3AED', '#059669', '#D97706', '#0891B2', '#475569'];

export interface WorkGroupSetupPanelProps {
  compact?: boolean;
}

export const WorkGroupSetupPanel: React.FC<WorkGroupSetupPanelProps> = ({ compact = false }) => {
  const { t } = useT();
  const {
    profile,
    goals,
    updateGoal,
    workGroups,
    weeklyBudgetHours,
    setWeeklyBudgetHours,
    updateWorkGroupPercent,
    updateWorkGroupMeta,
    applyWorkGroupPreset,
    addCustomWorkGroup,
    showToast,
  } = useApp();

  const activeGroups = workGroups.filter(g => !g.archived).sort((a, b) => (a.order || 0) - (b.order || 0));
  const reservePercent = computeReservePercent(activeGroups);
  const recommendedPreset = getRecommendedPresetForProfile(profile?.type);

  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState(GROUP_COLOR_OPTIONS[0]);
  const [draggedGoalId, setDraggedGoalId] = useState<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null);

  const handleAddGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    addCustomWorkGroup(newGroupName.trim(), newGroupColor, 'Layers');
    setNewGroupName('');
    showToast(t('goals:workgroups.groupAddedToast', 'Đã thêm nhóm việc mới'));
  };

  const handleAssignGoalToGroup = (goalId: string, groupId: string | undefined) => {
    const g = goals.find(item => item.id === goalId);
    if (!g) return;
    updateGoal(goalId, { groupId });
    const grp = activeGroups.find(gr => gr.id === groupId);
    showToast(
      grp
        ? t('goals:workgroups.goalAssignedToast', {
            goal: g.name,
            group: grp.name,
            defaultValue: `Đã gắn "${g.name}" vào nhóm ${grp.name}`,
          })
        : t('goals:workgroups.goalUnassignedToast', {
            goal: g.name,
            defaultValue: `Đã bỏ gắn nhóm cho "${g.name}"`,
          })
    );
  };

  return (
    <div className={`space-y-4 ${compact ? '' : 'bg-white border border-slate-200 rounded-3xl p-5 shadow-xs'}`}>
      {/* Header & Weekly Hours Budget */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900">
            {t('goals:workgroups.setupTitle', 'Nhóm việc & Ngân sách thời gian')}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {t('goals:workgroups.setupDesc', 'Phân bổ tỷ trọng thời gian mỗi tuần cho từng nhóm việc; phần còn lại là Dự phòng phát sinh (tổng luôn là 100%).')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs">
          <span className="text-slate-600">{t('goals:workgroups.weeklyBudgetLabel', 'Quỹ giờ/tuần:')}</span>
          <input
            type="number"
            min={5}
            max={120}
            value={weeklyBudgetHours}
            onChange={(e) => setWeeklyBudgetHours(Number(e.target.value) || 50)}
            className="w-14 px-1.5 py-0.5 rounded-lg border border-slate-300 bg-white text-center font-semibold text-slate-900 tabular-nums"
          />
          <span className="text-slate-500">{t('goals:workgroups.hoursUnit', 'giờ')}</span>
        </div>
      </div>

      {/* Presets Row */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-500">{t('goals:workgroups.presetsLabel', 'Mẫu nhanh:')}</span>
        {(['product_focus', 'balanced', 'custom'] as WorkGroupPresetId[]).map(pid => {
          const p = WORKGROUP_PRESETS[pid];
          const isRec = pid === recommendedPreset;
          return (
            <button
              key={pid}
              type="button"
              onClick={() => {
                applyWorkGroupPreset(pid);
                showToast(t('goals:workgroups.presetAppliedToast', { name: t(p.labelKey, p.defaultLabelVi), defaultValue: `Đã áp dụng mẫu "${p.defaultLabelVi}"` }));
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <span>{t(p.labelKey, p.defaultLabelVi)}</span>
              {isRec && (
                <span className="px-1.5 py-0.5 rounded-md bg-[var(--taio-brand-soft)] text-[var(--taio-brand)] text-[10px]">
                  {t('goals:workgroups.recommendedBadge', 'Gợi ý')}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Sliders per WorkGroup */}
      <div className="space-y-2.5">
        {activeGroups.map(grp => {
          const IconComp = ICON_MAP[grp.icon] || Layers;
          const weeklyHrs = Math.round(((weeklyBudgetHours * grp.targetPercent) / 100) * 10) / 10;
          const isDropTarget = dragOverGroupId === grp.id;

          return (
            <div
              key={grp.id}
              onDragOver={e => {
                e.preventDefault();
                setDragOverGroupId(grp.id);
              }}
              onDragLeave={() => {
                if (dragOverGroupId === grp.id) setDragOverGroupId(null);
              }}
              onDrop={e => {
                e.preventDefault();
                setDragOverGroupId(null);
                const gId = draggedGoalId || e.dataTransfer.getData('text/plain');
                if (gId) {
                  handleAssignGoalToGroup(gId, grp.id);
                  setDraggedGoalId(null);
                }
              }}
              className={`p-3 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center gap-2.5 ${
                isDropTarget
                  ? 'border-[var(--taio-brand)] bg-amber-50/60 ring-1 ring-[var(--taio-brand)]'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 sm:w-56 shrink-0">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: grp.color }} />
                <IconComp className="w-4 h-4 shrink-0 text-slate-600" />
                {compact ? (
                  <span className="text-xs font-semibold text-slate-800 truncate">{grp.name}</span>
                ) : (
                  <input
                    type="text"
                    value={grp.name}
                    onChange={e => updateWorkGroupMeta(grp.id, { name: e.target.value })}
                    className="flex-1 min-w-0 bg-transparent border-b border-transparent focus:border-slate-300 outline-none text-xs font-semibold text-slate-900 py-0.5"
                  />
                )}
              </div>

              <div className="flex-1 flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={80}
                  step={5}
                  value={grp.targetPercent}
                  onChange={e => updateWorkGroupPercent(grp.id, Number(e.target.value))}
                  className="flex-1 accent-[var(--taio-brand)] cursor-pointer"
                />
                <div className="flex items-center gap-2 shrink-0 w-28 justify-end text-xs tabular-nums">
                  <span className="font-semibold text-slate-900">{grp.targetPercent}%</span>
                  <span className="text-slate-500">· {weeklyHrs}{t('goals:workgroups.hShort', 'g')}</span>
                </div>
              </div>
            </div>
          );
        })}

        {/* Reserve ("Dự phòng phát sinh") + Total 100% row */}
        <div className="p-3 rounded-2xl border border-dashed border-slate-300 bg-white flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-slate-700">
            <ShieldCheck className="w-4 h-4 text-slate-500" />
            <span>{t('goals:workgroups.reserveLabel', 'Dự phòng phát sinh')}</span>
          </div>
          <div className="flex items-center gap-3 tabular-nums">
            <span className="text-slate-600">
              {reservePercent}% · {Math.round(((weeklyBudgetHours * reservePercent) / 100) * 10) / 10}{t('goals:workgroups.hShort', 'g')}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
              {t('goals:workgroups.totalLabel', 'Tổng')}: {Math.round((100) * 10) / 10}%
            </span>
          </div>
        </div>
      </div>

      {/* Add Custom Group + Goal Assignment Matrix */}
      {!compact && (
        <>
          <form onSubmit={handleAddGroup} className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <input
              type="text"
              value={newGroupName}
              onChange={e => setNewGroupName(e.target.value)}
              placeholder={t('goals:workgroups.newGroupPlaceholder', 'Tên nhóm mới (VD: Tài chính – Pháp lý)...')}
              className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-900 outline-none focus:border-[var(--taio-brand)]"
            />
            <div className="flex items-center gap-1">
              {GROUP_COLOR_OPTIONS.map(hex => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setNewGroupColor(hex)}
                  className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                    newGroupColor === hex ? 'scale-110 ring-2 ring-slate-400' : 'border-white'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <button
              type="submit"
              disabled={!newGroupName.trim()}
              className="px-3 py-1.5 rounded-xl bg-[var(--taio-brand)] text-[var(--taio-on-brand)] font-semibold flex items-center gap-1 disabled:opacity-40 cursor-pointer taio-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('goals:workgroups.addGroupBtn', 'Thêm nhóm')}</span>
            </button>
          </form>

          {/* Drag-and-drop OR dropdown Goal -> WorkGroup mapping */}
          {goals.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-slate-500" />
                  <span>{t('goals:workgroups.assignGoalsTitle', 'Gắn mục tiêu vào nhóm (kéo thẻ lên nhóm ở trên hoặc chọn)')}</span>
                </h4>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {goals.map(goal => {
                  const effectiveGroupId = goal.groupId || suggestGroupIdFromWorkArea(goal.workArea, activeGroups);
                  const assignedGrp = activeGroups.find(gr => gr.id === effectiveGroupId);
                  return (
                    <div
                      key={goal.id}
                      draggable
                      onDragStart={e => {
                        setDraggedGoalId(goal.id);
                        e.dataTransfer.setData('text/plain', goal.id);
                      }}
                      onDragEnd={() => {
                        setDraggedGoalId(null);
                        setDragOverGroupId(null);
                      }}
                      className="p-2.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-2 text-xs hover:border-slate-300 cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: assignedGrp?.color || '#CBD5E1' }}
                        />
                        <span className="truncate text-slate-800" title={goal.name}>{goal.name}</span>
                      </div>
                      <select
                        value={goal.groupId || ''}
                        onChange={e => handleAssignGoalToGroup(goal.id, e.target.value || undefined)}
                        className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] text-slate-700 max-w-[140px]"
                      >
                        <option value="">{t('goals:workgroups.uncategorized', 'Chưa gắn nhóm')}</option>
                        {activeGroups.map(gr => (
                          <option key={gr.id} value={gr.id}>{gr.name}</option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
