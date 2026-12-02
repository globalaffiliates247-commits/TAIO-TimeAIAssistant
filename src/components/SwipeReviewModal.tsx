'use client';

import React, { useState, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { 
  X, 
  Clock, 
  ArrowLeft, 
  ArrowRight, 
  Trash2, 
  CheckCircle2, 
  Layers, 
  Target,
  Zap,
  Calendar
} from 'lucide-react';
import { BacklogCard } from '../types';
import {
  getTodayLabelWithWeekday,
  getWeekLabelWithRange,
  getDeviceTimeMinutes,
  getDeviceCalendarDate,
  findNextFreeSlot,
  timeToMinutes,
  minutesToTime,
} from '../core/clock';
import { useT } from '../i18n/useT';
import { buildSwipeDeck, SwipeDeckItem } from '@/domain/swipeDeck';
import { resolveItemGroup, computeFourWeekGroupTrend } from '@/features/workgroups';

export interface SwipeDeckCard extends BacklogCard {
  sourceType: 'flex' | 'basket' | 'backlog';
  carryCount?: number;
}

const VI_WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

function formatVietnameseDateChip(isoDate: string): string {
  if (!isoDate) return 'Chọn ngày';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts;
  const dateObj = new Date(y, m - 1, d);
  if (Number.isNaN(dateObj.getTime())) return isoDate;
  const weekday = VI_WEEKDAYS[dateObj.getDay()] || '';
  const dd = String(d).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  return `${weekday} ${dd}/${mm}`;
}

export const SwipeReviewModal: React.FC = () => {
  const { 
    backlogCards, 
    dailyCardItems,
    updateDailyCardItem,
    addDailyCardItem,
    inbox,
    processInboxItem,
    addNewBlock,
    showToast,
    isSwipeModalOpen, 
    setIsSwipeModalOpen,
    handleSwipeAction,
    goals,
    blocks,
    palette,
    profile,
    workGroups,
    weeklyBudgetHours,
    workGroupBudgetHistory,
    swipePriorityGroupId,
    setSwipePriorityGroupId,
    moveDailyCardItemToIdeaList,
  } = useApp();
  const { t } = useT();

  const isCool = palette === 'cool' || palette === 'bright-blue' || palette === 'calm-blue';
  const [currentIndex, setCurrentIndex] = useState(0);
  const [sessionCards, setSessionCards] = useState<SwipeDeckCard[]>([]);
  const [sessionHistory, setSessionHistory] = useState<Array<{ card: SwipeDeckCard; action: 'plan' | 'later' | 'done_now' | 'drop' }>>([]);
  const [prioritizeShortfall, setPrioritizeShortfall] = useState<boolean>(Boolean(swipePriorityGroupId));
  const [onlyHighCarry, setOnlyHighCarry] = useState<boolean>(false);
  const lastSwipeClickRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  
  // 3-step planning state for current card (B28 v0.3.16)
  const [isPlanningStep, setIsPlanningStep] = useState(false);
  const [planDuration, setPlanDuration] = useState<number>(30);
  const [planDeadlineMode, setPlanDeadlineMode] = useState<'Hôm nay' | 'Tuần này' | 'Chọn ngày' | 'Chưa có'>('Hôm nay');
  const [pickedIsoDate, setPickedIsoDate] = useState<string>('');
  const [planGoalId, setPlanGoalId] = useState<string>('');
  const [showCustomSlotPicker, setShowCustomSlotPicker] = useState<boolean>(false);
  const [customStartTime, setCustomStartTime] = useState<string>('15:00');
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  // B28 v0.3.11: Real Tinder-style swipe gesture state
  const cardRef = useRef<HTMLDivElement | null>(null);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const [dragX, setDragX] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // B35.1 (PRD v0.3.27) & v0.3.63 B4.4: Quẹt thẻ với ưu tiên nhóm thiếu giờ & lọc việc dời ≥ 10 lần
  const todayStrForDeck = getDeviceCalendarDate();
  const autoShortfallGroupId = React.useMemo(() => {
    if (swipePriorityGroupId) return swipePriorityGroupId;
    const trend = computeFourWeekGroupTrend(dailyCardItems, workGroups, workGroupBudgetHistory, 50, todayStrForDeck, goals);
    return trend.find(tr => tr.needsAdjustmentSuggestion)?.groupId || null;
  }, [swipePriorityGroupId, dailyCardItems, workGroups, workGroupBudgetHistory, todayStrForDeck, goals]);

  const highCarryCount = React.useMemo(() => {
    const flexHigh = dailyCardItems.filter(i => i.status !== 'done' && i.status !== 'dropped' && i.status !== 'carried' && (i.carryCount || 0) >= 10).length;
    const backHigh = backlogCards.filter(c => (c.snoozesCount || 0) >= 10).length;
    return flexHigh + backHigh;
  }, [dailyCardItems, backlogCards]);

  React.useEffect(() => {
    if (isSwipeModalOpen) {
      const today = getDeviceCalendarDate();
      const activePriorityGid = prioritizeShortfall ? autoShortfallGroupId : null;

      // PRD v0.3.38 Part A: Unified buildSwipeDeck from domain (exact parity across all entry points)
      const deck: SwipeDeckCard[] = buildSwipeDeck(dailyCardItems, inbox as any, backlogCards, today, {
        onlyHighCarry,
        priorityGroupId: activePriorityGid,
        resolveGroupId: (item) => {
          const r = resolveItemGroup(item, goals, workGroups);
          return r.groupId === 'uncategorized' ? undefined : r.groupId;
        },
      }).map(item => ({
        ...item,
        whyThisCard: item.sourceType === 'flex'
          ? (item.whyThisCard || t('swipe.flexibleBadge', 'Linh động'))
          : item.sourceType === 'basket'
            ? t('swipe.basketBadge', 'Rổ việc')
            : item.whyThisCard || '',
      })) as SwipeDeckCard[];

      setSessionCards(deck);
      setCurrentIndex(0);
      setSessionHistory([]);
      setIsPlanningStep(false);
      setShowCustomSlotPicker(false);
      setDragX(0);
    }
  }, [isSwipeModalOpen, dailyCardItems, inbox, backlogCards, t, onlyHighCarry, prioritizeShortfall, autoShortfallGroupId, goals, workGroups]);

  if (!isSwipeModalOpen) return null;

  const currentCard = sessionCards[currentIndex];
  const isSessionFinished = currentIndex >= sessionCards.length || !currentCard;

  // B35.1: "Để mai" = move flex task to tomorrow; "Xếp" = place into first free slot
  const handleAction = (action: 'plan' | 'later' | 'done_now' | 'drop') => {
    if (!currentCard) return;
    const nowClick = Date.now();
    const clickKey = `${currentCard.id}:${action}`;
    if (lastSwipeClickRef.current.key === clickKey && nowClick - lastSwipeClickRef.current.at < 500) {
      return;
    }
    lastSwipeClickRef.current = { key: clickKey, at: nowClick };
    setDragX(0);

    if (action === 'plan') {
      // B35.1: "Xếp" — for flex/basket cards, schedule into first available slot directly
      if (currentCard.sourceType === 'flex' && currentCard.sourceId) {
        const slot = findNextFreeSlot({
          durationMins: currentCard.estimatedMinutes || 30,
          blocks,
          nowMinutes: getDeviceTimeMinutes(),
          bedtime: profile?.personalAnchors?.windDownTime || '23:00',
        });
        if (slot.found && slot.startTime && slot.endTime) {
          updateDailyCardItem(currentCard.sourceId, {
            start: slot.startTime,
            end: slot.endTime,
            status: 'open',
          });
          showToast(t('swipe.toastScheduled', 'Đã xếp lịch!'));
        } else {
          setIsPlanningStep(true);
          setPlanGoalId(currentCard.goalId || goals[0]?.id || '');
          setPlanDuration(currentCard.estimatedMinutes || 30);
          setPlanDeadlineMode('Hôm nay');
          setPickedIsoDate('');
          setShowCustomSlotPicker(false);
          return;
        }
      } else if (currentCard.sourceType === 'basket' && currentCard.sourceId) {
        const today = getDeviceCalendarDate();
        addDailyCardItem({ text: currentCard.text, date: today, goalId: currentCard.goalId });
        processInboxItem(currentCard.sourceId, 'schedule', { quadrant: 2 });
        showToast(t('swipe.toastScheduled', 'Đã xếp lịch!'));
      } else {
        setIsPlanningStep(true);
        setPlanGoalId(currentCard.goalId || goals[0]?.id || '');
        setPlanDuration(currentCard.estimatedMinutes || 30);
        setPlanDeadlineMode('Hôm nay');
        setPickedIsoDate('');
        setShowCustomSlotPicker(false);
        return;
      }
      setSessionHistory(prev => [...prev, { card: currentCard, action }]);
      setCurrentIndex(prev => prev + 1);
      return;
    }

    if (action === 'later') {
      // B35.1: "Để mai" — move flex task to tomorrow date
      if (currentCard.sourceType === 'flex' && currentCard.sourceId) {
        const d = new Date(); d.setDate(d.getDate() + 1);
        const tomorrowStr = getDeviceCalendarDate(d);
        updateDailyCardItem(currentCard.sourceId, { date: tomorrowStr, status: 'open' });
        showToast(t('swipe.toastPostponed', 'Đã dời sang ngày mai!'));
      } else if (currentCard.sourceType === 'basket') {
        // basket "Để mai" just skips for now
      } else {
        handleSwipeAction(currentCard.id, action);
      }
      setSessionHistory(prev => [...prev, { card: currentCard, action }]);
      setCurrentIndex(prev => prev + 1);
      return;
    }

    // done_now / drop: delegate to original handler for backlog, handle flex/basket inline
    if (currentCard.sourceType === 'flex' && currentCard.sourceId) {
      if (action === 'done_now') {
        updateDailyCardItem(currentCard.sourceId, { status: 'done' });
      } else if (action === 'drop') {
        updateDailyCardItem(currentCard.sourceId, { status: 'dropped', dropReason: 'Bỏ qua từ Quẹt thẻ' });
      }
    } else if (currentCard.sourceType === 'basket' && currentCard.sourceId) {
      if (action === 'done_now') {
        processInboxItem(currentCard.sourceId, 'done_2min');
      } else if (action === 'drop') {
        processInboxItem(currentCard.sourceId, 'drop');
      }
    } else {
      handleSwipeAction(currentCard.id, action);
    }
    setSessionHistory(prev => [...prev, { card: currentCard, action }]);
    if (action !== 'done_now') {
      setCurrentIndex(prev => prev + 1);
    }
  };

  // Compute live deadline label, urgency, quadrant, and suggested slot for Step 3 preview
  const resolvedDeadlineLabel =
    planDeadlineMode === 'Chọn ngày'
      ? (pickedIsoDate ? formatVietnameseDateChip(pickedIsoDate) : 'Chọn ngày')
      : planDeadlineMode;

  const isUrgentDeadline = (() => {
    if (planDeadlineMode === 'Hôm nay' || planDeadlineMode === 'Tuần này') return true;
    if (planDeadlineMode === 'Chưa có') return false;
    if (pickedIsoDate) {
      const targetMs = Date.parse(pickedIsoDate);
      const diffDays = (targetMs - Date.now()) / (1000 * 3600 * 24);
      return diffDays <= 7;
    }
    return false;
  })();

  const computedQuadrant: 1 | 2 | 3 | 4 = planGoalId
    ? (isUrgentDeadline ? 1 : 2)
    : (isUrgentDeadline ? 3 : 4);

  const quadrantLabelMap: Record<1 | 2 | 3 | 4, string> = {
    1: 'Khẩn cấp & Quan trọng (Làm ngay)',
    2: 'Quan trọng, chưa khẩn (Lên lịch)',
    3: 'Khẩn cấp, không quan trọng (Giao ngay)',
    4: 'Không khẩn, không quan trọng (Loại bỏ)',
  };

  const nowMins = getDeviceTimeMinutes();
  const freeSlotResult = findNextFreeSlot({
    durationMins: planDuration,
    blocks,
    nowMinutes: nowMins,
    bedtime: profile?.personalAnchors?.windDownTime || '23:00',
  });

  const suggestedStartTime = showCustomSlotPicker
    ? customStartTime
    : (freeSlotResult.found && freeSlotResult.startTime
        ? freeSlotResult.startTime
        : (freeSlotResult.tomorrowEarliest || '08:00'));

  const suggestedEndTime = showCustomSlotPicker
    ? minutesToTime(timeToMinutes(customStartTime) + planDuration)
    : (freeSlotResult.found && freeSlotResult.endTime
        ? freeSlotResult.endTime
        : minutesToTime(timeToMinutes(suggestedStartTime) + planDuration));

  const submitPlan = () => {
    if (!currentCard) return;
    const nowSubmit = Date.now();
    const clickKey = `${currentCard.id}:submitPlan`;
    if (lastSwipeClickRef.current.key === clickKey && nowSubmit - lastSwipeClickRef.current.at < 500) {
      return;
    }
    lastSwipeClickRef.current = { key: clickKey, at: nowSubmit };
    handleSwipeAction(currentCard.id, 'plan', {
      durationMins: planDuration,
      deadline: resolvedDeadlineLabel,
      isUrgentDeadline,
      goalId: planGoalId,
      customStartTime: suggestedStartTime,
      customEndTime: suggestedEndTime,
    });
    setSessionHistory(prev => [...prev, { card: currentCard, action: 'plan' }]);
    setIsPlanningStep(false);
    setShowCustomSlotPicker(false);
    setCurrentIndex(prev => prev + 1);
  };

  // Pointer / Touch handlers for Tinder-like swipe
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    setIsDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || startXRef.current === null) return;
    const dx = e.clientX - startXRef.current;
    setDragX(dx);
  };

  const onPointerEnd = () => {
    if (!isDragging) return;
    setIsDragging(false);
    const width = cardRef.current?.offsetWidth || 320;
    const threshold = width * 0.3; // 30% of card width

    if (dragX <= -threshold) {
      // Swipe Left = Để sau
      handleAction('later');
    } else if (dragX >= threshold) {
      // Swipe Right = Lên lịch
      handleAction('plan');
    } else if (Math.abs(dragX) < 8) {
      // Tap the card = Làm ngay (starts timer + 3-second undo toast)
      handleAction('done_now');
    } else {
      setDragX(0);
    }
    startXRef.current = null;
    startYRef.current = null;
  };

  const cardWidth = cardRef.current?.offsetWidth || 320;
  const swipeRatio = dragX / cardWidth;
  const tiltDeg = Math.max(-15, Math.min(15, swipeRatio * 25));
  const showLeftLabel = swipeRatio <= -0.3;
  const showRightLabel = swipeRatio >= 0.3;

  const openNativeDatePicker = () => {
    setPlanDeadlineMode('Chọn ngày');
    if (dateInputRef.current) {
      try {
        if (typeof (dateInputRef.current as any).showPicker === 'function') {
          (dateInputRef.current as any).showPicker();
        } else {
          dateInputRef.current.focus();
          dateInputRef.current.click();
        }
      } catch {
        dateInputRef.current.focus();
      }
    }
  };

  return (
    <div
      style={{ touchAction: 'none' }}
      className="fixed app-overlay-safe z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div
        style={{ overscrollBehavior: 'contain' }}
        className="relative w-full max-w-md bg-white border border-slate-200 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-white">
          <div className="flex items-center gap-2.5">
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center shadow-xs ${
              isCool ? 'bg-blue-600' : 'bg-[var(--taio-brand)]'
            }`}>
              <Layers className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">{t('swipe.title', 'Quẹt thẻ nhiệm vụ')}</h2>
              <p className="text-[11px] text-slate-500">
                Vuốt trái: {t('swipe.postponeTomorrow', 'Để mai')} • Vuốt phải: {t('swipe.scheduleNow', 'Xếp')} • Chạm thẻ: {t('swipe.done', 'Xong')}
              </p>
            </div>
          </div>
          <button 
            onClick={() => setIsSwipeModalOpen(false)}
            className="text-slate-500 hover:text-slate-800 p-2 rounded-xl hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 flex flex-col items-center max-h-[82vh] overflow-y-auto overscroll-contain space-y-3">
          {/* PRD v0.3.63 Part B4.4: Under-budget group priority & >=10 carry bucket filters */}
          {(autoShortfallGroupId || highCarryCount > 0 || onlyHighCarry || prioritizeShortfall) && (
            <div className="w-full flex flex-wrap items-center gap-1.5 text-[11px]">
              {autoShortfallGroupId && (
                <button
                  type="button"
                  onClick={() => {
                    const nextVal = !prioritizeShortfall;
                    setPrioritizeShortfall(nextVal);
                    if (!nextVal) setSwipePriorityGroupId(null);
                  }}
                  className={`px-2.5 py-1 rounded-full border font-semibold transition-colors cursor-pointer ${
                    prioritizeShortfall
                      ? 'bg-[var(--taio-brand-soft)] border-[var(--taio-brand)]/40 text-[var(--taio-brand)]'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {t('journal:swipePriorityGroupToggle', 'Ưu tiên nhóm đang thiếu giờ')}
                </button>
              )}
              {(highCarryCount > 0 || onlyHighCarry) && (
                <button
                  type="button"
                  onClick={() => setOnlyHighCarry(prev => !prev)}
                  className={`px-2.5 py-1 rounded-full border font-semibold transition-colors cursor-pointer ${
                    onlyHighCarry
                      ? 'bg-amber-100 border-amber-400 text-amber-900'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {t('journal:swipeHighCarryFilter', { count: highCarryCount, defaultValue: `Dời ≥ 10 lần (${highCarryCount})` })}
                </button>
              )}
            </div>
          )}
          {!isSessionFinished ? (
            <div className="w-full space-y-4">
              {/* Progress counter */}
              <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                <span>Thẻ {currentIndex + 1} / {sessionCards.length}</span>
                <span className="text-[11px] text-amber-700 font-medium">
                  Vì sao thẻ này: {currentCard.whyThisCard}
                </span>
              </div>

              {!isPlanningStep ? (
                /* B28 v0.3.11: Interactive Tinder-style Swipe Card */
                <div
                  ref={cardRef}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerEnd}
                  onPointerCancel={() => { setIsDragging(false); setDragX(0); }}
                  style={{
                    transform: `translateX(${dragX}px) rotate(${tiltDeg}deg)`,
                    transition: isDragging ? 'none' : 'transform 200ms ease',
                    touchAction: 'none',
                  }}
                  className="relative select-none cursor-grab active:cursor-grabbing w-full min-h-[250px] p-6 rounded-2xl bg-white border border-slate-200 shadow-lg flex flex-col justify-between space-y-4"
                >
                  {/* Threshold Swipe Labels (> 30% width) */}
                  {showLeftLabel && (
                    <div className="absolute top-4 right-4 px-3 py-1 rounded-xl bg-amber-100 border-2 border-amber-500 text-amber-800 font-black text-xs uppercase tracking-wider shadow-sm">
                      ← {t('swipe.postponeTomorrow', 'Để mai')}
                    </div>
                  )}
                  {showRightLabel && (
                    <div className="absolute top-4 left-4 px-3 py-1 rounded-xl bg-emerald-100 border-2 border-emerald-500 text-emerald-800 font-black text-xs uppercase tracking-wider shadow-sm">
                      {t('swipe.scheduleNow', 'Xếp')} →
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                        {currentCard.sourceType === 'flex'
                          ? t('swipe.flexibleBadge', 'Linh động hôm nay')
                          : currentCard.sourceType === 'basket'
                            ? t('swipe.basketBadge', 'Rổ công việc')
                            : currentCard.type === 'inbox' ? 'Rổ việc' : currentCard.type === 'idea' ? 'Ý tưởng' : 'Nhiệm vụ'}
                      </span>
                      {currentCard.goalName && (
                        <span className={`text-[10px] font-semibold flex items-center gap-1 ${
                          isCool ? 'text-blue-600' : 'text-[var(--taio-brand)]'
                        }`}>
                          <Target className="w-3 h-3" />
                          {currentCard.goalName}
                        </span>
                      )}
                    </div>

                    <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                      {currentCard.text}
                    </h3>

                    {currentCard.note && (
                      <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-200">
                        {currentCard.note}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-500" />
                        Ước tính: {currentCard.estimatedMinutes || 15}p
                      </span>
                      <span>Tồn đọng: {currentCard.ageDays} ngày</span>
                    </div>
                    <p className={`text-[11px] font-semibold flex items-center justify-center gap-1 pt-1 ${
                      isCool ? 'text-blue-600' : 'text-[var(--taio-brand)]'
                    }`}>
                      <Zap className="w-3 h-3" />
                      <span>Chạm vào thẻ để Làm ngay (có Hoàn tác 3 giây)</span>
                    </p>
                  </div>
                </div>
              ) : (
                /* 3-Step Planning Form (B28 v0.3.16) */
                <div className="w-full p-5 rounded-2xl bg-slate-50 border border-slate-200 shadow-lg space-y-4 animate-in fade-in">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">
                      Lên lịch 3 bước cho: &quot;{currentCard.text}&quot;
                    </h4>
                  </div>

                  {/* Step 1: Duration */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">
                      1. Thời lượng dự kiến:
                    </label>
                    <div className="grid grid-cols-3 gap-1.5 text-xs">
                      {[
                        { label: '2p (Làm ngay)', val: 2 },
                        { label: '15p', val: 15 },
                        { label: '30p', val: 30 },
                        { label: '1 giờ', val: 60 },
                        { label: 'Nửa buổi', val: 180 },
                        { label: 'Chưa rõ', val: 25 },
                      ].map(opt => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => {
                            if (opt.val === 2) {
                              setIsPlanningStep(false);
                              handleAction('done_now');
                              return;
                            }
                            setPlanDuration(opt.val);
                          }}
                          className={`py-1.5 px-2 rounded-lg border font-medium ${
                            planDuration === opt.val 
                              ? (isCool ? 'bg-blue-600 text-white border-blue-600' : 'bg-[var(--taio-brand)] text-[var(--taio-on-brand)] border-[var(--taio-brand)] taio-btn-primary')
                              : 'bg-white text-slate-700 border-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Step 2: Deadline (PRD B31 v0.3.22: Hôm nay kèm thứ ngày / Tuần này kèm dải ngày / Chọn ngày / Chưa có) */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">
                      2. Hạn chót:
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-xs">
                      {[
                        { mode: 'Hôm nay' as const, label: getTodayLabelWithWeekday() },
                        { mode: 'Tuần này' as const, label: getWeekLabelWithRange() },
                        { mode: 'Chọn ngày' as const, label: 'Chọn ngày' },
                        { mode: 'Chưa có' as const, label: 'Chưa có' },
                      ].map(({ mode: chip, label }) => {
                        const isSelected = planDeadlineMode === chip;
                        if (chip === 'Chọn ngày') {
                          const displayDateLabel = pickedIsoDate
                            ? formatVietnameseDateChip(pickedIsoDate)
                            : 'Chọn ngày';
                          return (
                            <div key={chip} className="relative">
                              <button
                                type="button"
                                onClick={openNativeDatePicker}
                                className={`w-full py-1.5 px-2 rounded-lg border font-medium flex items-center justify-center gap-1 truncate ${
                                  isSelected
                                    ? (isCool ? 'bg-blue-600 text-white border-blue-600' : 'bg-[var(--taio-brand)] text-[var(--taio-on-brand)] border-[var(--taio-brand)] taio-btn-primary')
                                    : 'bg-white text-slate-700 border-slate-200'
                                }`}
                              >
                                <Calendar className="w-3 h-3 shrink-0" />
                                <span className="truncate">{displayDateLabel}</span>
                              </button>
                              <input
                                ref={dateInputRef}
                                type="date"
                                value={pickedIsoDate}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPickedIsoDate(val);
                                  setPlanDeadlineMode('Chọn ngày');
                                }}
                                onClick={() => setPlanDeadlineMode('Chọn ngày')}
                                aria-label="Chọn ngày hạn chót"
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                              />
                            </div>
                          );
                        }
                        return (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => setPlanDeadlineMode(chip)}
                            className={`py-1.5 px-2 rounded-lg border font-medium truncate ${
                              isSelected
                                ? (isCool ? 'bg-blue-600 text-white border-blue-600' : 'bg-[var(--taio-brand)] text-[var(--taio-on-brand)] border-[var(--taio-brand)] taio-btn-primary')
                                : 'bg-white text-slate-700 border-slate-200'
                            }`}
                            title={label}
                          >
                            <span className="truncate">{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step 3: Goal */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">
                      3. Thuộc mục tiêu lớn:
                    </label>
                    <select
                      value={planGoalId}
                      onChange={(e) => setPlanGoalId(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs text-slate-800 font-medium"
                    >
                      {goals.map(g => (
                        <option key={g.id} value={g.id}>{g.name}</option>
                      ))}
                      <option value="">Ngoài mục tiêu lớn</option>
                    </select>
                  </div>

                  {/* B28 v0.3.16: What happens after choosing a goal (Priority quadrant + Slot suggestion inside goal's blocks) */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 font-medium">Ưu tiên tự động:</span>
                      <span className={`font-bold px-2 py-0.5 rounded-md ${
                        computedQuadrant === 1
                          ? 'bg-red-50 text-red-700 border border-red-200'
                          : computedQuadrant === 2
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                      }`}>
                        {quadrantLabelMap[computedQuadrant]}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 font-medium">Khung giờ đề xuất:</span>
                      <span className="font-bold text-slate-900">
                        {suggestedStartTime} – {suggestedEndTime}{' '}
                        <span className="text-[10px] font-normal text-slate-500">
                          ({freeSlotResult.found ? 'Khung trống khả dụng' : 'Khung sáng mai'})
                        </span>
                      </span>
                    </div>
                    {!freeSlotResult.found && !showCustomSlotPicker && (
                      <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] leading-relaxed">
                        ⚠️ <strong>{freeSlotResult.reason}</strong> trước giờ ngủ. Đã đề xuất khung sớm nhất ngày mai ({freeSlotResult.tomorrowEarliest || '08:00'}) hoặc bấm <strong>"Chọn giờ khác"</strong>.
                      </div>
                    )}
                    {showCustomSlotPicker && (
                      <div className="pt-1 flex items-center justify-between gap-2 border-t border-slate-100">
                        <span className="text-[11px] font-semibold text-slate-600">Chọn giờ bắt đầu khác:</span>
                        <input
                          type="time"
                          value={customStartTime}
                          onChange={(e) => setCustomStartTime(e.target.value)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 text-xs font-mono font-bold text-slate-900"
                        />
                      </div>
                    )}
                    <p className="text-[10px] text-slate-500 leading-snug pt-0.5">
                      {planGoalId
                        ? '✓ Gắn vào danh sách việc & dự án của mục tiêu; số phút được cộng vào tiến độ mục tiêu.'
                        : '✓ Xếp vào khoảng trống hoặc quỹ dự phòng gián đoạn trong ngày.'}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsPlanningStep(false)}
                      className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-800 font-medium"
                    >
                      Quay lại
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCustomSlotPicker(v => !v)}
                        className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl"
                      >
                        Chọn giờ khác
                      </button>
                      <button
                        type="button"
                        onClick={submitPlan}
                        className={`px-4 py-2 text-xs font-bold rounded-xl shadow-sm ${
                          isCool
                            ? 'bg-blue-600 hover:bg-blue-700 text-white'
                            : 'bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] taio-btn-primary'
                        }`}
                      >
                        Xếp vào lịch
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* B28 v0.3.11 & v0.3.63 B4.4: Standard swipe actions vs >=10-carry 3-option triage */}
              {!isPlanningStep && ((onlyHighCarry || (currentCard.carryCount || currentCard.snoozesCount || 0) >= 10) ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => handleAction('plan')}
                    className={`flex-1 py-2.5 px-3 rounded-2xl flex items-center justify-center gap-1.5 transition-all font-bold text-xs shadow-sm cursor-pointer ${
                      isCool
                        ? 'bg-blue-600 hover:bg-blue-700 text-white'
                        : 'bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] taio-btn-primary'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>{t('journal:swipeDoThisWeekBtn', 'Làm tuần này')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentCard.sourceType === 'flex' && currentCard.sourceId) {
                        moveDailyCardItemToIdeaList(currentCard.sourceId);
                        setSessionHistory(prev => [...prev, { card: currentCard, action: 'later' }]);
                        setCurrentIndex(prev => prev + 1);
                      } else {
                        handleAction('later');
                      }
                    }}
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-800 flex items-center justify-center gap-1.5 transition-all font-bold text-xs cursor-pointer"
                  >
                    <span>{t('journal:swipeMoveToIdeasBtn', 'Về danh sách ý tưởng')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAction('drop')}
                    className="py-2.5 px-3 rounded-2xl bg-white border border-slate-200 hover:bg-red-50 text-slate-500 hover:text-red-600 flex items-center justify-center gap-1 transition-all text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('journal:swipeDropBtn', 'Bỏ')}</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2.5 pt-2">
                  <button
                    onClick={() => handleAction('later')}
                    className="flex-1 py-3 px-4 rounded-2xl bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-800 flex items-center justify-center gap-2 transition-all font-bold text-xs"
                  >
                    <ArrowLeft className="w-4 h-4 text-amber-600" />
                    <span>{t('swipe.postponeTomorrow', 'Để mai')}</span>
                  </button>

                  <button
                    onClick={() => handleAction('drop')}
                    className="p-3 rounded-2xl bg-white border border-slate-200 hover:bg-red-50 text-slate-500 hover:text-red-600 flex items-center justify-center gap-1 transition-all text-xs font-semibold"
                    title={t('swipe.skip', 'Bỏ qua')}
                  >
                    <Trash2 className="w-4 h-4" />
                    <span className="text-[11px]">{t('swipe.skip', 'Bỏ qua')}</span>
                  </button>

                  <button
                    onClick={() => handleAction('plan')}
                    className={`flex-1 py-3 px-4 rounded-2xl flex items-center justify-center gap-2 transition-all font-bold text-xs shadow-sm ${
                      isCool
                        ? 'bg-blue-600 hover:bg-blue-700 text-white'
                        : 'bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] taio-btn-primary'
                    }`}
                  >
                    <span>{t('swipe.scheduleNow', 'Xếp')}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            /* Session Completed Summary */
            <div className="w-full text-center py-6 space-y-5 animate-in zoom-in-95">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto text-emerald-600">
                <CheckCircle2 className="w-8 h-8" />
              </div>

              <div>
                <h3 className="text-lg font-bold text-slate-900">{t('swipe.completedTitle', 'Hoàn thành phiên Quẹt thẻ!')}</h3>
                <p className="text-xs text-slate-500 mt-1">
                  {t('swipe.completedDesc', 'Bạn đã duyệt hết các việc Linh động hôm nay và việc trong Rổ.')}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-left">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[11px] text-slate-500">Đã lên lịch:</span>
                  <p className="text-base font-bold text-emerald-600">
                    {sessionHistory.filter(h => h.action === 'plan').length} việc
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[11px] text-slate-500">Làm ngay:</span>
                  <p className="text-base font-bold text-blue-600">
                    {sessionHistory.filter(h => h.action === 'done_now').length} việc
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[11px] text-slate-500">Để sau:</span>
                  <p className="text-base font-bold text-amber-600">
                    {sessionHistory.filter(h => h.action === 'later').length} việc
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[11px] text-slate-500">Đã bỏ hẳn:</span>
                  <p className="text-base font-bold text-rose-600">
                    {sessionHistory.filter(h => h.action === 'drop').length} việc
                  </p>
                </div>
              </div>

              <div className="text-xs text-slate-500">
                Còn lại trong rổ: <strong className="text-slate-800">{backlogCards.length} thẻ</strong>
              </div>

              <button
                onClick={() => setIsSwipeModalOpen(false)}
                className={`w-full py-3 rounded-2xl font-bold text-xs uppercase tracking-wider transition-all shadow-md ${
                  isCool
                    ? 'bg-blue-600 hover:bg-blue-700 text-white'
                    : 'bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] taio-btn-primary'
                }`}
              >
                Quay lại làm việc
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
