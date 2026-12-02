'use client';
// PRD B34 v0.3.26: "Chưa phân loại". Rows stay quiet (title + one chevron); the next-step choices
// appear only for the selected row, all in one neutral style.
import React, { useState, useMemo, useRef } from 'react';
import { useApp } from '@/context/AppContext';
import { getDeviceCalendarDate } from '@/core/clock';
import { countSwipeDeck } from '@/domain/swipeDeck';
import { GoalPicker } from '@/features/goals';
import { useT } from '@/i18n/useT';

const chip = 'h-8 px-3 rounded-full bg-white border border-[#DCD6C6] text-[#4A463A] text-[12.5px] font-medium flex items-center gap-1 hover:bg-[#F7F5EF]';

const Chevron = () => (
  <span className="w-7 h-7 shrink-0 rounded-full border border-[#DCD6C6] flex items-center justify-center">
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#8E897A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
  </span>
);

export const UnsortedSection: React.FC = () => {
  const { inbox, dailyCardItems, backlogCards, addInboxItem, updateInboxItem, processInboxItem, addDailyCardItem, setIsSwipeModalOpen } = useApp();
  const { t } = useT();
  const pending = inbox.filter(i => i.status === 'inbox');
  const [selected, setSelected] = useState<string | null>(null);
  const [pickerItemId, setPickerItemId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const lastAddTodayRef = useRef<{ id: string; at: number }>({ id: '', at: 0 });

  // Unified swipe deck count (A2.4 & A3.4)
  const totalDeckCount = useMemo(() => {
    return countSwipeDeck(dailyCardItems, inbox as any, backlogCards, getDeviceCalendarDate());
  }, [dailyCardItems, inbox, backlogCards]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-xl font-extrabold text-[#2B2A26]">{t('basket.unsorted', 'Chưa xử lý')}</h3>
          <p className="text-[13px] text-[#6B6658]">{t('basket.unsorted_desc', 'Việc vừa ghi, chưa có ước lượng, hạn chót hoặc mục tiêu')}</p>
        </div>
        {totalDeckCount > 0 && (
          <button onClick={() => setIsSwipeModalOpen(true)} className="h-10 px-4 rounded-xl bg-[#2B2A26] hover:bg-[#3D3A34] text-white text-sm font-semibold shrink-0 transition-colors">
            {t('swipe.swipeNow', 'Quẹt thẻ ngay')} ({totalDeckCount})
          </button>
        )}
      </div>

      <input
        value={draft}
        enterKeyHint="done"
        onChange={e => setDraft(e.target.value)}
        onBlur={() => {
          if (draft.trim()) {
            addInboxItem({ title: draft.trim(), source: 'quick' });
            setDraft('');
          }
        }}
        onKeyDown={e => { if (e.key === 'Enter' && draft.trim()) { addInboxItem({ title: draft.trim(), source: 'quick' }); setDraft(''); } }}
        placeholder={t('basket.quick_placeholder', 'Ghi một việc vừa nghĩ ra, Enter để thêm…')}
        className="h-11 rounded-xl bg-white border border-[#E8E3D6] px-3.5 text-[15px] text-[#2B2A26] placeholder:text-[#A39E8E] outline-none focus:border-[#B9B29E]"
      />

      {pending.length === 0 ? (
        <p className="text-sm text-[#8E897A] py-6 text-center">{t('basket.empty', 'Rổ đang trống. Nghĩ ra việc gì cứ thả vào đây.')}</p>
      ) : (
        <div className="bg-white rounded-2xl border border-[#E8E3D6] overflow-hidden">
          {pending.map((it, idx) => {
            const isSel = selected === it.id;
            return (
              <div key={it.id}
                className={`px-4 py-3 flex flex-col gap-2.5 ${idx < pending.length - 1 ? 'border-b border-[#F0ECE2]' : ''} ${isSel ? 'bg-[#FBF9F3] shadow-[inset_3px_0_0_#2B2A26]' : ''}`}>
                <button className="flex items-center gap-3 text-left w-full" onClick={() => setSelected(isSel ? null : it.id)}>
                  <span className="flex-1 min-w-0 text-[15px] text-[#2B2A26]">{it.title}</span>
                  {it.linkedGoalName && <span className="hidden sm:inline text-xs text-[#A39E8E] truncate max-w-[40%]">{it.linkedGoalName}</span>}
                  {!isSel && <Chevron />}
                </button>
                {isSel && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs text-[#8E897A] mr-1">{t('basket.next_step', 'Bước tiếp theo:')}</span>
                    {(it.estimatedMinutes ?? 99) <= 2 && <button className={chip} onClick={() => processInboxItem(it.id, 'done_2min')}>{t('basket.do_now_2min', 'Làm luôn (2 phút)')}</button>}
                    <button className={chip} onClick={() => {
                      const now = Date.now();
                      if (lastAddTodayRef.current.id === it.id && now - lastAddTodayRef.current.at < 500) return;
                      lastAddTodayRef.current = { id: it.id, at: now };
                      addDailyCardItem({ text: it.title, date: getDeviceCalendarDate(), goalId: it.linkedGoalId, goalName: it.linkedGoalName, groupId: it.groupId });
                      processInboxItem(it.id, 'schedule', { quadrant: 2 });
                    }}>{t('basket.add_to_today', 'Đưa vào hôm nay')}</button>
                    <button className={chip} onClick={() => processInboxItem(it.id, 'schedule', { quadrant: 2 })}>{t('basket.schedule', 'Lên lịch')}</button>
                    <div className="relative inline-block">
                      <button
                        type="button"
                        className={chip}
                        onClick={() => setPickerItemId(pickerItemId === it.id ? null : it.id)}
                      >
                        {it.linkedGoalName ? t('basket.linked_goal', { goal: it.linkedGoalName, defaultValue: `Mục tiêu: ${it.linkedGoalName}` }) : t('basket.link_goal', 'Gắn mục tiêu')}
                      </button>
                      {pickerItemId === it.id && (
                        <GoalPicker
                          currentGoalId={it.linkedGoalId}
                          onSelect={(gId, gName) => {
                            updateInboxItem(it.id, { linkedGoalId: gId, linkedGoalName: gName });
                            setPickerItemId(null);
                          }}
                          onClose={() => setPickerItemId(null)}
                          className="left-0 top-full mt-1"
                        />
                      )}
                    </div>
                    <button className={chip} onClick={() => processInboxItem(it.id, 'delegate')}>{t('basket.delegate', 'Giao người khác')}</button>
                    <button className={chip} onClick={() => processInboxItem(it.id, 'drop')}>{t('basket.drop', 'Bỏ')}</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="text-[12.5px] text-[#6B6658] flex items-center gap-2"><Chevron /> {t('basket.tap_hint', 'Chạm một việc để xem bước tiếp theo.')}</p>
    </div>
  );
};
