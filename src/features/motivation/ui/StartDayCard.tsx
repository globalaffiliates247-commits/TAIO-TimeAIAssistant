// TAIO Time App — "Bắt đầu ngày" Card (PRD FEATURE v0.3.31 Part C & v0.3.33 Part B)
'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '@/context/AppContext';
import { useT } from '@/i18n/useT';
import {
  MotivationQuote,
  MotivationSettings,
} from '../model/types';
import {
  loadUserMotivationState,
  loadMotivationSettings,
  loadServerQuotesCache,
  getAllQuotes,
  getRecent7DaysQuoteIds,
} from '../model/motivationStore';
import { pickQuote } from '../model/pickQuote';
import { quoteRegistry } from '../model/quoteRegistry';
import { getDeviceCalendarDate } from '@/core/clock';
import { getPreviousDay, isDayClosed, isDayHandled } from '@/features/dayclose';
import { openStickyBoard, ensureDayStickiesForDates } from '@/features/sticky';
import { Lightbulb, ArrowRight, X, Clock, Plus } from 'lucide-react';
import { AuthorAvatar } from './AuthorAvatar';
import { getStorageItemSync, setStorageItemSync } from '@/core/storage/durableStorage';

const STORAGE_KEY_START_DAY_SEEN = 'taio_start_day_card_seen';
const STORAGE_KEY_PAST_CLOSE_PROMPTED = 'taio_start_day_past_close_prompted';

export const StartDayCard: React.FC<{ onOpenTodaySheet?: () => void }> = ({ onOpenTodaySheet }) => {
  const { 
    language, 
    palette, 
    goals, 
    dailyCardItems, 
    closedDays, 
    markDayClosed, 
    skipDayClose,
    carryOverItem, 
    setCloseDayModalOpen,
    openCloseDayModalForDate,
    addDailyCardItem
  } = useApp();
  const { t } = useT();
  const isCool = palette === 'cool' || palette === 'bright-blue' || palette === 'calm-blue';

  const [visible, setVisible] = useState(false);
  const [quote, setQuote] = useState<MotivationQuote | null>(null);
  const [firstTaskText, setFirstTaskText] = useState('');

  const today = getDeviceCalendarDate();
  const yesterday = getPreviousDay(today);
  const yesterdayClosed = isDayClosed(closedDays, yesterday);
  const yesterdayHandled = isDayHandled(closedDays, yesterday);
  const [pastPromptDismissedDate, setPastPromptDismissedDate] = useState<string>(() =>
    getStorageItemSync<string>(STORAGE_KEY_PAST_CLOSE_PROMPTED, '')
  );

  const yesterdayItems = useMemo(() => {
    return (dailyCardItems || []).filter(i => i.date === yesterday && i.status !== 'dropped');
  }, [dailyCardItems, yesterday]);

  const unfinishedYesterday = useMemo(() => {
    return yesterdayItems.filter(i => i.status !== 'done' && i.status !== 'auto_done');
  }, [yesterdayItems]);

  // B2.4: If yesterday had tasks and all were completed, auto-close yesterday silently
  useEffect(() => {
    if (!yesterdayClosed && yesterdayItems.length > 0 && unfinishedYesterday.length === 0) {
      markDayClosed(yesterday, 'auto');
    }
  }, [yesterdayClosed, yesterdayItems.length, unfinishedYesterday.length, yesterday, markDayClosed]);

  const todayItems = useMemo(() => {
    return (dailyCardItems || []).filter(i => i.date === today && i.status !== 'dropped');
  }, [dailyCardItems, today]);

  const hasTodayTasks = todayItems.length > 0;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const settings: MotivationSettings = loadMotivationSettings();
    if (!settings.enabled) return;

    // Check if seen today (PRD v0.3.55 Part B: full day dismiss, no 2-hour snooze)
    const seenDate = getStorageItemSync<string>(STORAGE_KEY_START_DAY_SEEN, '');
    const hasUnfinishedPrompt = !yesterdayClosed && unfinishedYesterday.length > 0;
    const shouldAskMorningTask = !hasTodayTasks;

    // Permanently dismissed for the day if user clicked "Bắt đầu" or "Bỏ qua"
    if (seenDate === today) {
      return;
    }

    const userState = loadUserMotivationState();
    const serverQuotes = loadServerQuotesCache();
    const allQuotes = getAllQuotes(serverQuotes, userState.customQuotes);

    // Find first active goal to prioritize related quote
    const activeGoal = (goals || []).find(g => (g.progressPercent ?? 0) < 100);

    const recentIds = getRecent7DaysQuoteIds(userState.recentQuoteIds);
    const activeExcludes = quoteRegistry.getActiveQuoteIds('start_day_card');
    const picked = pickQuote({
      quotes: allQuotes,
      context: 'start_day',
      lang: language,
      favorites: userState.favorites,
      pinnedQuoteId: userState.pinnedQuoteId,
      activeGoalName: activeGoal?.name,
      activeGoalId: activeGoal?.id,
      recentQuoteIds: recentIds,
      excludeQuoteIds: activeExcludes,
    });

    if (picked) {
      setQuote(picked);
      quoteRegistry.register('start_day_card', picked.id);
      setVisible(true);
    } else if (hasUnfinishedPrompt || shouldAskMorningTask) {
      quoteRegistry.unregister('start_day_card');
      setVisible(true);
    } else {
      quoteRegistry.unregister('start_day_card');
    }
  }, [language, goals, yesterdayClosed, unfinishedYesterday.length, hasTodayTasks, today]);

  useEffect(() => {
    return () => {
      quoteRegistry.unregister('start_day_card');
    };
  }, []);

  // PRD v0.3.55 Part B: "Bỏ qua" / "Skip" marks full day seen immediately, no 2-hour snooze
  const handleDismiss = () => {
    setStorageItemSync(STORAGE_KEY_START_DAY_SEEN, today);
    quoteRegistry.unregister('start_day_card');
    setVisible(false);
  };

  // PRD v0.3.54 Part G: "Bắt đầu" marks day seen permanently and opens today sheet
  const handleStart = () => {
    setStorageItemSync(STORAGE_KEY_START_DAY_SEEN, today);
    quoteRegistry.unregister('start_day_card');
    setVisible(false);
    if (onOpenTodaySheet) {
      onOpenTodaySheet();
    }
  };

  const handleContinueYesterdayTasks = () => {
    unfinishedYesterday.forEach(item => carryOverItem(item.id, 'today'));
    markDayClosed(yesterday, 'manual');
  };

  const handleAddFirstTask = () => {
    if (!firstTaskText.trim()) return;
    addDailyCardItem({
      text: firstTaskText.trim(),
      date: today,
      origin: 'planned',
    });
    setFirstTaskText('');
  };

  if (!visible) return null;

  return (
    <div
      className={`relative mb-4 p-4 rounded-2xl border transition-all shadow-sm ${
        isCool
          ? 'bg-gradient-to-br from-blue-50/90 to-indigo-50/70 border-blue-200/80'
          : 'bg-gradient-to-br from-amber-50/90 to-orange-50/70 border-amber-200/80'
      }`}
    >
      {/* Close button */}
      <button
        onClick={handleDismiss}
        className="absolute top-3 right-3 p-1 rounded-full text-neutral-500 hover:text-neutral-800 hover:bg-black/5 transition-colors"
        title={t('common.close', 'Bỏ qua')}
      >
        <X size={15} />
      </button>

      {/* Header pill */}
      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--taio-brand)] mb-2">
        <Lightbulb size={14} className="text-[var(--taio-brand)]" />
        <span>{t('motivation.startDayTitle', 'Bắt đầu ngày')}</span>
      </div>

      {/* Part E5-E8: Unclosed past day banner (shown max once per past date, separate from carry-over) */}
      {!yesterdayHandled && yesterdayItems.length > 0 && pastPromptDismissedDate !== yesterday && (
        <div className="mb-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs">
          <div className="font-semibold text-amber-900">
            {t('dayclose.startDayPastUnclosed', {
              count: unfinishedYesterday.length,
              defaultValue: unfinishedYesterday.length > 0
                ? `Hôm qua chưa khép · còn ${unfinishedYesterday.length} việc đang chờ`
                : 'Hôm qua chưa khép lại',
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setStorageItemSync(STORAGE_KEY_PAST_CLOSE_PROMPTED, yesterday);
                setPastPromptDismissedDate(yesterday);
                openCloseDayModalForDate(yesterday);
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
            >
              {t('dayclose.fastCloseBtn', 'Khép nhanh')}
            </button>
            <button
              type="button"
              onClick={() => {
                setStorageItemSync(STORAGE_KEY_PAST_CLOSE_PROMPTED, yesterday);
                setPastPromptDismissedDate(yesterday);
                ensureDayStickiesForDates([yesterday]);
                openStickyBoard(yesterday, `day-${yesterday}`);
              }}
              className="px-3 py-1.5 rounded-lg bg-white/80 hover:bg-white text-slate-700 text-xs font-semibold border border-amber-500/30 transition-colors cursor-pointer"
            >
              {t('dayclose.viewJournalBtn', 'Xem nhật ký')}
            </button>
            <button
              type="button"
              onClick={() => {
                setStorageItemSync(STORAGE_KEY_PAST_CLOSE_PROMPTED, yesterday);
                setPastPromptDismissedDate(yesterday);
                skipDayClose(yesterday);
              }}
              className="px-2.5 py-1.5 text-slate-500 hover:text-slate-800 text-xs font-medium transition-colors cursor-pointer"
            >
              {t('dayclose.skipThisDay', 'Bỏ qua ngày này')}
            </button>
          </div>
        </div>
      )}

      {/* Quote text if available */}
      {quote && (
        <>
          <div className="text-sm sm:text-base font-normal italic text-slate-800 leading-relaxed pr-6">
            "{quote.text}"
          </div>

          {quote.author && (
            <div className="mt-2 flex items-center justify-end gap-1.5 text-xs text-slate-600 not-italic font-medium">
              <AuthorAvatar author={quote.author} avatarUrl={quote.authorAvatar} size={20} />
              <span>— {quote.author}</span>
            </div>
          )}
        </>
      )}

      {/* Part B2 #4c: Morning Top Task prompt if not answered last night */}
      {!hasTodayTasks && (
        <div className="mt-3 pt-3 border-t border-slate-200/60 text-xs">
          <label className="block font-bold text-slate-800 mb-1.5">
            {language === 'vi' ? 'Sáng nay, bạn làm gì đầu tiên?' : "What's your #1 task first thing this morning?"}
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              enterKeyHint="done"
              value={firstTaskText}
              onChange={e => setFirstTaskText(e.target.value)}
              onBlur={() => {
                if (firstTaskText.trim()) handleAddFirstTask();
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') handleAddFirstTask();
              }}
              placeholder={language === 'vi' ? 'Nhập việc bạn muốn làm đầu tiên...' : 'Enter your first task...'}
              className="flex-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              onClick={handleAddFirstTask}
              disabled={!firstTaskText.trim()}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold text-xs disabled:opacity-40 transition-colors"
            >
              <Plus size={13} />
              <span>{language === 'vi' ? 'Ghi việc' : 'Add'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Action buttons */}
      <div className="mt-3.5 flex items-center justify-end gap-2">
        <button
          onClick={handleDismiss}
          className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
        >
          {t('common.skip', 'Bỏ qua')}
        </button>
        <button
          onClick={handleStart}
          className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold shadow-xs transition-transform active:scale-95 ${
            isCool
              ? 'bg-blue-600 hover:bg-blue-700 text-white'
              : 'bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] taio-btn-primary'
          }`}
        >
          <span>{t('motivation.startDayBtn', 'Bắt đầu')}</span>
          <ArrowRight size={13} />
        </button>
      </div>
    </div>
  );
};
