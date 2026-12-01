// PRD v0.3.61 Part E & G: Pure Decision Gate for Day-Close Prompt Actions
export type DayClosePromptButton = 'close_now' | 'snooze' | 'skip';

export interface DayClosePromptInput {
  forDate: string;          // Date attached to the CheckInModal prompt
  today: string;            // Current calendar date
  nowMins: number;          // Current minutes of day
  closeTargetMins: number;  // Configured day close time in minutes (default 21:30 = 1290)
  bedtimeMins: number;      // Configured windDown/bedtime in minutes (default 22:30 or 23:00)
  action: DayClosePromptButton;
}

export interface DayClosePromptDecision {
  openCloseDayForDate: string | null;       // Opens CloseDayModal locked to this date
  askEarlyCloseConfirm: boolean;            // True if forDate === today && nowMins < closeTargetMins && action === 'close_now'
  writeSnoozeToToday: boolean;              // Modifies dayCloseOverrides[today]
  writeSnoozeToPastReminderDate: string | null; // Modifies pendingDayCloseReminders[forDate]
  markSkippedDate: string | null;           // Marks closedDays[forDate] as skipped
  keepTodayReminderIntact: boolean;         // Today's normal evening reminder remains untouched
  closePromptModal: boolean;
}

/**
 * Pure Decision Table (PRD v0.3.61 Part G2 & G6):
 * Guarantees that handling a past-day prompt NEVER overwrites today's reminder,
 * and clicking actions before the scheduled close window never quietly ruins today's schedule.
 */
export function evaluateDayClosePromptAction(input: DayClosePromptInput): DayClosePromptDecision {
  const { forDate, today, nowMins, closeTargetMins, action } = input;
  const isPastDay = forDate < today;
  const isBeforeWindowToday = forDate === today && nowMins < closeTargetMins;

  // Case 1: Past date prompt (`forDate < today`)
  if (isPastDay) {
    if (action === 'close_now') {
      return {
        openCloseDayForDate: forDate,
        askEarlyCloseConfirm: false,
        writeSnoozeToToday: false,
        writeSnoozeToPastReminderDate: null,
        markSkippedDate: null,
        keepTodayReminderIntact: true,
        closePromptModal: true,
      };
    }
    if (action === 'snooze') {
      return {
        openCloseDayForDate: null,
        askEarlyCloseConfirm: false,
        writeSnoozeToToday: false,
        writeSnoozeToPastReminderDate: forDate,
        markSkippedDate: null,
        keepTodayReminderIntact: true,
        closePromptModal: true,
      };
    }
    // action === 'skip'
    return {
      openCloseDayForDate: null,
      askEarlyCloseConfirm: false,
      writeSnoozeToToday: false,
      writeSnoozeToPastReminderDate: null,
      markSkippedDate: forDate,
      keepTodayReminderIntact: true,
      closePromptModal: true,
    };
  }

  // Case 2: Today's date, BEFORE configured close window (`nowMins < closeTargetMins`)
  if (isBeforeWindowToday) {
    if (action === 'close_now') {
      return {
        openCloseDayForDate: null, // Must confirm first!
        askEarlyCloseConfirm: true,
        writeSnoozeToToday: false,
        writeSnoozeToPastReminderDate: null,
        markSkippedDate: null,
        keepTodayReminderIntact: true,
        closePromptModal: false,
      };
    }
    // snooze or skip before window: keep today's standard 21:30 reminder intact, just close modal
    return {
      openCloseDayForDate: null,
      askEarlyCloseConfirm: false,
      writeSnoozeToToday: false,
      writeSnoozeToPastReminderDate: null,
      markSkippedDate: null,
      keepTodayReminderIntact: true,
      closePromptModal: true,
    };
  }

  // Case 3: Today's date inside or past close window (`nowMins >= closeTargetMins`)
  if (action === 'close_now') {
    return {
      openCloseDayForDate: today,
      askEarlyCloseConfirm: false,
      writeSnoozeToToday: false,
      writeSnoozeToPastReminderDate: null,
      markSkippedDate: null,
      keepTodayReminderIntact: true,
      closePromptModal: true,
    };
  }
  if (action === 'snooze') {
    return {
      openCloseDayForDate: null,
      askEarlyCloseConfirm: false,
      writeSnoozeToToday: true,
      writeSnoozeToPastReminderDate: null,
      markSkippedDate: null,
      keepTodayReminderIntact: false,
      closePromptModal: true,
    };
  }
  // action === 'skip'
  return {
    openCloseDayForDate: null,
    askEarlyCloseConfirm: false,
    writeSnoozeToToday: false,
    writeSnoozeToPastReminderDate: null,
    markSkippedDate: today,
    keepTodayReminderIntact: false,
    closePromptModal: true,
  };
}
