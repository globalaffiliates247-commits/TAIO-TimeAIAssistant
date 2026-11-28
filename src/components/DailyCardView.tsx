'use client';

import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { DailyCardItem, ItemOrigin } from '../types';
import { getDeviceCalendarDate } from '@/core/clock';
import { 
  CheckSquare, 
  Square, 
  RotateCw, 
  Plus, 
  Calendar, 
  Lightbulb, 
  ChevronLeft, 
  ChevronRight, 
  Trash2, 
  ArrowRight,
  TrendingUp,
  AlertCircle,
  HelpCircle,
  CheckCircle2,
  Clock,
  Zap,
  Tag,
  Mic,
  Square as SquareIcon
} from 'lucide-react';
import { SwipeEntryCard } from '@/features/swipe';
import { useT } from '@/i18n/useT';
import { getSpeechEngine, intakeTask } from '@/features/intake';

export const DailyCardView: React.FC = () => {
  const { t } = useT();
  const { 
    dailyCardItems, 
    addDailyCardItem, 
    toggleDailyCardItem, 
    carryOverItem,
    selectedCardDate,
    setSelectedCardDate,
    goals,
    blocks,
    setMethodLibraryOpen,
    setIsSwipeModalOpen,
    setIsQuestionsModalOpen,
    setIsActiveCaptureOpen,
    activeQuestion,
    language,
    deviceLook,
    isNativePlatform,
  } = useApp();

  const isPhone = isNativePlatform || deviceLook === 'phone';

  const [newText, setNewText] = useState<string>('');
  const [selectedGoalId, setSelectedGoalId] = useState<string>('');
  const [newOrigin, setNewOrigin] = useState<ItemOrigin>('planned');
  const [displacedBlockId, setDisplacedBlockId] = useState<string>('');
  const [showUnplannedOptions, setShowUnplannedOptions] = useState<boolean>(false);
  const [isVoiceListening, setIsVoiceListening] = useState<boolean>(false);
  const [wasVoice, setWasVoice] = useState<boolean>(false);

  const handleToggleVoice = async () => {
    const engine = getSpeechEngine();
    if (isVoiceListening) {
      engine.stop();
      setIsVoiceListening(false);
      return;
    }

    const isVi = language === 'vi';
    await engine.start({
      onPartial: (text) => {
        setNewText(text);
        setWasVoice(true);
      },
      onFinal: (text) => {
        // PRD v0.3.54 Part B: Raw text into input field. Normalization occurs inside intakeTask on add.
        setNewText(text);
        setWasVoice(true);
        setIsVoiceListening(false);
      },
      onError: () => {
        setIsVoiceListening(false);
      },
      onStateChange: (state) => {
        setIsVoiceListening(state);
      }
    }, isVi ? 'vi-VN' : 'en-US');
  };

  // Filter items for current selected date (defaults to today)
  const currentItems = dailyCardItems.filter(i => i.date === selectedCardDate);
  const doneItems = currentItems.filter(i => i.status === 'done');
  const openItems = currentItems.filter(i => i.status === 'open');
  const carriedItems = currentItems.filter(i => i.status === 'carried');

  // Throughput and Planning fallacy hint (B25.4)
  const usualDailyCapacity = 6;
  const currentTotal = currentItems.length;

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newText.trim()) return;

    const result = intakeTask({
      source: wasVoice ? 'voice' : 'manual',
      rawText: newText.trim(),
      date: selectedCardDate,
      goals: goals || [],
      lang: language === 'vi' ? 'vi' : 'en',
    });
    setWasVoice(false);
    const itemText = result.normalizedText || newText.trim();

    const displacedBlock = blocks.find(b => b.id === displacedBlockId);

    addDailyCardItem({
      text: itemText,
      goalId: selectedGoalId || undefined,
      origin: newOrigin,
      displacedItemId: displacedBlockId || undefined,
      displacedItemTitle: displacedBlock?.title,
      displacedMinutes: displacedBlock ? 45 : undefined,
    });

    setNewText('');
    setSelectedGoalId('');
    setNewOrigin('planned');
    setDisplacedBlockId('');
    setShowUnplannedOptions(false);
  };

  const handlePrevDay = () => {
    const d = new Date(selectedCardDate);
    d.setDate(d.getDate() - 1);
    setSelectedCardDate(getDeviceCalendarDate(d));
  };

  const handleNextDay = () => {
    const d = new Date(selectedCardDate);
    d.setDate(d.getDate() + 1);
    setSelectedCardDate(getDeviceCalendarDate(d));
  };

  const handleToday = () => {
    const today = getDeviceCalendarDate();
    setSelectedCardDate(today);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      
      {/* 1. Header & Date Navigation & Planning Fallacy Hint */}
      <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center font-bold">
              📝
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  {t('terms.dailyCard', 'Thẻ ngày')}
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                {t('card.daily_card_subtitle', 'Ghi nhanh các việc trong ngày • Gạch ngang khi xong • Dời việc có chủ đích')}
              </p>
            </div>
          </div>

          {/* Date Navigator */}
          <div className="flex items-center gap-1.5 self-start sm:self-auto bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
            <button 
              onClick={handlePrevDay} 
              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white"
              title={t('card.prev_day', 'Ngày trước')}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button 
              onClick={handleToday}
              className="px-2.5 py-1 rounded-lg font-bold text-slate-800 hover:text-slate-900 bg-white shadow-xs"
            >
              {selectedCardDate === getDeviceCalendarDate() ? t('terms.today', 'Hôm nay') : selectedCardDate}
            </button>
            <button 
              onClick={handleNextDay} 
              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white"
              title={t('card.next_day', 'Ngày sau')}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* PRD v0.3.6 B29: Question Chip on Daily Card + Quick Actions for B28 & B30 */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-2xl bg-amber-50/70 border border-amber-200/80 shadow-xs">
          <button
            onClick={() => setIsQuestionsModalOpen(true)}
            className="flex items-center gap-2 text-left group"
          >
            <span className="w-6 h-6 rounded-lg bg-amber-200/80 text-amber-800 flex items-center justify-center shrink-0 text-xs font-black shadow-xs">
              ?
            </span>
            <span className="text-xs text-amber-900 font-bold group-hover:underline">
              {activeQuestion ? activeQuestion.text : t('card.active_question_default', '3 việc quan trọng nhất bạn cần làm hôm nay là gì?')}
            </span>
          </button>
          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            {/* PRD v0.3.38 Part A4: Thống nhất nhãn Quẹt thẻ ngay kèm số việc */}
            <SwipeEntryCard variant="compact" />
            <button
              onClick={() => setIsActiveCaptureOpen(true)}
              className="px-2.5 py-1 rounded-xl bg-white hover:bg-slate-50 text-[var(--taio-brand)] text-[11px] font-semibold border border-slate-200 shadow-xs flex items-center gap-1 transition-all"
              title={t('card.active_capture_title', 'Thu thập chủ động & Ghi bù')}
            >
              <span>{t('card.backfill', 'Ghi bù')}</span>
            </button>
          </div>
        </div>

        {/* Planning Fallacy & Throughput Hint (B25.4) */}
        <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
          <div className="flex items-center gap-2">
            <Lightbulb className="w-4 h-4 text-amber-500 shrink-0" />
            <span>
              <strong>{t('card.productivity_rhythm', 'Nhịp năng suất:')}</strong> {language === 'en'
                ? `You usually complete an average of ${usualDailyCapacity} tasks/day. Today has ${currentTotal} tasks ${currentTotal > usualDailyCapacity ? '(watch out for overload)' : '(well-balanced, feasible)'}.`
                : `Bạn thường hoàn thành trung bình ${usualDailyCapacity} việc/ngày. Thẻ hôm nay đang có ${currentTotal} việc ${currentTotal > usualDailyCapacity ? '(chú ý nguy cơ quá tải)' : '(vừa vặn, khả thi)'}.`}
            </span>
          </div>
          <span className="text-[11px] font-mono text-emerald-600 font-bold shrink-0">
            {doneItems.length}/{currentTotal} {t('journal.swipe.done', 'xong')} ({currentTotal > 0 ? Math.round((doneItems.length / currentTotal) * 100) : 0}%)
          </span>
        </div>

        {/* 2. Quick One-Line Add Form (Keep the Sticky-Note feel) */}
        <form onSubmit={handleAddItem} className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={newText}
                onChange={e => setNewText(e.target.value)}
                placeholder={t('card.quick_input_placeholder', 'Ghi nhanh 1 việc (nhập tên việc rồi nhấn Enter)...')}
                className={`w-full bg-white border border-slate-300 rounded-2xl pl-4 ${isPhone ? 'pr-10' : 'pr-4'} py-2.5 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-500 shadow-xs`}
              />
              {isPhone && (
                <button
                  type="button"
                  onClick={handleToggleVoice}
                  className={`absolute right-1.5 top-1.5 h-8 w-8 rounded-xl flex items-center justify-center transition-all ${
                    isVoiceListening
                      ? 'bg-rose-500 text-white animate-pulse shadow-xs ring-2 ring-rose-200'
                      : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                  }`}
                  title={isVoiceListening ? (language === 'vi' ? 'Đang nghe... bấm để dừng' : 'Listening... click to stop') : (language === 'vi' ? 'Nói để nhập việc' : 'Voice input')}
                >
                  {isVoiceListening ? <SquareIcon className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4" />}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowUnplannedOptions(!showUnplannedOptions)}
              className={`px-3 py-2.5 rounded-2xl text-xs font-semibold border transition-all ${
                newOrigin === 'unplanned_goal'
                  ? 'bg-orange-500/20 text-orange-700 border-orange-500/40'
                  : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
              }`}
              title={t('card.options', 'Tùy chọn')}
            >
              <Zap className="w-3.5 h-3.5 inline mr-1" />
              <span>{newOrigin === 'unplanned_goal' ? t('card.unplanned', 'Phát sinh') : t('card.options', 'Tùy chọn')}</span>
            </button>

            <button
              type="submit"
              className="py-2.5 px-4 rounded-2xl bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] font-bold text-xs shadow-sm flex items-center gap-1.5 taio-btn-primary"
            >
              <Plus className="w-4 h-4 text-[var(--taio-on-brand)]" />
              <span>{t('card.add', 'Thêm')}</span>
            </button>
          </div>

          {/* Unplanned on goal options drawer */}
          {showUnplannedOptions && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-2.5 animate-in fade-in shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1">
                  <label className="text-[11px] text-slate-400 font-bold uppercase block mb-1">
                    {language === 'en' ? 'Task Origin:' : 'Nguồn gốc công việc:'}
                  </label>
                  <select
                    value={newOrigin}
                    onChange={e => setNewOrigin(e.target.value as ItemOrigin)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none shadow-xs"
                  >
                    <option value="planned">{language === 'en' ? 'Planned' : 'Theo kế hoạch'}</option>
                    <option value="unplanned_goal">{language === 'en' ? 'Unplanned, supports goal' : 'Ngoài kế hoạch, có phục vụ mục tiêu'}</option>
                    <option value="interruption">{language === 'en' ? 'Interruption, non-goal' : 'Việc chen ngang ngoài mục tiêu'}</option>
                  </select>
                </div>

                <div className="flex-1">
                  <label className="text-[11px] text-slate-400 font-bold uppercase block mb-1">
                    {language === 'en' ? 'Linked Goal (Optional):' : 'Mục tiêu phục vụ (Tùy chọn):'}
                  </label>
                  <select
                    value={selectedGoalId}
                    onChange={e => setSelectedGoalId(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none shadow-xs"
                  >
                    <option value="">{language === 'en' ? 'No linked goal' : 'Ngoài mục tiêu'}</option>
                    {goals.map(g => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {newOrigin === 'unplanned_goal' && (
                <div>
                  <label className="text-[11px] text-amber-700 font-bold block mb-1">
                    {language === 'en' ? 'Which block does this displace? (Delayed):' : 'Việc này chiếm thời gian của khối nào? (Bị đẩy lùi):'}
                  </label>
                  <select
                    value={displacedBlockId}
                    onChange={e => setDisplacedBlockId(e.target.value)}
                    className="w-full bg-white border border-amber-300 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none shadow-xs"
                  >
                    <option value="">{language === 'en' ? 'Does not delay any task (use free time)' : 'Không làm lùi việc nào (dùng thời gian trống)'}</option>
                    {blocks.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.title} ({b.startTime} - {b.endTime})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </form>
      </div>

      {/* 3. The Sticky-Note Card (Tập trung & Trực quan) */}
      <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-7 shadow-sm relative overflow-hidden">
        {/* Sticky note style left accent strip */}
        <div className="absolute top-0 left-0 bottom-0 w-2 bg-amber-500" />

        <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4 pl-2">
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
              {t('card.task_list_title', `Danh sách việc trong ngày (${currentItems.length} việc)`, { count: currentItems.length })}
            </h4>
          </div>
          <span className="text-xs text-slate-500 italic">
            {t('card.task_list_hint', 'Chạm vào để gạch ngang • Việc đã xong vẫn giữ nguyên để ghi nhận thành quả')}
          </span>
        </div>

        {currentItems.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-xs">
            {language === 'en'
              ? `No tasks on daily card for ${selectedCardDate}. Type a line above to get started!`
              : `Chưa có công việc nào trên thẻ ngày ${selectedCardDate}. Hãy nhập một dòng phía trên để bắt đầu!`}
          </div>
        ) : (
          <div className="space-y-2.5 pl-2">
            {currentItems.map((item) => {
              const isDone = item.status === 'done';
              return (
                <div
                  key={item.id}
                  className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                    isDone 
                      ? 'bg-slate-50 border-slate-200 opacity-60' 
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 shadow-xs'
                  }`}
                >
                  {/* Left: Checkmark & Strike-through Text */}
                  <div 
                    onClick={() => toggleDailyCardItem(item.id)}
                    className="flex items-center gap-3 cursor-pointer flex-1 select-none"
                  >
                    <div className={`w-5 h-5 rounded-lg flex items-center justify-center border transition-all ${
                      isDone 
                        ? 'bg-emerald-500 border-emerald-500 text-white' 
                        : 'border-slate-300 hover:border-orange-500 bg-white'
                    }`}>
                      {isDone && <CheckCircle2 className="w-4 h-4 stroke-[3]" />}
                    </div>

                    <div className="flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-xs sm:text-sm font-medium ${isDone ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                          {item.text}
                        </span>

                        {/* Carry Count Badge (↻1, ↻2, ↻3) */}
                        {item.carryCount > 0 && (
                          <span 
                            className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                              item.carryCount >= 3 
                                ? 'bg-rose-50 text-rose-700 border border-rose-200' 
                                : 'bg-amber-50 text-amber-700 border border-amber-200'
                            }`}
                            title={
                              language === 'en'
                                ? `Moved ${item.carryCount} time(s)${item.originalDate ? ` · Original date: ${item.originalDate}` : ''}`
                                : `Đã dời ${item.carryCount} lần${item.originalDate ? ` · Ngày gốc: ${item.originalDate}` : ''}`
                            }
                          >
                            ↻{item.carryCount}
                          </span>
                        )}

                        {/* Origin Badge */}
                        {item.origin === 'unplanned_goal' && (
                          <span className="px-2 py-0.2 rounded-full text-[9px] font-bold bg-orange-50 text-orange-700 border border-orange-200">
                            {language === 'en' ? 'Unplanned (Goal)' : 'Ngoài KH (Có MT)'}
                          </span>
                        )}

                        {item.origin === 'interruption' && (
                          <span className="px-2 py-0.2 rounded-full text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            {language === 'en' ? 'Interruption' : 'Chen ngang'}
                          </span>
                        )}
                      </div>

                      {/* Displaced task note */}
                      {item.displacedItemTitle && (
                        <p className="text-[10px] text-amber-700 mt-0.5">
                          ↳ {language === 'en' ? 'Displaced time of:' : 'Chiếm thời gian của:'} <strong>{item.displacedItemTitle}</strong> (+{item.displacedMinutes || 45}{language === 'en' ? 'm' : 'p'})
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right: Time Slot, Goal Chip & Carry Action */}
                  <div className="flex items-center gap-2.5 shrink-0">
                    {item.start && item.end && (
                      <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">
                        {item.start} - {item.end}
                      </span>
                    )}

                    {item.goalName && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 max-w-[130px] truncate hidden md:inline">
                        {item.goalName}
                      </span>
                    )}

                    {/* Carry over button if not done */}
                    {!isDone && (
                      <button
                        onClick={() => carryOverItem(item.id, 'tomorrow')}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-slate-100 transition-colors"
                        title={language === 'en' ? 'Move task to tomorrow (Bullet Journal Migration)' : 'Dời việc sang ngày mai (Bullet Journal Migration)'}
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

      </div>

      {/* 4. Work Diary Insights (B25.4) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-400">
              {language === 'en' ? 'Done Today' : 'Đã xong hôm nay'}
            </span>
            <p className="text-2xl font-bold text-emerald-600 mt-1">
              {doneItems.length} {language === 'en' ? 'tasks' : 'việc'}
            </p>
          </div>
          <CheckCircle2 className="w-7 h-7 text-emerald-500/20" />
        </div>

        <div className="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-400">
              {language === 'en' ? 'Migrated Tasks' : 'Việc đã dời'}
            </span>
            <p className="text-2xl font-bold text-amber-600 mt-1">
              {currentItems.filter(i => i.carryCount > 0).length} {language === 'en' ? 'tasks' : 'việc'}
            </p>
          </div>
          <RotateCw className="w-7 h-7 text-amber-500/20" />
        </div>

        <div className="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-400">
              {language === 'en' ? 'Unplanned (on goal)' : 'Ngoài kế hoạch (có mục tiêu)'}
            </span>
            <p className="text-2xl font-bold text-[var(--taio-brand)] mt-1">
              {currentItems.filter(i => i.origin === 'unplanned_goal').length} {language === 'en' ? 'tasks' : 'việc'}
            </p>
          </div>
          <Zap className="w-7 h-7 text-red-500/20" />
        </div>
      </div>

    </div>
  );
};
