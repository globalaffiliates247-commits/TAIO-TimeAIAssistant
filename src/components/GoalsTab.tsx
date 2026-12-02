// TAIO Time App — Goals Tab (PRD v0.3.33 Part H: Dossier Folders)
'use client';

import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { Goal, GoalProgressType } from '../types';
import { GoalFolders, WorkAreaType } from '../features/goals/folders';
import { getAreaLabel, getAreaQuestion } from '../features/goals';
import { OverviewScreen } from '../features/overview';
import { QuoteCard } from '../features/goals/quotes/QuoteCard';
import { WorkGroupSetupPanel } from '../features/workgroups/ui/WorkGroupSetupPanel';
import { suggestGroupIdFromWorkArea } from '../features/workgroups';
import { Plus, Target, Sparkles, X, Layers } from 'lucide-react';
import { useT } from '@/i18n/useT';

const PROGRESS_TYPE_OPTIONS: { id: GoalProgressType; label: string; desc: string }[] = [
  {
    id: 'tasks',
    label: 'Hoàn thành các việc',
    desc: 'Số việc đã xong chia cho tổng số việc của mục tiêu (mỗi việc tính là 1 đơn vị)',
  },
  {
    id: 'key_result',
    label: 'Kết quả đo được',
    desc: 'Con số thực tế đạt được chia cho con số mục tiêu (cập nhật 1 chạm)',
  },
  {
    id: 'time_commitment',
    label: 'Có mặt đủ thời gian',
    desc: 'Số giờ đã dành ra chia cho tổng số giờ cam kết (dành cho rèn luyện, thói quen)',
  },
];

export const GoalsTab: React.FC = () => {
  const {
    goals,
    workGroups,
    scheduleBlocks,
    addGoalWithBackplanning,
    openDrilldown,
    deviceLook,
    showToast,
    palette,
    language,
    profile,
    customAreaNames,
  } = useApp();
  const { t } = useT();
  const [goalsSubView, setGoalsSubView] = useState<'folders' | 'workgroups'>('folders');

  const isCool = palette === 'cool' || palette === 'bright-blue' || palette === 'calm-blue';

  const progressTypeOptions: { id: GoalProgressType; label: string; desc: string }[] = [
    {
      id: 'tasks',
      label: t('goals.metric_tasks_label', 'Hoàn thành các việc'),
      desc: t('goals.metric_tasks_desc', 'Số việc đã xong chia cho tổng số việc của mục tiêu (mỗi việc tính là 1 đơn vị)'),
    },
    {
      id: 'key_result',
      label: t('goals.metric_measured_label', 'Kết quả đo được'),
      desc: t('goals.metric_measured_desc', 'Con số thực tế đạt được chia cho con số mục tiêu (cập nhật 1 chạm)'),
    },
    {
      id: 'time_commitment',
      label: t('goals.metric_presence_label', 'Có mặt đủ thời gian'),
      desc: t('goals.metric_presence_desc', 'Số giờ đã dành ra chia cho tổng số giờ cam kết (dành cho rèn luyện, thói quen)'),
    },
  ];

  const [activeArea, setActiveArea] = useState<WorkAreaType>('Product');
  const [selectedWorkArea, setSelectedWorkArea] = useState<WorkAreaType>('Product');
  const [showAddModal, setShowAddModal] = useState<boolean>(false);

  // Form states for new goal
  const [newGoalName, setNewGoalName] = useState<string>('');
  const [measurableResult, setMeasurableResult] = useState<string>('');
  const [horizonDays, setHorizonDays] = useState<number>(90);
  const [dailyBudgetMins, setDailyBudgetMins] = useState<number>(60);
  const [progressType, setProgressType] = useState<GoalProgressType>('tasks');
  const [keyResultTarget, setKeyResultTarget] = useState<number>(50);
  const [keyResultUnit, setKeyResultUnit] = useState<string>('đơn vị');
  const [committedHours, setCommittedHours] = useState<number>(30);

  // Layout orientation (Part H2: 'vertical' default on Mac; 'horizontal' for iPhone / phone view)
  const isPhone = deviceLook === 'phone' || (typeof window !== 'undefined' && window.innerWidth < 768);
  const orientation = isPhone ? 'horizontal' : 'vertical';

  // Summary statistics (Part H1.6)
  const totalGoals = goals.length;
  const dueSoonCount = goals.filter(g => (g.horizonDays && g.horizonDays <= 14) || (g.deadline && g.deadline.includes('7'))).length;

  const handleOpenCreateGoal = (area: WorkAreaType) => {
    setSelectedWorkArea(area === 'uncategorized' ? 'Product' : area);
    setShowAddModal(true);
  };

  const handleOpenDedicatedGoalPage = (goal: Goal) => {
    openDrilldown({
      type: 'goal_tasks',
      title: `Mục tiêu: ${goal.name}`,
      subtitle: `${goal.measurableResult || ''} • Hạn: ${goal.deadline || ''}`,
      goalId: goal.id,
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGoalName.trim()) return;

    const d = new Date();
    d.setDate(d.getDate() + Number(horizonDays));
    const deadlineStr = d.toLocaleDateString('vi-VN');

    addGoalWithBackplanning({
      name: newGoalName.trim(),
      measurableResult: measurableResult.trim() || newGoalName.trim(),
      horizonDays: Number(horizonDays),
      dailyBudgetMins: Number(dailyBudgetMins),
      deadline: deadlineStr,
      workArea: selectedWorkArea,
      groupId: suggestGroupIdFromWorkArea(selectedWorkArea, workGroups),
      progressType,
      keyResultCurrent: 0,
      keyResultTarget: Number(keyResultTarget) || 50,
      keyResultUnit: keyResultUnit.trim() || 'đơn vị',
      committedHours: Number(committedHours) || 30,
    });

    setActiveArea(selectedWorkArea);
    setNewGoalName('');
    setMeasurableResult('');
    setShowAddModal(false);
    const areaName = getAreaLabel(selectedWorkArea, profile?.type, customAreaNames, language);
    showToast(
      language === 'vi'
        ? `Đã thêm mục tiêu vào ngăn ${areaName}!`
        : `Goal added to ${areaName}!`
    );
  };

  return (
    <div className="space-y-4 max-w-5xl mx-auto pb-12 animate-in fade-in duration-300">
      {/* Header: Single Row with Desktop Quote Card per PRD v0.3.48 Part B1 */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-[var(--taio-brand-soft)] text-[var(--taio-brand)]">
              <Target className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 leading-tight">
                {t('navbar.goals', 'Mục tiêu')}
              </h2>
              <p className="text-xs text-slate-500">
                {totalGoals} {t('goals.count_unit', 'mục tiêu')} · {dueSoonCount} {t('goals.due_soon', 'sắp tới hạn')}
              </p>
            </div>
          </div>

          {/* Mobile Create Button */}
          <button
            type="button"
            onClick={() => handleOpenCreateGoal(activeArea)}
            className="flex lg:hidden items-center gap-1.5 px-3.5 py-1.5 rounded-2xl text-[var(--taio-on-brand)] font-bold text-xs shadow-sm transition-all bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] shrink-0 taio-btn-primary"
          >
            <Plus className="w-4 h-4 text-[var(--taio-on-brand)]" />
            <span>{t('goals.add_goal', 'Mục tiêu')}</span>
          </button>
        </div>

        {/* Desktop QuoteCard (>=1024px) */}
        <div className="hidden lg:flex flex-1 max-w-xl mx-4">
          <QuoteCard className="w-full" />
        </div>

        {/* Desktop Create Button */}
        <button
          type="button"
          onClick={() => handleOpenCreateGoal(activeArea)}
          className="hidden lg:flex items-center gap-1.5 px-4 py-2 rounded-2xl text-[var(--taio-on-brand)] font-bold text-xs shadow-sm transition-all bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] shrink-0 taio-btn-primary"
        >
          <Plus className="w-4 h-4 text-[var(--taio-on-brand)]" />
          <span>{t('goals.add_goal', 'Mục tiêu')}</span>
        </button>
      </div>

      {/* Mobile QuoteCard (<1024px): Full width below title and above Overview */}
      <div className="block lg:hidden">
        <QuoteCard className="w-full" />
      </div>

      {/* Sub-view Switch: Goal Folders vs Work Groups Setup (PRD v0.3.63 B4.1) */}
      <div className="inline-flex p-1 rounded-2xl bg-slate-100 border border-slate-200/80 text-xs font-semibold gap-1">
        <button
          type="button"
          onClick={() => setGoalsSubView('folders')}
          className={`px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer ${
            goalsSubView === 'folders' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Target className="w-3.5 h-3.5" />
          <span>{t('goals:workgroups.goalsFolderTabLabel', 'Mục tiêu')}</span>
        </button>
        <button
          type="button"
          onClick={() => setGoalsSubView('workgroups')}
          className={`px-3.5 py-1.5 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer ${
            goalsSubView === 'workgroups' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{t('goals:workgroups.tabLabel', 'Nhóm việc')}</span>
        </button>
      </div>

      {goalsSubView === 'workgroups' ? (
        <WorkGroupSetupPanel />
      ) : (
        <>
          {/* PRD v0.3.38 Part B3.3: Toàn cảnh là phần đầu của tab Mục tiêu */}
          <OverviewScreen />

          {/* Main Dossier Folders Component */}
          <GoalFolders
            goals={goals}
            scheduleBlocks={scheduleBlocks}
            orientation={orientation}
            activeArea={activeArea}
            onActiveAreaChange={setActiveArea}
            onOpenCreateGoal={handleOpenCreateGoal}
            onOpenDedicatedGoalPage={handleOpenDedicatedGoalPage}
          />
        </>
      )}

      {/* Goal Creation Modal */}
      {showAddModal && (
        <div className="fixed app-overlay-safe z-50 bg-slate-900/40 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 w-full max-w-lg shadow-2xl text-slate-900 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--taio-brand)]" />
                <h3 className="text-base font-bold text-slate-900">
                  {t('goals.modal_title', 'Thêm mục tiêu mới')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
              {/* PRD Part P & Acceptance 5: Explicit category selection with question helpers */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  {t('goals.selectGoalGroup', 'Chọn nhóm mục tiêu')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Product', 'Business', 'Operations', 'Personal'] as const).map(areaKey => {
                    const label = getAreaLabel(areaKey, profile?.type, customAreaNames, language);
                    const question = getAreaQuestion(areaKey, profile?.type, language);
                    const isSel = selectedWorkArea === areaKey;
                    return (
                      <button
                        key={areaKey}
                        type="button"
                        onClick={() => setSelectedWorkArea(areaKey)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          isSel
                            ? 'border-blue-600 bg-blue-50/80 text-blue-900 font-bold ring-1 ring-blue-500 shadow-2xs'
                            : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <div className="text-xs font-bold">{label}</div>
                        <div className="text-[10px] text-slate-500 font-normal leading-tight mt-0.5 line-clamp-2">
                          {question}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {t('goals.input_name', 'Tên mục tiêu lớn')}
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newGoalName}
                  onChange={e => setNewGoalName(e.target.value)}
                  placeholder={t('goals.goalNamePlaceholder', 'Ví dụ: Ra mắt phiên bản 1.0...')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-[var(--taio-brand)] focus:ring-1 focus:ring-[var(--taio-brand)]"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {t('goals.input_measurable', 'Kết quả đo lường')}
                </label>
                <input
                  type="text"
                  value={measurableResult}
                  onChange={e => setMeasurableResult(e.target.value)}
                  placeholder={t('goals.goalMeasurablePlaceholder', 'Ví dụ: Đạt 100 khách hàng trả phí đầu tiên')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-[var(--taio-brand)] focus:ring-1 focus:ring-[var(--taio-brand)]"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {t('goals.input_progress_type', 'Cách tính tiến độ')}
                </label>
                <div className="space-y-1.5">
                  {progressTypeOptions.map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setProgressType(opt.id)}
                      className={`w-full p-2.5 rounded-xl border text-left transition-all ${
                        progressType === opt.id
                          ? 'border-[var(--taio-brand)] bg-[var(--taio-brand-soft)] text-slate-900 shadow-2xs'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100/70'
                      }`}
                    >
                      <div className="font-bold">{opt.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {t('goals.input_horizon', 'Thời hạn')}
                  </label>
                  <select
                    value={horizonDays}
                    onChange={e => setHorizonDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value={30}>{t('goals.horizon_30', '30 ngày (1 tháng)')}</option>
                    <option value={60}>{t('goals.horizon_60', '60 ngày (2 tháng)')}</option>
                    <option value={90}>{t('goals.horizon_90', '90 ngày (1 quý)')}</option>
                    <option value={180}>{t('goals.horizon_180', '180 ngày (6 tháng)')}</option>
                    <option value={365}>{t('goals.horizon_365', '365 ngày (1 năm)')}</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {t('goals.input_budget', 'Ngân sách thời gian/ngày')}
                  </label>
                  <select
                    value={dailyBudgetMins}
                    onChange={e => setDailyBudgetMins(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value={30}>{t('goals.budget_30', '30 phút / ngày')}</option>
                    <option value={45}>{t('goals.budget_45', '45 phút / ngày')}</option>
                    <option value={60}>{t('goals.budget_60', '60 phút / ngày')}</option>
                    <option value={90}>{t('goals.budget_90', '90 phút / ngày')}</option>
                    <option value={120}>{t('goals.budget_120', '120 phút / ngày')}</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-900 font-semibold transition-colors"
                >
                  {t('terms.cancel', 'Hủy')}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-[var(--taio-on-brand)] font-bold shadow-xs transition-all bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] taio-btn-primary"
                >
                  {t('goals.create_submit', 'Tạo mục tiêu')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
