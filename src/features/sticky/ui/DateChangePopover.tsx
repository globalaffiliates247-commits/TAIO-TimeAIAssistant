'use client';
import React, { useState, useEffect, useRef } from 'react';
import { Calendar, X } from 'lucide-react';
import { getDeviceCalendarDate } from '@/core/clock';
import { getPreviousDay, getNextCalendarDate } from '@/features/dayclose';
import { useT } from '@/i18n/useT';

interface DateChangePopoverProps {
  currentDate: string;
  language: 'vi' | 'en' | string;
  onSelectDate: (targetDate: string) => void;
  onClose: () => void;
  title?: string;
  className?: string;
}

const fmtShort = (d: string) => {
  const parts = d.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : d;
};

export const DateChangePopover: React.FC<DateChangePopoverProps> = ({
  currentDate,
  onSelectDate,
  onClose,
  title,
  className = '',
}) => {
  const { t } = useT();
  const today = getDeviceCalendarDate();
  const yesterday = getPreviousDay(today);
  const tomorrow = getNextCalendarDate(today);
  const [pickedDate, setPickedDate] = useState(currentDate || today);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onClose]);

  const shortcuts = [
    { label: t('journal:dateChange.yesterday', 'Hôm qua'), date: yesterday },
    { label: t('journal:dateChange.today', 'Hôm nay'), date: today },
    { label: t('journal:dateChange.tomorrow', 'Ngày mai'), date: tomorrow },
  ];

  return (
    <div
      ref={ref}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`z-50 bg-white border border-slate-200 rounded-2xl shadow-2xl p-3 w-64 text-slate-800 space-y-2.5 ${className}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-amber-600" />
          <span>{title || t('journal:dateChange.moveToDate', 'Đổi sang ngày')}</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-0.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Quick shortcuts: Yesterday · Today · Tomorrow */}
      <div className="grid grid-cols-3 gap-1">
        {shortcuts.map((s) => {
          const isCurrent = s.date === currentDate;
          return (
            <button
              key={s.date}
              type="button"
              disabled={isCurrent}
              onClick={() => {
                onSelectDate(s.date);
                onClose();
              }}
              className={`px-1.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors text-center ${
                isCurrent
                  ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                  : 'bg-amber-50/70 hover:bg-amber-100 text-amber-900 border-amber-200/80 cursor-pointer'
              }`}
            >
              <div>{s.label}</div>
              <div className="text-[10px] font-normal opacity-75">{fmtShort(s.date)}</div>
            </button>
          );
        })}
      </div>

      {/* Any date picker (past or future) */}
      <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
        <input
          type="date"
          value={pickedDate}
          onChange={(e) => setPickedDate(e.target.value)}
          className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 text-slate-800 outline-none focus:bg-white focus:border-amber-400"
        />
        <button
          type="button"
          disabled={!pickedDate || pickedDate === currentDate}
          onClick={() => {
            if (pickedDate && pickedDate !== currentDate) {
              onSelectDate(pickedDate);
              onClose();
            }
          }}
          className="px-2.5 py-1.5 rounded-xl bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] disabled:opacity-40 text-[var(--taio-on-brand)] text-xs font-bold cursor-pointer shrink-0"
        >
          {t('journal:dateChange.move', 'Chuyển')}
        </button>
      </div>
    </div>
  );
};
