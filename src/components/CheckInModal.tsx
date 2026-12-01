'use client';

import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { 
  CalendarCheck,
  ArrowRight,
  Inbox,
  X,
  Clock,
  Settings
} from 'lucide-react';
import { TimeboxEndCard, ResultEndCard } from '@/features/checkin';
import { SnoozePicker, type SnoozeOption } from '@/features/snooze';
import { updateScheduleEntry } from '@/features/tasks';
import { evaluateDayClosePromptAction, formatDayCloseTitle } from '@/features/dayclose';
import { useT } from '@/i18n/useT';
import { getDeviceCalendarDate, getDeviceTimeMinutes, timeToMinutes, minutesToTime } from '@/core/clock';

export const CheckInModal: React.FC = () => {
  const { t } = useT();
  const { 
    checkInModalOpen, 
    setCheckInModalOpen, 
    checkInBlock, 
    handleCheckInAnswer,
    blocks,
    dailyCardItems,
    updateDailyCardItem,
    setBlocks,
    setCloseDayModalOpen,
    openCloseDayModalForDate,
    setInboxModalOpen,
    currentBlock,
    language,
    showToast,
    setIsProfileModalOpen,
    snoozeBlock,
    skipDayClose,
    dayCloseOverrides,
    dayCloseConfig,
    profile,
  } = useApp();

  const [isSnoozePickerOpen, setIsSnoozePickerOpen] = useState(false);
  const [earlyConfirmOpen, setEarlyConfirmOpen] = useState(false);

  if (!checkInModalOpen || !checkInBlock) return null;

  const todayStr = getDeviceCalendarDate();
  const forDate = checkInBlock.date || todayStr;
  const isPastDayPrompt = forDate < todayStr;
  const forDateTasks = dailyCardItems.filter(i => i.date === forDate && i.status !== 'dropped' && i.status !== 'carried');
  const waitingTasks = forDateTasks.filter(i => i.status !== 'done' && i.status !== 'auto_done');
  const doneCountForDate = forDateTasks.filter(i => i.status === 'done' || i.status === 'auto_done').length;
  const waitingCount = waitingTasks.length;
  const estMinutes = Math.max(2, Math.min(15, Math.ceil(waitingCount * 0.7) + 2));

  const isDayCloseBlock = checkInBlock.id === 'b-user-dayclose' || checkInBlock.id === 'b-ritual-close';
  const todaySnoozeCount = isDayCloseBlock
    ? (dayCloseOverrides?.[forDate]?.count || checkInBlock.snoozeCount || 0)
    : (checkInBlock.snoozeCount || (checkInBlock as any).snoozeHistory?.length || 0);

  const handleSnoozeAction = (opt: SnoozeOption) => {
    setIsSnoozePickerOpen(false);
    if (isDayCloseBlock) {
      handleDayCloseDecision('snooze', opt);
      return;
    }
    snoozeBlock(checkInBlock.id, opt);
    setCheckInModalOpen(false);
  };

  const handleDayCloseDecision = (action: 'close_now' | 'snooze' | 'skip', opt?: SnoozeOption) => {
    const nowMins = getDeviceTimeMinutes();
    const closeTargetMins = dayCloseConfig.enabled ? timeToMinutes(dayCloseConfig.time || '22:30') : 21 * 60 + 30;
    const bedtimeMins = timeToMinutes(profile?.personalAnchors?.windDownTime || '22:30');
    const decision = evaluateDayClosePromptAction({
      forDate,
      today: todayStr,
      nowMins,
      closeTargetMins,
      bedtimeMins,
      action,
    });

    if (decision.askEarlyCloseConfirm) {
      setEarlyConfirmOpen(true);
      return;
    }
    if (decision.writeSnoozeToToday && opt) {
      snoozeBlock(checkInBlock.id, { ...opt, forDate: todayStr });
    } else if (decision.writeSnoozeToPastReminderDate && opt) {
      snoozeBlock(checkInBlock.id, { ...opt, forDate: decision.writeSnoozeToPastReminderDate });
    }
    if (decision.markSkippedDate) {
      skipDayClose(decision.markSkippedDate);
    }
    if (decision.closePromptModal) {
      setIsSnoozePickerOpen(false);
      setEarlyConfirmOpen(false);
      setCheckInModalOpen(false);
    }
    if (decision.openCloseDayForDate) {
      openCloseDayModalForDate(decision.openCloseDayForDate);
    }
  };

  // Case 1: Only the Day Close block enters the "Khép lại ngày" flow (Part E2/E3/G1)
  if (isDayCloseBlock) {
    const promptTitle = isPastDayPrompt
      ? formatDayCloseTitle(forDate, language === 'vi')
      : t('dayclose.promptTodayTitle', 'Đến giờ khép lại hôm nay');
    return (
      <div className="fixed app-bottom-sheet-safe z-[100] bg-black/40 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-200">
        <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-3xl w-full max-w-lg shadow-2xl p-6 text-slate-900 border-t border-orange-500/30 sm:border relative">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-orange-600 flex items-center gap-1.5">
              <CalendarCheck className="w-4 h-4" />
              <span>{formatDayCloseTitle(forDate, language === 'vi')}</span>
            </span>
            <button 
              onClick={() => {
                setCheckInModalOpen(false);
                setIsSnoozePickerOpen(false);
                setEarlyConfirmOpen(false);
              }} 
              className="text-slate-400 hover:text-slate-700 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-3 mb-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-xl font-bold text-slate-900">
                  {promptTitle}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isPastDayPrompt
                    ? t('dayclose.pastPromptSub', {
                        count: waitingCount,
                        defaultValue: `Nhắc từ hôm trước · còn ${waitingCount} việc dở`,
                      })
                    : t('dayclose.todayPromptSub', {
                        mins: estMinutes,
                        count: waitingCount,
                        defaultValue: `khoảng ${estMinutes} phút · ${waitingCount} việc đang chờ`,
                      })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCheckInModalOpen(false);
                  setIsProfileModalOpen(true);
                }}
                className="text-[11px] text-amber-700 hover:text-amber-800 font-semibold hover:underline shrink-0"
                title={t('dayclose.changeTimeTitle', 'Cài đặt giờ khép ngày')}
              >
                {t('dayclose.changeTime', 'Đổi giờ nhắc khép ngày')}
              </button>
            </div>

            <p className="text-xs text-slate-700 leading-relaxed">
              {t('dayclose.promptBody', 'Xem lại việc còn dở và chọn việc đầu tiên cho sáng mai, để tối nay nghỉ cho thảnh thơi.')}
            </p>

            <div className="p-3 rounded-2xl bg-slate-100/60 border border-slate-200/60 text-xs text-slate-700 flex items-center justify-between">
              <span>{t('dayclose.doneLabel', 'Đã hoàn thành:')} <strong>{doneCountForDate} {t('dayclose.tasksUnit', 'việc')}</strong></span>
              <span>{t('dayclose.waitingLabel', 'Việc còn chờ:')} <strong>{waitingCount} {t('dayclose.tasksUnit', 'việc')}</strong></span>
            </div>

            {earlyConfirmOpen && (
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 space-y-2 text-xs text-amber-950">
                <p className="font-semibold">
                  {t('dayclose.earlyPromptConfirm', {
                    time: dayCloseConfig.time || '22:30',
                    defaultValue: `Chưa tới giờ khép (${dayCloseConfig.time || '22:30'}). Khép sớm bây giờ?`,
                  })}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEarlyConfirmOpen(false);
                      setCheckInModalOpen(false);
                      openCloseDayModalForDate(forDate);
                    }}
                    className="flex-1 py-2 px-3 rounded-xl bg-[var(--taio-brand)] text-[var(--taio-on-brand)] font-bold cursor-pointer"
                  >
                    {t('dayclose.closeEarlyBtn', 'Khép sớm')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEarlyConfirmOpen(false);
                      setCheckInModalOpen(false);
                    }}
                    className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                  >
                    {t('dayclose.keepUntilTonight', 'Để tối nay')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {isSnoozePickerOpen ? (
            <div className="mb-4">
              <SnoozePicker
                isDayClose={true}
                activeRunningTask={currentBlock}
                snoozeCount={todaySnoozeCount}
                language={language as 'vi' | 'en'}
                onSnooze={handleSnoozeAction}
                onClose={() => setIsSnoozePickerOpen(false)}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex gap-2.5">
                <button
                  onClick={() => handleDayCloseDecision('close_now')}
                  className="flex-1 py-3 px-4 rounded-2xl bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] font-bold text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer transition-colors taio-btn-primary"
                >
                  <span>{t('dayclose.wrapUpNow', 'Khép ngày bây giờ')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setIsSnoozePickerOpen(true)}
                  className="py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
                >
                  {t('dayclose.snooze', 'Dời…')}
                </button>
              </div>
              {isPastDayPrompt && (
                <button
                  type="button"
                  onClick={() => handleDayCloseDecision('skip')}
                  className="w-full py-2 text-center text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {t('dayclose.skipThisDay', 'Bỏ qua ngày này')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Case 2: Meeting Block (PRD v0.20 B9 - Ends silently with Inbox prompt)
  if (checkInBlock.blockKind === 'meeting') {
    return (
      <div className="fixed app-bottom-sheet-safe z-[100] bg-black/40 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-200">
        <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-3xl w-full max-w-lg shadow-2xl p-6 text-slate-900 border-t border-purple-500/30 sm:border">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-purple-400">
              Khung giờ họp kết thúc
            </span>
            <button onClick={() => setCheckInModalOpen(false)} className="text-slate-500 hover:text-slate-900">
              <X className="w-4 h-4" />
            </button>
          </div>

          <h3 className="text-lg font-bold text-slate-900 mb-1">{checkInBlock.title}</h3>
          <p className="text-xs text-slate-700 mb-5">
            Cuộc họp đã kết thúc. Bạn có cần ghi nhanh hành động tiếp theo (Action Item) vào Rổ việc không?
          </p>

          <div className="space-y-2.5">
            <button
              onClick={() => {
                setCheckInModalOpen(false);
                setInboxModalOpen(true);
              }}
              className="w-full py-3 px-4 rounded-2xl bg-purple-600 hover:bg-purple-500 text-slate-900 font-bold text-xs flex items-center justify-center gap-2 shadow-lg"
            >
              <Inbox className="w-4 h-4" />
              <span>Ghi nhận hành động kế tiếp vào Rổ việc (Inbox)</span>
            </button>
            <button
              onClick={() => handleCheckInAnswer('done')}
              className="w-full py-2.5 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
            >
              Không có gì phát sinh, đánh dấu xong
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Case 3: Standard Task
  // Rule A2: Acceptance criteria only exist if user typed them for until_done_* tasks.
  const hasUserDod = Boolean(checkInBlock.dodChecklist && checkInBlock.dodChecklist.length > 0);
  const isResultEnd = (
    checkInBlock.taskEndType === 'until_done_pausable' || 
    checkInBlock.taskEndType === 'until_done_atomic'
  ) && hasUserDod;

  const handleUpdateBlockNotes = (blockId: string, notes: string) => {
    updateScheduleEntry(
      blockId,
      { notes },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );
  };

  if (isResultEnd) {
    return (
      <ResultEndCard
        checkInBlock={checkInBlock}
        waitingCount={waitingCount}
        onClose={() => setCheckInModalOpen(false)}
        onAnswer={handleCheckInAnswer}
        onSnooze={handleSnoozeAction}
        snoozeCount={todaySnoozeCount}
        onUpdateBlockNotes={handleUpdateBlockNotes}
      />
    );
  }

  return (
    <TimeboxEndCard
      checkInBlock={checkInBlock}
      waitingCount={waitingCount}
      onClose={() => setCheckInModalOpen(false)}
      onAnswer={handleCheckInAnswer}
      onSnooze={handleSnoozeAction}
      snoozeCount={todaySnoozeCount}
    />
  );
};
