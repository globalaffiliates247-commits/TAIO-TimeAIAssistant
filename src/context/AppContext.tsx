'use client';

import React, { createContext, useContext, useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  saveDurableState,
  loadDurableState,
  clearAllDurableState,
  mergeCollectionsByUpdatedAt,
  getStorageItemSync,
  setStorageItemSync
} from '../core/storage/durableStorage';
import {
  broadcastWindowBus,
  subscribeWindowBus,
  getActiveEditingId,
  type WindowBusMessage,
} from '../core/storage/windowBus';
import { syncPreferencesToNative } from '../features/settings/service/nativePreferenceSync.ts';
import {
  detectRuntimeCapabilities,
  TAIONative,
  scheduleNativeNotification
} from '../features/native';
import {
  MAX_GEOFENCE_REGIONS,
  registerPlaceRegion,
  removePlaceRegion,
  requestGeofencePermissionIfNeeded,
  subscribeGeofenceEvents,
} from '../features/geofence';
import { logAppError, logDiagnosticEvent } from '../core/errorLogger';
import { computeGoalMetrics } from '../features/goals/goalMetrics';
import { generateSuggestedMilestones } from '../features/goals/model/milestoneTemplates';
import { getSeedData, type ProfessionRole } from '../features/onboarding/seeds';
import {
  parseAndValidateTaioExport,
  applyTaioImport,
  buildTaioExportV1,
  DayTemplateSlot,
  ExportedDayRecord,
  TaioImportSummary,
  TaioExportV1,
  recordTombstone,
  removeTombstone,
  loadTombstones,
  isMockCard,
  isMockBlock,
  isMockGoal,
  isMockInboxItem,
  isMockList,
  isMockListItem,
  getAllMockSeedIds,
  detectRemainingMockData,
} from '../features/data-transfer';
import { useSyncLoop } from '../features/sync/useSyncLoop';
import i18n from '../i18n';
import {
  buildTodaySchedule,
  updateScheduleEntry,
  ScheduleWriteResult,
  commitQuickLine,
  extendTask,
  snoozeScheduleEntry,
  materializeTemplateAsDailyCard,
  applyTemplateReplacementToBlocks,
  evaluateElapsedTasks,
  findRecentDuplicateCard,
  normalizeTaskTextForDedup,
  buildMergedDuplicatePatch,
  computeTemplateSuggestionsForDate,
} from '../features/tasks';
import {
  createWorkGroupsFromPreset,
  getRecommendedPresetForProfile,
  buildBudgetSnapshot,
  updateGroupTargetPercent,
  getCalendarWeekRange,
  suggestWorkGroup,
  DEFAULT_WEEKLY_BUDGET_HOURS,
  type WorkGroupPresetId,
} from '../features/workgroups';
import {
  getDefaultTaskDurationMins,
  setDefaultTaskDurationMins as persistDefaultTaskDurationMins,
} from '../features/prefs';
import type { SnoozeOption } from '../features/snooze';
import type { ScheduledEvent, EventOccurrenceOverride } from '../domain/events';
import {
  AlarmSettings,
  ActiveAlarmState,
  loadAlarmSettings,
  saveAlarmSettings,
  triggerAlarmSound,
  stopAllAlarmSounds,
  stopRingSessionAudio,
  playGentleChime,
  AlarmScreen,
  syncNativeBlockAlarms,
  NativeAlarmMode,
} from '../features/alarm';
import type { LanguageCode } from '@/i18n/languages';
import {
  getDeviceCalendarDate,
  getDeviceTimeMinutes,
  getDeviceTimeString,
  computeBlockStatus,
  timeToMinutes,
  minutesToTime,
  openClockWindowWithSync,
  isMainAppWindow,
  getCurrentWindowRole,
  sendDesktopTimerSnapshot,
  type DesktopTimerPayload,
} from '../core/clock';
import {
  ClosedDayRecord,
  ClosedDaysMap,
  isDayClosed as checkIsDayClosed,
  isDayHandled as checkIsDayHandled,
  markDayClosed as applyMarkDayClosed,
  findDayToClose,
  getPreviousDay,
  getNextCalendarDate,
} from '../features/dayclose';
import {
  FreeTimer,
  loadFreeTimers,
  saveFreeTimers,
  getFreeTimerElapsedSeconds,
  getFreeTimerRemainingSeconds,
  formatTimerSeconds,
  clockState,
  resolveActiveTask,
} from '../features/clock';
import {
  isMotionTrackingEnabled,
  loadUnconfirmedMotionSuggestions,
  saveUnconfirmedMotionSuggestions,
  dismissMotionSuggestion,
  getLastMotionQueryTimestamp,
  setLastMotionQueryTimestamp,
  queryMotionSegments,
  queryPedometer,
  buildMotionSegments,
} from '../features/motion';
import { 
  UserProfile, 
  Goal, 
  Milestone,
  TimeBlock, 
  HardDeadline, 
  InterruptionRecord, 
  UndeclaredGap, 
  ToneLevel,
  InterruptionDecision,
  InterruptionSituation,
  InterruptionWhatType,
  InterruptionSourceType,
  InterruptionActivityCategory,
  GapLabel,
  UserRole,
  ActionNudge,
  HabitCard,
  WeeklyExperiment,
  SuperAdminAISuggestion,
  DeviceLook,
  ThemeMode,
  ColorPalette,
  PaletteColors,
  InboxItem,
  TimeLedgerSegment,
  MethodConcept,
  CoachCard,
  DailyCardItem,
  ItemOrigin,
  ItemStatus,
  AppList,
  ListItem,
  ListType,
  UserProfileDetail,
  CommunityRemoteConfig,
  ScreenDwellEvent,
  BacklogCard,
  ReminderQuestion,
  BackfillEntry,
  PassiveTimeSuggestion,
  SavedPlace,
  AppNotificationItem,
  BlockStatus,
  WorkGroup,
  WorkGroupBudgetSnapshot
} from '../types';
import { 
  PROFILES, 
  INITIAL_GOALS, 
  INITIAL_BLOCKS, 
  INITIAL_DEADLINES, 
  INITIAL_INTERRUPTIONS, 
  INITIAL_GAPS,
  INITIAL_ACTION_NUDGES,
  INITIAL_NOTIFICATIONS,
  INITIAL_HABIT_CARDS,
  INITIAL_EXPERIMENTS,
  INITIAL_AI_SUGGESTIONS,
  PALETTES,
  INITIAL_INBOX,
  INITIAL_TIME_LEDGER,
  METHOD_CONCEPTS,
  INITIAL_COACH_CARDS,
  INITIAL_DAILY_CARD_ITEMS,
  INITIAL_LISTS,
  INITIAL_LIST_ITEMS,
  INITIAL_USER_PROFILE_DETAIL,
  INITIAL_COMMUNITY_CONFIG,
  INITIAL_BACKLOG_CARDS,
  INITIAL_REMINDER_QUESTIONS,
  INITIAL_SAVED_PLACES,
  INITIAL_PASSIVE_SUGGESTIONS
} from '../data/mockData';

export type AppTab = 'now' | 'plan' | 'efficiency' | 'achievements' | 'goals' | 'admin';

// B17: Appearance & Color Palettes (PRD v0.3.47 Part A)
export function normalizePalette(p?: string | null): ColorPalette {
  if (p === 'gold') return 'gold';
  if (p === 'cool' || p === 'bright-blue') return 'bright-blue';
  if (p === 'calm-blue') return 'calm-blue';
  return 'red';
}

interface AppContextType {
  profile: UserProfile;
  setProfile: (p: UserProfile) => void;
  isOnboarded: boolean;
  setIsOnboarded: (val: boolean) => void;
  currentTab: AppTab;
  setCurrentTab: (tab: AppTab) => void;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  toneLevel: ToneLevel;
  setToneLevel: (tl: ToneLevel) => void;

  // v0.8: Who am I? (Current Role)
  currentUserRole: UserRole;
  setCurrentUserRole: (r: UserRole) => void;

  // v0.12 - v0.20: Appearance & Device Settings (B17)
  deviceLook: DeviceLook;
  setDeviceLook: (d: DeviceLook) => void;
  themeMode: ThemeMode;
  setThemeMode: (t: ThemeMode) => void;
  palette: ColorPalette;
  setPalette: (p: ColorPalette) => void;
  currentPaletteColors: PaletteColors;
  settingsModalOpen: boolean;
  setSettingsModalOpen: (val: boolean) => void;

  // v0.8: Off-plan state
  isOffPlan: boolean;
  offPlanMinutes: number;
  toggleOffPlan: () => void;
  backToPlan: () => void;
  
  // Data
  goals: Goal[];
  setGoals: React.Dispatch<React.SetStateAction<Goal[]>>;
  blocks: TimeBlock[];
  scheduleBlocks: TimeBlock[];
  setBlocks: React.Dispatch<React.SetStateAction<TimeBlock[]>>;
  deadlines: HardDeadline[];
  interruptions: InterruptionRecord[];
  gaps: UndeclaredGap[];

  // v0.18 - v0.20: Inbox Mini App ("Rổ công việc")
  inbox: InboxItem[];
  inboxModalOpen: boolean;
  setInboxModalOpen: (val: boolean) => void;
  addInboxItem: (item: { title: string; source?: 'quick' | 'telegram' | 'voice' | 'meeting_followup'; nextAction?: string; estimatedMinutes?: number; linkedGoalId?: string }) => void;
  updateInboxItem: (id: string, patch: Partial<InboxItem>) => void;
  processInboxItem: (id: string, action: 'schedule' | 'done_2min' | 'delegate' | 'drop', details?: { quadrant?: 1 | 2 | 3 | 4 }) => void;

  // v0.18 - v0.21: 24-Hour Time Ledger
  timeLedger: TimeLedgerSegment[];
  setTimeLedger: React.Dispatch<React.SetStateAction<TimeLedgerSegment[]>>;

  // v0.19 - v0.22: Method Library & Contextual Coach Cards
  methodLibraryOpen: boolean;
  setMethodLibraryOpen: (val: boolean) => void;
  methodConcepts: MethodConcept[];
  activeCoachCard: CoachCard | null;
  dismissCoachCard: () => void;
  triggerCoachCard: (moment: 'first_interruption' | 'first_timebox' | 'first_dod_done' | 'first_inbox' | 'first_matrix') => void;

  // v0.3.1 B25: Daily Card & Work Diary
  dailyCardItems: DailyCardItem[];
  selectedCardDate: string;
  setSelectedCardDate: (d: string) => void;
  addDailyCardItem: (item: { 
    text: string; 
    groupId?: string;
    goalId?: string; 
    goalName?: string;
    milestoneId?: string;
    milestoneName?: string;
    origin?: ItemOrigin; 
    start?: string; 
    end?: string;
    displacedItemId?: string;
    displacedItemTitle?: string;
    displacedMinutes?: number;
    date?: string; // v0.3.26: sticky day sheet writes to a given day
    status?: ItemStatus;
    parallelOf?: string;
    extra?: Record<string, unknown>;
    recordSource?: 'user' | 'auto_elapsed' | 'manual_log';
    isDefaultEstimate?: boolean;
    allowDuplicate?: boolean;
  }) => string;
  // v0.3.26 B34 & v0.3.61 J6: returns boolean indicating whether target item was found and updated
  updateDailyCardItem: (id: string, patch: Partial<DailyCardItem>) => boolean;
  removeDailyCardItem: (id: string) => void;
  toggleDailyCardItem: (id: string) => void;
  carryOverItem: (id: string, action: 'tomorrow' | 'today' | 'leave' | 'drop', reason?: string) => void;
  moveDailyCardItemsToDate: (ids: string[], targetDate: string, options?: { silent?: boolean }) => void;
  materializeTemplateBlock: (params: {
    templateItem: DailyCardItem & { isTemplateBlock?: boolean };
    date: string;
    overrideText?: string;
    overrideStart?: string;
    overrideDurationMins?: number;
    overrideStatus?: ItemStatus;
    overrideExtra?: Record<string, unknown>;
    silentUndo?: boolean;
  }) => DailyCardItem;
  mergeDuplicateCards: (keepId: string, dropId: string) => void;
  purgeAllRemainingMockData: () => number;

  // PRD v0.3.45 Part A & E: Scheduled Events
  scheduledEvents: ScheduledEvent[];
  addScheduledEvent: (event: Omit<ScheduledEvent, 'id' | 'updatedAt'> | any) => string;
  updateScheduledEvent: (id: string, patch: Partial<ScheduledEvent>) => void;
  deleteScheduledEvent: (id: string) => void;
  addOccurrenceException: (eventId: string, date: string, override: EventOccurrenceOverride) => void;

  // v0.3.0 / v0.23.0 B24 & v0.3.20: Data Export & Import (taio-time-export v1)
  exportModalOpen: boolean;
  setExportModalOpen: (val: boolean) => void;
  shareToken: string;
  rotateShareToken: () => void;
  generateMarkdownSnapshot: () => string;
  generateJsonExportV1: () => string;
  exportTaioJsonV1: () => void;
  importTaioData: (rawJson: string, mode: 'merge' | 'replace') => TaioImportSummary | null;
  dayTemplate: DayTemplateSlot[];
  importedDays: ExportedDayRecord[];

  // PRD v0.3.54 Part K: Seeded Profession Onboarding
  importProfessionSeed: (role: ProfessionRole) => void;
  clearSeededSampleData: () => void;
  hasSeededData: boolean;

  // PRD v0.3.54 Part N: Editable Milestones
  updateMilestone: (goalId: string, milestoneId: string, updates: Partial<Milestone>) => void;
  addMilestone: (goalId: string, name: string, dueDate: string) => void;
  deleteMilestone: (goalId: string, milestoneId: string) => void;
  reorderMilestones: (goalId: string, milestones: Milestone[]) => void;
  toggleMilestoneDone: (goalId: string, milestoneId: string) => void;
  resetMilestonesToSuggestions: (goalId: string) => void;

  // v0.3.2 B26: Mini app Lists ("Danh sách")
  lists: AppList[];
  listItems: ListItem[];
  activeListId: string | null;
  setActiveListId: (id: string | null) => void;
  isListsModalOpen: boolean;
  setIsListsModalOpen: (val: boolean) => void;
  createList: (name: string, type: ListType, tag?: string) => string;
  archiveList: (id: string) => void;
  togglePinList: (id: string) => void;
  addListItem: (listId: string, text: string, extra?: Partial<ListItem>) => void;
  toggleListItemCheck: (itemId: string) => void;
  updateListItem: (itemId: string, patch: Partial<ListItem>) => void;
  archiveListItem: (itemId: string) => void;
  sendListItemToToday: (itemId: string) => string | null;

  // PRD v0.3.63 Part B: WorkGroups & Weekly Time Budgets
  workGroups: WorkGroup[];
  setWorkGroups: React.Dispatch<React.SetStateAction<WorkGroup[]>>;
  weeklyBudgetHours: number;
  setWeeklyBudgetHours: (hours: number) => void;
  workGroupBudgetHistory: WorkGroupBudgetSnapshot[];
  updateWorkGroupPercent: (groupId: string, percent: number) => void;
  updateWorkGroupMeta: (groupId: string, patch: Partial<WorkGroup>) => void;
  applyWorkGroupPreset: (presetId: WorkGroupPresetId) => void;
  addCustomWorkGroup: (name: string, color: string, icon?: string) => string;
  archiveWorkGroup: (groupId: string) => void;
  recordWorkGroupBudgetSnapshot: (groupsOverride?: WorkGroup[], hoursOverride?: number) => void;
  swipePriorityGroupId: string | null;
  setSwipePriorityGroupId: (gid: string | null) => void;
  moveDailyCardItemToIdeaList: (itemId: string) => void;

  // v0.3.4 B27: Profile, Personalization and Community links
  userProfileDetail: UserProfileDetail;
  setUserProfileDetail: React.Dispatch<React.SetStateAction<UserProfileDetail>>;
  updateUserProfileDetail: (patch: Partial<UserProfileDetail>) => void;
  communityConfig: CommunityRemoteConfig;
  isProfileModalOpen: boolean;
  setIsProfileModalOpen: (val: boolean) => void;

  // v0.3.3 C6.1: Screen Dwell Statistics
  screenDwells: ScreenDwellEvent[];
  recordScreenDwell: (screenId: string, dwellSeconds: number, source?: string) => void;

  // v0.3.16 B28: Quẹt thẻ nhiệm vụ (Backlog Swipe Review)
  backlogCards: BacklogCard[];
  isSwipeModalOpen: boolean;
  setIsSwipeModalOpen: (v: boolean) => void;
  handleSwipeAction: (
    cardId: string,
    action: 'plan' | 'later' | 'done_now' | 'drop',
    planDetails?: {
      durationMins: number;
      deadline?: string;
      isUrgentDeadline?: boolean;
      goalId?: string;
      customStartTime?: string;
      customEndTime?: string;
    }
  ) => void;
  // v0.3.16 E4 & v0.3.17 B19: Native platform capability flag and platform name
  isNativePlatform: boolean;
  nativePlatformName: 'ios' | 'android' | 'web';

  // v0.3.6 B29: Câu hỏi nhắc việc (Reminder Questions)
  reminderQuestions: ReminderQuestion[];
  isQuestionsModalOpen: boolean;
  setIsQuestionsModalOpen: (v: boolean) => void;
  activeQuestion: ReminderQuestion | null;
  setActiveQuestion: (q: ReminderQuestion | null) => void;
  triggerReminderQuestion: (triggerType: string) => void;

  // v0.3.7 B30: Active Capture (Ghi bù & Địa điểm Geofence)
  isActiveCaptureOpen: boolean;
  setIsActiveCaptureOpen: (v: boolean) => void;
  savedPlaces: SavedPlace[];
  passiveSuggestions: PassiveTimeSuggestion[];
  acceptPassiveSuggestion: (id: string, customTitle?: string) => void;
  ignorePassiveSuggestion: (id: string) => void;
  backfillTime: (entry: Omit<BackfillEntry, 'id'>) => void;
  savePlace: (place: SavedPlace) => void;
  deletePlace: (placeId: string) => void;
  togglePlaceLocation: (placeId: string) => void;
  
  // Active state
  currentBlock: TimeBlock | undefined;
  activeReturnPoint: string | null;
  setActiveReturnPoint: (rp: string | null) => void;
  timerMinutesRemaining: number;
  setTimerMinutesRemaining: React.Dispatch<React.SetStateAction<number>>;
  isTimerRunning: boolean;
  setIsTimerRunning: (val: boolean) => void;

  // Modals & Overlays
  interruptionModalOpen: boolean;
  setInterruptionModalOpen: (val: boolean) => void;
  checkInModalOpen: boolean;
  setCheckInModalOpen: (val: boolean) => void;
  closeDayModalOpen: boolean;
  setCloseDayModalOpen: (val: boolean) => void;
  socialAuditModalOpen: boolean;
  setSocialAuditModalOpen: (val: boolean) => void;
  bedtimePopoverOpen: boolean;
  setBedtimePopoverOpen: (val: boolean) => void;
  checkInBlock: TimeBlock | null;
  setCheckInBlock: (b: TimeBlock | null) => void;

  // Drilldown Overlay (WYSIWYG)
  drilldown: {
    isOpen: boolean;
    type: 'tasks' | 'deep_work' | 'interruptions' | 'goal_tasks' | 'protected_focus' | 'admin_stat';
    title: string;
    subtitle?: string;
    goalId?: string;
    adminData?: {
      statKey: string;
      title: string;
      total: string;
      items: { label: string; detail: string; status?: string; badge?: string }[];
    };
  };
  openDrilldown: (config: {
    type: 'tasks' | 'deep_work' | 'interruptions' | 'goal_tasks' | 'protected_focus' | 'admin_stat';
    title: string;
    subtitle?: string;
    goalId?: string;
    adminData?: {
      statKey: string;
      title: string;
      total: string;
      items: { label: string; detail: string; status?: string; badge?: string }[];
    };
  }) => void;
  closeDrilldown: () => void;
  markTaskDone: (taskId: string) => void;
  shiftTaskTime: (taskId: string, extraMins?: number) => void;
  dropTask: (taskId: string) => void;

  // v0.9: Action Nudges (B14)
  actionNudge: ActionNudge | null;
  acceptActionNudge: () => void;
  dismissActionNudge: () => void;

  // v0.10: Habit Insights & Experiments (B15)
  habitCards: HabitCard[];
  experiments: WeeklyExperiment[];
  handleHabitAction: (id: string, action: 'try' | 'dismiss' | 'inaccurate') => void;
  keepExperiment: (id: string) => void;

  // v0.11: Priority Matrix (B16)
  moveTaskQuadrant: (taskId: string, targetQuadrant: 1 | 2 | 3 | 4) => void;

  // v0.9 & v0.11: Super Admin AI Improvement Suggestions (C6)
  aiSuggestions: SuperAdminAISuggestion[];
  handleSuggestionAction: (id: string, action: 'accept' | 'reject' | 'test') => void;

  // Actions
  handleInterruptionSubmit: (data: {
    title: string;
    decision: InterruptionDecision;
    goalId?: string;
    returnPoint?: string;
    minutes: number;
    socialEndTime?: string;
    sourcePerson?: string;
    whatType?: InterruptionWhatType;
    sourceType?: InterruptionSourceType;
    category?: InterruptionActivityCategory;
    note?: string;
    situation?: InterruptionSituation;
    isDistraction?: boolean;
  }) => void;
  handleCheckInAnswer: (answer: 'done' | 'continue_later' | 'more_time' | 'remind_10m' | 'stop_here', extraMins?: number, nextStep?: string) => void;
  handleLabelGap: (gapId: string, label: GapLabel) => void;
  handleCloseDay: (tomorrowTask: string, targetDate?: string) => void;
  addNewBlock: (block: Omit<TimeBlock, 'id'>) => void;
  addGoalWithBackplanning: (goal: Omit<Goal, 'id' | 'milestones' | 'progressPercent'>) => void;
  updateGoal: (goalId: string, patch: Partial<Goal>) => void;
  deleteGoal: (goalId: string) => void;
  customAreaNames: Record<string, string>;
  updateCustomAreaNames: (names: Record<string, string>) => void;
  resetCustomAreaNames: () => void;
  remainingSampleGoals: Goal[];
  dayCloseConfig: { enabled: boolean; time: string; activeDays: number[]; durationMins?: number };
  setDayCloseConfig: (cfg: { enabled: boolean; time: string; activeDays: number[]; durationMins?: number }) => void;
  dayCloseOverrides: Record<string, { time: string; endTime?: string; durationMins?: number; status?: BlockStatus; count?: number; history?: Array<{ from: string; to: string; at: number }> }>;
  setDayCloseOverrides: React.Dispatch<React.SetStateAction<Record<string, { time: string; endTime?: string; durationMins?: number; status?: BlockStatus; count?: number; history?: Array<{ from: string; to: string; at: number }> }>>>;
  snoozeBlock: (blockId: string, option: import('@/features/snooze').SnoozeOption) => void;
  dayClosed: boolean;
  closedDays: ClosedDaysMap;
  markDayClosed: (date: string, method?: 'manual' | 'auto' | 'skipped') => void;
  skipDayClose: (date: string) => void;
  isDayClosed: (date: string) => boolean;
  focusTaskId: string | null;
  setFocusTaskId: (id: string | null) => void;
  defaultTaskDurationMins: number;
  setDefaultTaskDurationMins: (mins: number) => void;
  overtimeBannerBlock: TimeBlock | null;
  dismissOvertimeBanner: (blockId: string) => void;
  openFullCheckInForBlock: (b: TimeBlock, trigger?: 'schedule' | 'timer_end' | 'notification' | 'startup' | 'manual') => void;
  checkInTriggerSource: string | null;
  closeDayTargetDate: string | null;
  openCloseDayModalForDate: (date?: string | null) => void;
  pendingDayCloseReminders: Record<string, { at: string; date: string; updatedAt: number }>;
  setPendingDayCloseReminders: React.Dispatch<React.SetStateAction<Record<string, { at: string; date: string; updatedAt: number }>>>;
  celebrationMsg: string | null;
  setCelebrationMsg: (msg: string | null) => void;
  // v0.3.17 B14: Toast / Top message notifications (Confirmation: 3s, 4s with Undo; Error: persistent & goes to bell list)
  toastMsg: string | null;
  toastType: 'confirmation' | 'error';
  toastUndoAction: (() => void) | null;
  toastActionLabel: string | null;
  showToast: (msg: string, onUndo?: () => void, type?: 'confirmation' | 'error', actionLabel?: string) => void;
  dismissToast: () => void;
  // v0.3.11 B14: Bell notifications (5 most recent)
  notifications: AppNotificationItem[];
  setNotifications: React.Dispatch<React.SetStateAction<AppNotificationItem[]>>;
  markAllNotificationsRead: () => void;
  triggerNotificationAction: (notif: AppNotificationItem) => void;
  // v0.3.12 B27: Wipe all user data & server copy restore prompt
  resetAllUserData: (deleteServerCopy: boolean) => void;
  hasServerBackupToRestore: boolean;
  resolveServerBackupChoice: (choice: 'restore' | 'fresh') => void;
  // PRD v0.3.22 B32: Alarm state & settings
  alarmSettings: AlarmSettings;
  setAlarmSettings: (s: AlarmSettings) => void;
  activeAlarmState: ActiveAlarmState;
  dismissAlarm: () => void;
  snoozeAlarm: (mins?: number) => void;
  // PRD FIX v0.3.30 Part E2: Free Timers
  freeTimers: FreeTimer[];
  addFreeTimer: (timer: FreeTimer) => void;
  togglePauseFreeTimer: (id: string) => void;
  addFreeTimerSeconds: (id: string, seconds: number) => void;
  finishFreeTimer: (timer: FreeTimer, recordToLog: boolean) => void;
  deleteFreeTimer: (id: string) => void;
  restartFreeTimer: (id: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<UserProfile>(PROFILES.owner);
  const [isOnboarded, setIsOnboarded] = useState<boolean>(true);
  const [currentTab, setCurrentTab] = useState<AppTab>('now');
  const [language, setLanguage] = useState<LanguageCode>('vi');

  const handleSetLanguage = (lang: LanguageCode) => {
    setLanguage(lang);
    i18n.changeLanguage(lang);
    try {
      localStorage.setItem('taio_language', lang);
      localStorage.setItem('taio_language_preference', lang);
    } catch (_) {}
  };

  useEffect(() => {
    try {
      const saved = (localStorage.getItem('taio_language') || localStorage.getItem('taio_language_preference')) as LanguageCode;
      if (saved) {
        setLanguage(saved);
        i18n.changeLanguage(saved);
      }
    } catch (_) {}
  }, []);
  const [toneLevel, setToneLevel] = useState<ToneLevel>(1);

  // v0.12 - v0.20: Appearance & Device Settings (B17)
  const [deviceLook, setDeviceLook] = useState<DeviceLook>('auto');
  const [themeMode, setThemeMode] = useState<ThemeMode>('light');
  const [palette, setPaletteState] = useState<ColorPalette>('red');
  const setPalette = (p: ColorPalette) => {
    const norm = normalizePalette(p);
    setPaletteState(norm);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-palette', norm);
    }
  };
  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(false);

  // v0.20: Inbox Mini App State (PRD v0.3.57 Part J5: default empty state, only seed for clean new accounts)
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [inboxModalOpen, setInboxModalOpen] = useState<boolean>(false);

  // v0.20: 24-Hour Time Ledger
  const [timeLedger, setTimeLedger] = useState<TimeLedgerSegment[]>(INITIAL_TIME_LEDGER);

  // v0.20: Method Library & Contextual Coach Cards
  const [methodLibraryOpen, setMethodLibraryOpen] = useState<boolean>(false);
  const [methodConcepts] = useState<MethodConcept[]>(METHOD_CONCEPTS);
  const [activeCoachCard, setActiveCoachCard] = useState<CoachCard | null>(null);

  const currentPaletteColors = PALETTES[palette] || PALETTES.warm;

  // v0.8: Current Role
  const [currentUserRole, setCurrentUserRole] = useState<UserRole>('decision-maker');

  // v0.8: Off-plan state
  const [isOffPlan, setIsOffPlan] = useState<boolean>(false);
  const [offPlanMinutes, setOffPlanMinutes] = useState<number>(79); // e.g. 1h 19m past wind-down

  // PRD v0.3.57 Part J5: default empty array, never seed mock state before hydration
  const [goals, setGoals] = useState<Goal[]>([]);
  const [blocks, setBlocks] = useState<TimeBlock[]>([]);
  const [deadlines, setDeadlines] = useState<HardDeadline[]>(INITIAL_DEADLINES);
  const [interruptions, setInterruptions] = useState<InterruptionRecord[]>(INITIAL_INTERRUPTIONS);
  const [gaps, setGaps] = useState<UndeclaredGap[]>(INITIAL_GAPS);
  const [dayTemplate, setDayTemplate] = useState<DayTemplateSlot[]>([]);
  const [importedDays, setImportedDays] = useState<ExportedDayRecord[]>([]);

  // v0.9 & v0.3.10: Action Nudges (B14) — select nudge matching current active window
  const selectActiveNudgeForCurrentHour = (): ActionNudge | null => {
    const hr = new Date().getHours();
    const matched = INITIAL_ACTION_NUDGES.find(n => {
      if (n.windowStartHour === undefined || n.windowEndHour === undefined) return true;
      if (n.windowStartHour <= n.windowEndHour) {
        return hr >= n.windowStartHour && hr < n.windowEndHour;
      }
      // Overnight window (e.g. 22 -> 5)
      return hr >= n.windowStartHour || hr < n.windowEndHour;
    });
    return matched ? { ...matched, timeShown: new Date().toTimeString().slice(0, 5) } : null;
  };
  const [actionNudge, setActionNudge] = useState<ActionNudge | null>(() => selectActiveNudgeForCurrentHour());
  const [notifications, setNotifications] = useState<AppNotificationItem[]>(INITIAL_NOTIFICATIONS);
  const [hasServerBackupToRestore, setHasServerBackupToRestore] = useState<boolean>(false);

  // v0.10: Habit Insights (B15)
  const [habitCards, setHabitCards] = useState<HabitCard[]>(INITIAL_HABIT_CARDS);
  const [experiments, setExperiments] = useState<WeeklyExperiment[]>(INITIAL_EXPERIMENTS);

  // v0.9 & v0.11: Super Admin AI Suggestions (C6)
  const [aiSuggestions, setAiSuggestions] = useState<SuperAdminAISuggestion[]>(INITIAL_AI_SUGGESTIONS);

  // v0.3.34 Part E1: Default return point is null, no legacy hardcoded sample text
  const [activeReturnPoint, setActiveReturnPoint] = useState<string | null>(null);
  const [timerMinutesRemaining, setTimerMinutesRemaining] = useState<number>(38);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(true);

  // Modals
  const [interruptionModalOpen, setInterruptionModalOpen] = useState<boolean>(false);
  const [checkInModalOpen, setCheckInModalOpen] = useState<boolean>(false);
  const [checkInTriggerSource, setCheckInTriggerSource] = useState<string | null>(null);
  const [overtimeBannerBlock, setOvertimeBannerBlock] = useState<TimeBlock | null>(null);
  const overtimePromptCountRef = useRef<Record<string, number>>({});
  const [closeDayModalOpen, setCloseDayModalOpenState] = useState<boolean>(false);
  const [closeDayTargetDate, setCloseDayTargetDate] = useState<string | null>(null);
  const setCloseDayModalOpen = useCallback((val: boolean) => {
    setCloseDayModalOpenState(val);
    if (!val) setCloseDayTargetDate(null);
  }, []);
  const openCloseDayModalForDate = useCallback((date?: string | null) => {
    setCloseDayTargetDate(date || null);
    setCloseDayModalOpenState(true);
  }, []);

  const [socialAuditModalOpen, setSocialAuditModalOpen] = useState<boolean>(false);
  const [bedtimePopoverOpen, setBedtimePopoverOpen] = useState<boolean>(false);
  const [checkInBlock, setCheckInBlock] = useState<TimeBlock | null>(null);

  // PRD v0.3.61 Part I1: Active focus task ID (persisted & synced across windows)
  const [focusTaskId, setFocusTaskIdState] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage.getItem('taio_focus_task_id') || null;
    } catch {
      return null;
    }
  });
  const focusTaskIdRef = useRef<string | null>(focusTaskId);
  const setFocusTaskId = useCallback((id: string | null) => {
    focusTaskIdRef.current = id;
    setFocusTaskIdState(id);
    if (typeof window !== 'undefined') {
      try {
        if (id) window.localStorage.setItem('taio_focus_task_id', id);
        else window.localStorage.removeItem('taio_focus_task_id');
      } catch {}
    }
    saveDurableState('focusTaskId', id, Date.now());
  }, []);

  // PRD v0.3.61 Part H2: User-configurable default task duration
  const [defaultTaskDurationMins, setDefaultTaskDurationMinsState] = useState<number>(() => getDefaultTaskDurationMins());
  const setDefaultTaskDurationMins = useCallback((mins: number) => {
    const clamped = persistDefaultTaskDurationMins(mins);
    setDefaultTaskDurationMinsState(clamped);
    saveDurableState('defaultTaskDurationMins', clamped, Date.now());
  }, []);

  // PRD v0.3.61 Part G3: Separate reminders for past-date day close snoozes
  const [pendingDayCloseReminders, setPendingDayCloseRemindersState] = useState<Record<string, { at: string; date: string; updatedAt: number }>>(() => {
    if (typeof window === 'undefined') return {};
    return getStorageItemSync('taio_pending_day_close_reminders', {});
  });
  const setPendingDayCloseReminders: React.Dispatch<React.SetStateAction<Record<string, { at: string; date: string; updatedAt: number }>>> = (updater) => {
    setPendingDayCloseRemindersState(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      setStorageItemSync('taio_pending_day_close_reminders', next);
      saveDurableState('pendingDayCloseReminders', next, Date.now());
      return next;
    });
  };

  const [closedDays, setClosedDays] = useState<ClosedDaysMap>({});
  const dayClosed = checkIsDayClosed(closedDays, getDeviceCalendarDate());

  // v0.3.34 Part A2.3 & v0.3.36 Part E: User-configurable day-close time, duration, and active weekdays
  const [dayCloseConfig, setDayCloseConfigState] = useState<{ enabled: boolean; time: string; activeDays: number[]; durationMins?: number }>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = window.localStorage.getItem('taio_day_close_config');
        if (saved) return JSON.parse(saved);
      } catch {}
    }
    return {
      enabled: true,
      time: '21:30',
      activeDays: [1, 2, 3, 4, 5, 6, 0],
      durationMins: 15,
    };
  });

  const setDayCloseConfig = (cfg: { enabled: boolean; time: string; activeDays: number[]; durationMins?: number }) => {
    setDayCloseConfigState(cfg);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('taio_day_close_config', JSON.stringify(cfg));
    }
    saveDurableState('dayCloseConfig', cfg, Date.now());
  };

  // PRD v0.3.36 Part D & E: Day close per-date overrides (snoozed time, status, snoozeCount, snoozeHistory)
  const [dayCloseOverrides, setDayCloseOverridesState] = useState<Record<string, {
    time: string;
    endTime?: string;
    durationMins?: number;
    status?: BlockStatus;
    count?: number;
    history?: Array<{ from: string; to: string; at: number }>;
  }>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = window.localStorage.getItem('taio_day_close_overrides');
        if (saved) return JSON.parse(saved);
      } catch {}
    }
    return {};
  });

  const setDayCloseOverrides = (
    updater: React.SetStateAction<Record<string, {
      time: string;
      endTime?: string;
      durationMins?: number;
      status?: BlockStatus;
      count?: number;
      history?: Array<{ from: string; to: string; at: number }>;
    }>>
  ) => {
    setDayCloseOverridesState(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('taio_day_close_overrides', JSON.stringify(next));
      }
      saveDurableState('dayCloseOverrides', next, Date.now());
      return next;
    });
  };

  const markDayClosed = useCallback((date: string, method: 'manual' | 'auto' | 'skipped' = 'manual') => {
    setClosedDays(prev => {
      const next = applyMarkDayClosed(prev, date, method);
      saveDurableState('closedDays', next, Date.now());
      broadcastWindowBus('closedDays');
      return next;
    });
    if (method !== 'skipped') {
      setDayCloseOverrides(prev => ({
        ...prev,
        [date]: {
          ...(prev[date] || {}),
          time: prev[date]?.time || dayCloseConfig.time || '21:30',
          status: 'done',
        },
      }));
    }
    setPendingDayCloseRemindersState(prev => {
      if (!prev[date]) return prev;
      const next = { ...prev };
      delete next[date];
      setStorageItemSync('taio_pending_day_close_reminders', next);
      return next;
    });
  }, [dayCloseConfig.time]);

  const skipDayClose = useCallback((date: string) => {
    markDayClosed(date, 'skipped');
  }, [markDayClosed]);
  const [celebrationMsg, setCelebrationMsgState] = useState<string | null>(null);
  const setCelebrationMsg = (msg: string | null) => {
    setCelebrationMsgState(msg);
    if (msg) {
      setTimeout(() => {
        setCelebrationMsgState(prev => (prev === msg ? null : prev));
      }, 3000);
    }
  };
  // v0.3.17 B14: Toast / Top message notifications
  // Confirmation: hides after 3s (4s if it has an Undo button), does NOT go to bell list.
  // Error: stays until solved or closed, and goes to bell list.
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'confirmation' | 'error'>('confirmation');
  const [toastUndoAction, setToastUndoAction] = useState<(() => void) | null>(null);
  const [toastActionLabel, setToastActionLabel] = useState<string | null>(null);
  const dismissToast = () => {
    setToastMsg(null);
    setToastUndoAction(null);
    setToastActionLabel(null);
  };
  const showToast = (
    msg: string, 
    onUndo?: () => void, 
    type: 'confirmation' | 'error' = 'confirmation',
    actionLabel?: string
  ) => {
    setToastMsg(msg);
    setToastType(type);
    setToastUndoAction(() => onUndo || null);
    setToastActionLabel(actionLabel || null);
    if (type === 'error') {
      const nowTime = new Date().toTimeString().slice(0, 5);
      setNotifications(prev => [
        {
          id: `notif-err-${Date.now()}`,
          kind: 'nudge',
          title: msg,
          time: nowTime,
          ctaLabel: 'Kiểm tra',
          read: false,
          targetAction: 'open_checkin',
        },
        ...prev,
      ]);
      return;
    }
    const durationMs = onUndo ? 10000 : 3000;
    setTimeout(() => {
      setToastMsg(prev => (prev === msg ? null : prev));
      setToastUndoAction(null);
    }, durationMs);
  };

  // v0.3.1 B25 & v0.3.22 B31 & v0.3.61 Part F1: Daily Card starts empty (sample mock never auto-seeded into real state)
  const todayDateStr = getDeviceCalendarDate();
  const [selectedCardDate, setSelectedCardDate] = useState<string>(todayDateStr);
  const [dailyCardItems, setDailyCardItems] = useState<DailyCardItem[]>([]);

  // PRD v0.3.45 Part E: Scheduled Events state & durable storage
  const [scheduledEvents, setScheduledEvents] = useState<ScheduledEvent[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const stored = localStorage.getItem('taio_scheduled_events');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('taio_scheduled_events', JSON.stringify(scheduledEvents));
      saveDurableState('scheduledEvents', scheduledEvents, Date.now());
    } catch (e) {
      console.warn('Failed to persist scheduledEvents:', e);
    }
  }, [scheduledEvents]);

  const addScheduledEvent = useCallback((event: any): string => {
    const id = event.id || `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newEvent: ScheduledEvent = {
      ...event,
      id,
      category: event.category || 'event',
      startDate: event.startDate || getDeviceCalendarDate(),
      updatedAt: Date.now(),
    };
    setScheduledEvents(prev => [newEvent, ...prev]);
    return id;
  }, []);

  const updateScheduledEvent = useCallback((id: string, patch: Partial<ScheduledEvent>) => {
    setScheduledEvents(prev => prev.map(ev => {
      if (ev.id !== id) return ev;
      return { ...ev, ...patch, updatedAt: Date.now() };
    }));
  }, []);

  const deleteScheduledEvent = useCallback((id: string) => {
    setScheduledEvents(prev => prev.map(ev => {
      if (ev.id !== id) return ev;
      return { ...ev, deletedAt: Date.now(), updatedAt: Date.now() };
    }));
  }, []);

  const addOccurrenceException = useCallback((eventId: string, date: string, override: EventOccurrenceOverride) => {
    setScheduledEvents(prev => prev.map(ev => {
      if (ev.id !== eventId) return ev;
      const exceptions = { ...(ev.exceptions || {}), [date]: override };
      return { ...ev, exceptions, updatedAt: Date.now() };
    }));
  }, []);

  // PRD FIX v0.3.30 Part E2: Free Timers State & Operations
  const [freeTimers, setFreeTimers] = useState<FreeTimer[]>(() => loadFreeTimers());

  useEffect(() => {
    saveFreeTimers(freeTimers);
  }, [freeTimers]);

  const addFreeTimer = (timer: FreeTimer) => {
    setFreeTimers(prev => {
      if (prev.length >= 3) return prev;
      return [...prev, timer];
    });

    if (timer.mode === 'at_time' && timer.atTimeStr) {
      const todayDate = getDeviceCalendarDate();
      setDailyCardItems(prev => [
        {
          id: `dc-${Date.now()}`,
          text: timer.title,
          date: todayDate,
          start: timer.atTimeStr,
          status: 'open',
          carryCount: 0,
          origin: 'planned',
        },
        ...prev,
      ]);
      setToastMsg(`Đã thêm lịch nhắc "${timer.title}" lúc ${timer.atTimeStr} vào Thẻ ngày`);
    } else {
      setToastMsg(`Đã bắt đầu: ${timer.title}`);
    }
  };

  const togglePauseFreeTimer = (id: string) => {
    setFreeTimers(prev => prev.map(t => {
      if (t.id !== id) return t;
      const now = Date.now();
      if (t.status === 'paused') {
        const pausedDuration = t.pausedAt ? now - t.pausedAt : 0;
        const newEndsAt = t.endsAt ? t.endsAt + pausedDuration : undefined;
        return {
          ...t,
          status: 'running',
          pausedAt: undefined,
          endsAt: newEndsAt,
        };
      } else {
        return {
          ...t,
          status: 'paused',
          pausedAt: now,
        };
      }
    }));
  };

  const addFreeTimerSeconds = (id: string, seconds: number) => {
    setFreeTimers(prev => prev.map(t => {
      if (t.id !== id) return t;
      const baseEnds = t.endsAt || Date.now();
      return {
        ...t,
        endsAt: baseEnds + seconds * 1000,
      };
    }));
  };

  const finishFreeTimer = (timer: FreeTimer, recordToLog: boolean) => {
    const elapsedSec = getFreeTimerElapsedSeconds(timer);
    const elapsedMins = Math.max(1, Math.round(elapsedSec / 60));

    if (recordToLog) {
      const todayDate = getDeviceCalendarDate();
      setDailyCardItems(prev => [
        {
          id: `dc-${Date.now()}`,
          text: timer.title,
          date: todayDate,
          status: 'done',
          carryCount: 0,
          origin: 'planned',
          extra: {
            actualMinutes: elapsedMins,
          },
        },
        ...prev,
      ]);
      setToastMsg(`Đã ghi nhận ${elapsedMins} phút vào sổ tay thời gian`);
    }

    setFreeTimers(prev => prev.filter(t => t.id !== timer.id));
  };

  const deleteFreeTimer = (id: string) => {
    setFreeTimers(prev => prev.filter(t => t.id !== id));
  };

  const restartFreeTimer = (id: string) => {
    setFreeTimers(prev => prev.map(t => {
      if (t.id !== id) return t;
      const now = Date.now();
      const dur = t.totalDurationSeconds || 300;
      return {
        ...t,
        status: 'running',
        startedAt: now,
        pausedAt: undefined,
        endsAt: now + dur * 1000,
      };
    }));
  };

  // v0.3.2 B26 & v0.3.61 Part F1: Mini app Lists start empty for real user state
  const [lists, setLists] = useState<AppList[]>([]);
  const [listItems, setListItems] = useState<ListItem[]>([]);
  const [activeListId, setActiveListId] = useState<string | null>(null);
  const [isListsModalOpen, setIsListsModalOpen] = useState<boolean>(false);

  const createList = (name: string, type: ListType, tag?: string): string => {
    const newList: AppList = {
      id: `lst-${Date.now()}`,
      name,
      type,
      tag: tag ? (tag.startsWith('#') ? tag : `#${tag}`) : undefined,
      pinned: false,
      archived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setLists(prev => [newList, ...prev]);
    setActiveListId(newList.id);
    setCelebrationMsg(`Đã tạo danh sách mới: "${name}"!`);
    return newList.id;
  };

  const archiveList = (id: string) => {
    setLists(prev => prev.map(l => l.id === id ? { ...l, archived: !l.archived } : l));
  };

  const togglePinList = (id: string) => {
    setLists(prev => prev.map(l => l.id === id ? { ...l, pinned: !l.pinned } : l));
  };

  const addListItem = (listId: string, text: string, extra?: Partial<ListItem>) => {
    const targetList = lists.find(l => l.id === listId);
    const nowStr = new Date().toISOString();
    const newItem: ListItem = {
      id: `li-${Date.now()}`,
      listId,
      text,
      note: extra?.note,
      order: 1,
      archived: false,
      createdAt: nowStr,
      updatedAt: nowStr,
      source: extra?.source || 'typed',
      links: extra?.links || (extra?.goalId ? [{ kind: 'goal', id: extra.goalId }] : []),
      ideaState: targetList?.type === 'idea' ? (extra?.ideaState || 'new') : undefined,
      usedIn: extra?.usedIn,
      goalId: extra?.goalId,
      goalName: goals.find(g => g.id === extra?.goalId)?.name,
      startDate: extra?.startDate,
      deadline: extra?.deadline,
      projectStatus: targetList?.type === 'project' ? (extra?.projectStatus || 'active') : undefined,
      progressMode: extra?.progressMode || 'manual',
      progress: extra?.progress ?? 0,
      nextAction: extra?.nextAction,
      timeSpentMinutes: extra?.timeSpentMinutes ?? 0,
      checked: targetList?.type === 'checklist' ? false : undefined,
    };
    setListItems(prev => [newItem, ...prev]);
    setLists(prev => prev.map(l => l.id === listId ? { ...l, updatedAt: nowStr } : l));
    setCelebrationMsg(`Đã thêm mục vào danh sách!`);
  };

  const toggleListItemCheck = (itemId: string) => {
    setListItems(prev => prev.map(i => i.id === itemId ? { ...i, checked: !i.checked, updatedAt: new Date().toISOString() } : i));
  };

  const updateListItem = (itemId: string, patch: Partial<ListItem>) => {
    setListItems(prev => prev.map(i => i.id === itemId ? { ...i, ...patch, updatedAt: new Date().toISOString() } : i));
  };

  const archiveListItem = (itemId: string) => {
    setListItems(prev => prev.map(i => i.id === itemId ? { ...i, archived: true, updatedAt: new Date().toISOString() } : i));
  };

  // v0.3.4 B27: Profile, Personalization and Community links
  const [userProfileDetail, setUserProfileDetail] = useState<UserProfileDetail>(INITIAL_USER_PROFILE_DETAIL);
  const [communityConfig] = useState<CommunityRemoteConfig>(INITIAL_COMMUNITY_CONFIG);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState<boolean>(false);

  const updateUserProfileDetail = (patch: Partial<UserProfileDetail>) => {
    setUserProfileDetail(prev => ({ ...prev, ...patch }));
    setCelebrationMsg('Đã cập nhật thông tin cá nhân & cài đặt!');
  };

  // v0.3.3 C6.1: Screen Dwell Statistics
  const [screenDwells, setScreenDwells] = useState<ScreenDwellEvent[]>([]);
  const recordScreenDwell = (screenId: string, dwellSeconds: number, source: string = 'tab_tap') => {
    if (userProfileDetail.analyticsOptOut) return;
    const device = typeof window !== 'undefined' && window.innerWidth < 600 ? 'phone' : typeof window !== 'undefined' && window.innerWidth < 1024 ? 'tablet' : 'desktop';
    const ev: ScreenDwellEvent = {
      screenId,
      dwellSeconds,
      enteredAt: new Date().toISOString(),
      source,
      deviceClass: device,
    };
    setScreenDwells(prev => [ev, ...prev.slice(0, 49)]);
  };

  // v0.3.16 B28: Quẹt thẻ nhiệm vụ (Backlog Swipe Review)
  const [backlogCards, setBacklogCards] = useState<BacklogCard[]>(INITIAL_BACKLOG_CARDS);
  const [isSwipeModalOpen, setIsSwipeModalOpen] = useState<boolean>(false);
  const [isNativePlatform, setIsNativePlatform] = useState<boolean>(() => detectRuntimeCapabilities().isNative);
  const [nativePlatformName, setNativePlatformName] = useState<'ios' | 'android' | 'web'>(() => detectRuntimeCapabilities().platform);
  const listItemsRef = useRef(listItems);
  listItemsRef.current = listItems;

  // PRD v0.3.63 Part B: WorkGroups & Weekly Time Budgets (chỉ nối dây, quy tắc nằm trong features/workgroups)
  const [workGroups, setWorkGroups] = useState<WorkGroup[]>(() =>
    createWorkGroupsFromPreset(getRecommendedPresetForProfile(profile?.type))
  );
  const workGroupsRef = useRef(workGroups);
  workGroupsRef.current = workGroups;
  const [weeklyBudgetHours, setWeeklyBudgetHoursState] = useState<number>(DEFAULT_WEEKLY_BUDGET_HOURS);
  const [workGroupBudgetHistory, setWorkGroupBudgetHistory] = useState<WorkGroupBudgetSnapshot[]>([]);
  const [swipePriorityGroupId, setSwipePriorityGroupId] = useState<string | null>(null);

  const recordWorkGroupBudgetSnapshot = useCallback((groupsOverride?: WorkGroup[], hoursOverride?: number) => {
    const targetGroups = groupsOverride || workGroupsRef.current;
    const targetHours = hoursOverride ?? weeklyBudgetHours;
    const weekStart = getCalendarWeekRange(getDeviceCalendarDate()).startDate;
    const snap = buildBudgetSnapshot(targetGroups, targetHours, weekStart, Date.now());
    setWorkGroupBudgetHistory(prev => {
      const idx = prev.findIndex(s => s.effectiveFrom === weekStart);
      const next = idx >= 0
        ? prev.map((s, i) => (i === idx ? snap : s))
        : [...prev, snap].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
      saveDurableState('workGroupBudgetHistory', next, Date.now());
      return next;
    });
  }, [weeklyBudgetHours]);

  const setWeeklyBudgetHours = useCallback((hours: number) => {
    const clamped = Math.max(1, Math.min(168, Number(hours) || DEFAULT_WEEKLY_BUDGET_HOURS));
    setWeeklyBudgetHoursState(clamped);
    saveDurableState('weeklyBudgetHours', clamped, Date.now());
    recordWorkGroupBudgetSnapshot(workGroupsRef.current, clamped);
  }, [recordWorkGroupBudgetSnapshot]);

  const updateWorkGroupPercent = useCallback((groupId: string, percent: number) => {
    const nowTs = Date.now();
    const res = updateGroupTargetPercent(workGroupsRef.current, groupId, percent, nowTs);
    workGroupsRef.current = res.groups;
    setWorkGroups(res.groups);
    saveDurableState('workGroups', res.groups, nowTs);
    recordWorkGroupBudgetSnapshot(res.groups, weeklyBudgetHours);
  }, [recordWorkGroupBudgetSnapshot, weeklyBudgetHours]);

  const updateWorkGroupMeta = useCallback((groupId: string, patch: Partial<WorkGroup>) => {
    const nowTs = Date.now();
    setWorkGroups(prev => {
      const next = prev.map(g => (g.id === groupId ? { ...g, ...patch, updatedAt: nowTs } : g));
      saveDurableState('workGroups', next, nowTs);
      return next;
    });
  }, []);

  const applyWorkGroupPreset = useCallback((presetId: WorkGroupPresetId) => {
    const nowTs = Date.now();
    const next = createWorkGroupsFromPreset(presetId, nowTs);
    workGroupsRef.current = next;
    setWorkGroups(next);
    saveDurableState('workGroups', next, nowTs);
    recordWorkGroupBudgetSnapshot(next, weeklyBudgetHours);
  }, [recordWorkGroupBudgetSnapshot, weeklyBudgetHours]);

  const addCustomWorkGroup = useCallback((name: string, color: string, icon: string = 'Layers'): string => {
    const nowTs = Date.now();
    const newId = `wg-${nowTs}-${Math.random().toString(36).slice(2, 5)}`;
    const newGroup: WorkGroup = {
      id: newId,
      name: name.trim(),
      color: color || '#2563EB',
      icon,
      order: workGroupsRef.current.length + 1,
      targetPercent: 0,
      updatedAt: nowTs,
    };
    const next = [...workGroupsRef.current, newGroup];
    workGroupsRef.current = next;
    setWorkGroups(next);
    saveDurableState('workGroups', next, nowTs);
    recordWorkGroupBudgetSnapshot(next, weeklyBudgetHours);
    return newId;
  }, [recordWorkGroupBudgetSnapshot, weeklyBudgetHours]);

  const archiveWorkGroup = useCallback((groupId: string) => {
    const nowTs = Date.now();
    const next = workGroupsRef.current.map(g => (g.id === groupId ? { ...g, archived: true, targetPercent: 0, updatedAt: nowTs } : g));
    workGroupsRef.current = next;
    setWorkGroups(next);
    saveDurableState('workGroups', next, nowTs);
    recordWorkGroupBudgetSnapshot(next, weeklyBudgetHours);
  }, [recordWorkGroupBudgetSnapshot, weeklyBudgetHours]);

  const recentAddCacheRef = useRef<Map<string, { id: string; at: number }>>(new Map());
  const recentSwipeActionRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const recentSendListRef = useRef<{ id: string; at: number }>({ id: '', at: 0 });

  const isHydratedRef = useRef<boolean>(false);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [systemDarkTick, setSystemDarkTick] = useState<number>(0);
  const pendingWindowBusQueueRef = useRef<WindowBusMessage[]>([]);
  const lastRemoteAppliedTaskFocusSigRef = useRef<string | null>(null);
  const skipNextBroadcastRef = useRef<Record<string, boolean>>({});
  const processWindowBusMessageRef = useRef<((msg: WindowBusMessage) => Promise<void>) | null>(null);
  const timerSeqRef = useRef<number>(0);
  const lastClockPayloadSigRef = useRef<string>('');
  const pushClockStateNowRef = useRef<((force?: boolean) => void) | null>(null);

  useEffect(() => {
    const caps = detectRuntimeCapabilities();
    setIsNativePlatform(caps.isNative);
    setNativePlatformName(caps.platform);
    // D5 v0.3.17: Inside native iOS/Android or on phone screen (<768px), Auto or legacy default resolves to phone look
    if (caps.isNative || (typeof window !== 'undefined' && window.innerWidth < 768)) {
      setDeviceLook(prev => (prev === 'auto' ? 'phone' : prev));
    }
  }, []);

  const handleSwipeAction = (
    cardId: string, 
    action: 'plan' | 'later' | 'done_now' | 'drop', 
    planDetails?: {
      durationMins: number;
      deadline?: string;
      isUrgentDeadline?: boolean;
      goalId?: string;
      customStartTime?: string;
      customEndTime?: string;
    }
  ) => {
    const nowSwipe = Date.now();
    const swipeKey = `${cardId}:${action}`;
    if (recentSwipeActionRef.current.key === swipeKey && nowSwipe - recentSwipeActionRef.current.at < 500) {
      return;
    }
    recentSwipeActionRef.current = { key: swipeKey, at: nowSwipe };

    const card = backlogCards.find(c => c.id === cardId);
    if (!card) return;

    if (action === 'plan') {
      const duration = planDetails?.durationMins || card.estimatedMinutes || 30;
      const targetGoalId = planDetails?.goalId !== undefined ? planDetails.goalId : card.goalId;
      const goal = goals.find(g => g.id === targetGoalId);
      const deadlineLabel = planDetails?.deadline || 'Hôm nay';
      const isUrgent = planDetails?.isUrgentDeadline ?? (deadlineLabel === 'Hôm nay' || deadlineLabel === 'Tuần này');
      const isImportant = !!targetGoalId;

      // B28 v0.3.16 Point 2: Priority quadrant calculation
      const computedQuadrant: 1 | 2 | 3 | 4 = isImportant
        ? (isUrgent ? 1 : 2)
        : (isUrgent ? 3 : 4);

      // B28 v0.3.16 Point 3: Slot suggestion (inside blocks reserved for that goal first, then free gaps / interruption buffer)
      const reservedGoalBlock = targetGoalId
        ? blocks.find(b => b.goalId === targetGoalId && b.status !== 'done')
        : undefined;
      const startTime = planDetails?.customStartTime
        || (reservedGoalBlock ? reservedGoalBlock.startTime : (targetGoalId ? '15:00' : '11:15'));
      const [startH, startM] = startTime.split(':').map(Number);
      const totalEndMins = (startH || 15) * 60 + (startM || 0) + duration;
      const endH = String(Math.floor(totalEndMins / 60) % 24).padStart(2, '0');
      const endM = String(totalEndMins % 60).padStart(2, '0');
      const endTime = planDetails?.customEndTime || `${endH}:${endM}`;

      // 1. Add to plan / timeblocks linked to goalId
      addNewBlock({
        title: card.text,
        startTime,
        endTime,
        type: targetGoalId ? 'deep' : 'interruption',
        status: 'planned',
        goalId: targetGoalId || undefined,
        goalName: goal?.name || (targetGoalId ? card.goalName : undefined),
        quadrant: computedQuadrant,
        isImportant,
        isUrgent,
        estimatedMinutes: duration,
        deadline: deadlineLabel,
        notes: `Xếp lịch từ Quẹt thẻ nhiệm vụ (${deadlineLabel}): ${card.note || ''}`,
      });

      // 2. Also add to today's daily card
      addDailyCardItem({
        text: card.text,
        groupId: card.groupId,
        goalId: targetGoalId || undefined,
        origin: 'planned',
        start: startTime,
        end: endTime,
      });

      // 2b. If this card originated from an Idea list item, mark it used
      if (card.type === 'idea' && card.sourceId) {
        const usedDay = getDeviceCalendarDate();
        setListItems(prev => prev.map(li => (li.id === card.sourceId ? { ...li, ideaState: 'used', usedIn: usedDay, updatedAt: new Date().toISOString() } : li)));
      }

      // 3. B28 v0.3.16 Point 1: If the goal has projects (B26), update/link in project list
      if (targetGoalId) {
        const nowStr = new Date().toISOString();
        setListItems(prev => {
          const hasMatchingProject = prev.some(li => li.goalId === targetGoalId && li.projectStatus !== undefined);
          if (hasMatchingProject) {
            return prev.map(li =>
              li.goalId === targetGoalId && li.projectStatus !== undefined
                ? {
                    ...li,
                    nextAction: card.text,
                    timeSpentMinutes: (li.timeSpentMinutes || 0) + duration,
                    updatedAt: nowStr,
                  }
                : li
            );
          }
          const projectList = lists.find(l => l.type === 'project');
          if (!projectList) return prev;
          const newProjItem: ListItem = {
            id: `li-proj-${Date.now()}`,
            listId: projectList.id,
            text: `Dự án: ${goal?.name || card.text}`,
            order: 1,
            archived: false,
            createdAt: nowStr,
            updatedAt: nowStr,
            source: 'inbox',
            goalId: targetGoalId,
            goalName: goal?.name,
            deadline: deadlineLabel,
            projectStatus: 'active',
            progressMode: 'auto',
            progress: goal?.progressPercent || 25,
            nextAction: card.text,
            timeSpentMinutes: duration,
          };
          return [newProjItem, ...prev];
        });

        // 4. B28 v0.3.16 Point 4: Time counts for the goal (planned minutes & progress)
        setGoals(prev => prev.map(g =>
          g.id === targetGoalId
            ? {
                ...g,
                plannedMinutesTotal: (g.plannedMinutesTotal || g.dailyBudgetMins) + duration,
                updatedAt: Date.now(),
              }
            : g
        ));
      }

      const groupNameMap: Record<1 | 2 | 3 | 4, string> = {
        1: 'Khẩn cấp & Quan trọng',
        2: 'Quan trọng, chưa khẩn',
        3: 'Khẩn cấp, không quan trọng',
        4: 'Không khẩn, không quan trọng',
      };
      setBacklogCards(prev => prev.filter(c => c.id !== cardId));
      setCelebrationMsg(`Đã xếp lịch "${card.text}" (${startTime}–${endTime} · ${groupNameMap[computedQuadrant]})!`);
    } else if (action === 'done_now') {
      const prevTimer = timerMinutesRemaining;
      const dur = card.estimatedMinutes || 15;
      setTimerMinutesRemaining(dur);
      setIsTimerRunning(true);
      setCurrentTab('now');
      setIsSwipeModalOpen(false);
      setBacklogCards(prev => prev.filter(c => c.id !== cardId));
      if (card.goalId) {
        setGoals(prev => prev.map(g =>
          g.id === card.goalId
            ? {
                ...g,
                actualMinutesTotal: (g.actualMinutesTotal || 0) + dur,
                updatedAt: Date.now(),
              }
            : g
        ));
      }
      // B28 v0.3.11: Tap the card = Làm ngay, with a 3-second "Hoàn tác" (undo) toast
      showToast(`Đang làm ngay: "${card.text}"`, () => {
        setBacklogCards(prev => [card, ...prev]);
        setTimerMinutesRemaining(prevTimer);
        setIsSwipeModalOpen(true);
      });
    } else if (action === 'later') {
      setBacklogCards(prev => {
        const remaining = prev.filter(c => c.id !== cardId);
        return [...remaining, { ...card, snoozesCount: card.snoozesCount + 1, updatedAt: Date.now() }];
      });
      setCelebrationMsg(`Đã dời thẻ "${card.text}" để xem lại sau.`);
    } else if (action === 'drop') {
      setBacklogCards(prev => prev.filter(c => c.id !== cardId));
      setCelebrationMsg(`Đã bỏ hẳn thẻ khỏi danh sách.`);
    }
  };

  // v0.3.6 B29: Câu hỏi nhắc việc (Reminder Questions)
  const [reminderQuestions] = useState<ReminderQuestion[]>(INITIAL_REMINDER_QUESTIONS);
  const [isQuestionsModalOpen, setIsQuestionsModalOpen] = useState<boolean>(false);
  const [activeQuestion, setActiveQuestion] = useState<ReminderQuestion | null>(INITIAL_REMINDER_QUESTIONS[0] || null);

  const triggerReminderQuestion = (triggerType: string) => {
    const q = reminderQuestions.find(item => item.triggerType === triggerType) || reminderQuestions[0];
    if (q) {
      setActiveQuestion(q);
      setIsQuestionsModalOpen(true);
    }
  };

  // v0.3.7 B30 & v0.3.59 Part A: Active Capture (no mock initial places)
  const [isActiveCaptureOpen, setIsActiveCaptureOpen] = useState<boolean>(false);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [passiveSuggestions, setPassiveSuggestions] = useState<PassiveTimeSuggestion[]>(() => {
    const localMotion = loadUnconfirmedMotionSuggestions();
    return [...localMotion, ...INITIAL_PASSIVE_SUGGESTIONS];
  });

  // PRD FIX v0.3.30 Part B2 & B3: Poll Core Motion on iPhone
  useEffect(() => {
    if (!isNativePlatform || !isMotionTrackingEnabled()) return;

    const syncMotion = async () => {
      try {
        const nowSec = Math.floor(Date.now() / 1000);
        const lastQuery = getLastMotionQueryTimestamp();
        const sevenDaysAgo = nowSec - 7 * 86400;
        const fromSec = Math.max(sevenDaysAgo, lastQuery > 0 ? lastQuery : nowSec - 86400);

        const rawSegments = await queryMotionSegments(fromSec, nowSec);
        if (rawSegments.length === 0) return;

        const pedometerRes = await queryPedometer(fromSec, nowSec);

        const completedIntervals = (dailyCardItems || [])
          .filter(item => item.status === 'done' && item.start && item.end)
          .map(item => {
            const [sh, sm] = (item.start || '00:00').split(':').map(Number);
            const [eh, em] = (item.end || '00:00').split(':').map(Number);
            const d = new Date();
            const startD = new Date(d.getFullYear(), d.getMonth(), d.getDate(), sh, sm, 0);
            const endD = new Date(d.getFullYear(), d.getMonth(), d.getDate(), eh, em, 0);
            return {
              startSec: Math.floor(startD.getTime() / 1000),
              endSec: Math.floor(endD.getTime() / 1000),
              title: item.text,
            };
          });

        const newSuggestions = buildMotionSegments(
          rawSegments,
          completedIntervals,
          () => pedometerRes.steps
        );

        if (newSuggestions.length > 0) {
          setPassiveSuggestions(prev => {
            const existingIds = new Set(prev.map(p => p.id));
            const fresh = newSuggestions.filter(n => !existingIds.has(n.id));
            return [...fresh, ...prev];
          });
          saveUnconfirmedMotionSuggestions(newSuggestions);
        }

        setLastMotionQueryTimestamp(nowSec);
      } catch (err) {
        console.warn('[AppContext] syncMotion failed', err);
      }
    };

    syncMotion();
    const handleVis = () => { if (document.visibilityState === 'visible') syncMotion(); };
    document.addEventListener('visibilitychange', handleVis);
    return () => document.removeEventListener('visibilitychange', handleVis);
  }, [isNativePlatform, dailyCardItems]);

  const acceptPassiveSuggestion = (id: string, customTitle?: string) => {
    const suggestion = passiveSuggestions.find(s => s.id === id);
    if (!suggestion) return;

    const title = (customTitle || '').trim() || suggestion.suggestedActivity;

    // Add to daily card as completed task with actualMinutes & steps (spec B3.2)
    addDailyCardItem({
      text: title,
      goalId: suggestion.goalId,
      origin: suggestion.category === 'travel' ? 'interruption' : 'unplanned_goal',
      start: suggestion.startTime,
      end: suggestion.endTime,
      status: 'done',
      extra: {
        actualMinutes: suggestion.durationMins,
        steps: suggestion.steps,
      },
    });

    // Add segment to time ledger
    setTimeLedger(prev => [
      ...prev,
      {
        id: `tls-${Date.now()}`,
        start: suggestion.startTime,
        end: suggestion.endTime,
        durationMins: suggestion.durationMins,
        category: suggestion.category === 'travel' ? 'interruption' : 'goal_work',
        label: title,
      }
    ]);

    setPassiveSuggestions(prev => prev.map(s => s.id === id ? { ...s, status: 'accepted' } : s));
    if (suggestion.source === 'motion') {
      dismissMotionSuggestion(id);
    }
    setCelebrationMsg(`Đã ghi vào sổ: "${title}" (${suggestion.durationMins} phút)!`);
  };

  const ignorePassiveSuggestion = (id: string) => {
    const suggestion = passiveSuggestions.find(s => s.id === id);
    if (suggestion?.source === 'motion') {
      dismissMotionSuggestion(id);
    }
    setPassiveSuggestions(prev => prev.map(s => s.id === id ? { ...s, status: 'ignored' } : s));
  };

  const backfillTime = (entry: Omit<BackfillEntry, 'id'>) => {
    const goal = goals.find(g => g.id === entry.goalId);
    // Add to daily card
    addDailyCardItem({
      text: entry.note || `Ghi bù: ${entry.category}`,
      goalId: entry.goalId,
      origin: entry.origin,
      start: entry.startTime,
      end: entry.endTime,
      displacedItemTitle: entry.displacedBlockTitle,
    });

    // Add to time ledger
    setTimeLedger(prev => [
      ...prev,
      {
        id: `tls-${Date.now()}`,
        start: entry.startTime,
        end: entry.endTime,
        durationMins: entry.durationMins,
        category: entry.origin === 'interruption' ? 'interruption' : 'goal_work',
        label: entry.note || `Ghi bù ${entry.category}`,
      }
    ]);

    setCelebrationMsg(`Đã ghi bù thành công ${entry.durationMins} phút (${entry.startTime} - ${entry.endTime})!`);
  };

  const savePlace = (newPlace: SavedPlace) => {
    setSavedPlaces(prev => {
      const idx = prev.findIndex(p => p.id === newPlace.id);
      if (idx >= 0) {
        return prev.map(p => p.id === newPlace.id ? newPlace : p);
      }
      return [...prev, newPlace];
    });
    showToast(i18n.t('journal:geofence.savePlace', 'Đã lưu địa điểm') + `: ${newPlace.name}`);
  };

  const deletePlace = (placeId: string) => {
    recordTombstone(placeId);
    removePlaceRegion(placeId).catch(() => {});
    setSavedPlaces(prev => prev.filter(p => p.id !== placeId));
  };

  const togglePlaceLocation = async (placeId: string) => {
    const target = savedPlaces.find(p => p.id === placeId);
    if (!target) return;

    const willMonitor = !target.isMonitoring;
    if (!willMonitor) {
      await removePlaceRegion(target.id);
      setSavedPlaces(prev =>
        prev.map(p => (p.id === placeId ? { ...p, isMonitoring: false, isCurrentLocation: false } : p))
      );
      return;
    }

    if (typeof target.latitude !== 'number' || typeof target.longitude !== 'number') {
      showToast(
        i18n.t('journal:geofence.coordsMissing', 'Vui lòng nhập hoặc lấy toạ độ trước khi bật giám sát.'),
        undefined,
        'error'
      );
      return;
    }

    const activeCount = savedPlaces.filter(p => p.isMonitoring && p.id !== placeId).length;
    if (activeCount >= MAX_GEOFENCE_REGIONS) {
      showToast(
        i18n.t('journal:geofence.maxRegionsError', 'iOS chỉ cho phép giám sát tối đa 20 vùng cùng lúc. Vui lòng tắt bớt một địa điểm khác.'),
        undefined,
        'error'
      );
      return;
    }

    const perm = await requestGeofencePermissionIfNeeded();
    if (!perm.granted && perm.status !== 'notDetermined' && perm.status !== '0') {
      showToast(
        i18n.t('journal:geofence.permissionDenied', 'Quyền vị trí (Luôn cho phép) đã bị từ chối. Tính năng nhắc theo vị trí đã tắt êm; các phần khác của app vẫn hoạt động bình thường.'),
        undefined,
        'error'
      );
      return;
    }

    const res = await registerPlaceRegion(target);
    if (!res.ok) {
      const isLimit = res.error?.includes('20');
      showToast(
        isLimit
          ? i18n.t('journal:geofence.maxRegionsError', 'iOS chỉ cho phép giám sát tối đa 20 vùng cùng lúc. Vui lòng tắt bớt một địa điểm khác.')
          : (res.error || i18n.t('journal:geofence.permissionDenied', 'Không thể bật giám sát vị trí.')),
        undefined,
        'error'
      );
      return;
    }

    setSavedPlaces(prev =>
      prev.map(p => (p.id === placeId ? { ...p, isMonitoring: true } : p))
    );
  };

  const savedPlacesRef = useRef(savedPlaces);
  savedPlacesRef.current = savedPlaces;

  useEffect(() => {
    const unsubscribe = subscribeGeofenceEvents(({ placeId, event }) => {
      const place = savedPlacesRef.current.find(p => p.id === placeId);
      if (!place) return;

      setSavedPlaces(prev =>
        prev.map(p => (p.id === placeId ? { ...p, isCurrentLocation: event === 'arrive' } : p))
      );

      const matchingRules = (place.rules || []).filter(r => r.trigger === event);
      matchingRules.forEach(rule => {
        if (rule.actionType === 'remind_task') {
          const title = i18n.t('journal:geofence.remindTitle', { place: place.name, defaultValue: `Nhắc việc tại ${place.name}` });
          scheduleNativeNotification({
            id: `geofence-${place.id}-${rule.id}-${Date.now()}`,
            title,
            body: rule.taskTitle,
            delaySeconds: 1,
          }).catch(() => {});
          showToast(`${title}: ${rule.taskTitle}`);
        } else if (rule.actionType === 'time_segment') {
          const todayStr = getDeviceCalendarDate();
          const startStr = getDeviceTimeString();
          addDailyCardItem({
            text: rule.taskTitle,
            start: startStr,
            date: todayStr,
            origin: 'interruption',
            status: 'in_progress',
            extra: { estimateMins: 30, geofencePlaceId: place.id, startedAt: Date.now() },
          });
          showToast(
            i18n.t('journal:geofence.timeSegmentOpened', {
              task: rule.taskTitle,
              place: place.name,
              defaultValue: `Đã mở đoạn ghi nhận thời gian "${rule.taskTitle}" tại ${place.name}.`,
            })
          );
        } else if (rule.actionType === 'auto_done') {
          const eventLabel = event === 'arrive'
            ? i18n.t('journal:geofence.triggerArrive', 'đến')
            : i18n.t('journal:geofence.triggerLeave', 'rời');
          const confirmMsg = i18n.t('journal:geofence.confirmAutoDone', {
            event: eventLabel,
            place: place.name,
            task: rule.taskTitle,
            defaultValue: `Bạn vừa ${eventLabel} "${place.name}". Đánh dấu hoàn thành "${rule.taskTitle}"?`,
          });
          showToast(
            confirmMsg,
            () => {
              const todayStr = getDeviceCalendarDate();
              const match = dailyCardItemsRef.current.find(
                it => it.date === todayStr && it.status !== 'done' && it.status !== 'dropped' && it.text.toLowerCase().includes(rule.taskTitle.toLowerCase())
              );
              if (match) {
                updateDailyCardItem(match.id, { status: 'done' });
              } else {
                addDailyCardItem({
                  text: rule.taskTitle,
                  date: todayStr,
                  origin: 'interruption',
                  status: 'done',
                });
              }
            },
            'confirmation',
            i18n.t('journal:geofence.confirmBtn', 'Xác nhận xong')
          );
        }
      });
    });
    return unsubscribe;
  }, []);

  // v0.3.0 / v0.23.0 B24: Data Export for AI Assistant State
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [shareToken, setShareToken] = useState<string>('taio_sec_tok_9f8a7e6d5c4b3a210987654321fedcba');

  const rotateShareToken = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let newToken = 'taio_sec_tok_';
    for (let i = 0; i < 32; i++) {
      newToken += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setShareToken(newToken);
    setCelebrationMsg('Đã tạo mã token bảo mật mới. Các link cũ đã được vô hiệu hóa an toàn!');
  };

  const addDailyCardItem = useCallback((item: {
    text: string;
    groupId?: string;
    goalId?: string;
    goalName?: string;
    milestoneId?: string;
    milestoneName?: string;
    origin?: ItemOrigin;
    start?: string;
    end?: string;
    displacedItemId?: string;
    displacedItemTitle?: string;
    displacedMinutes?: number;
    date?: string;
    status?: ItemStatus;
    parallelOf?: string;
    extra?: Record<string, unknown>;
    recordSource?: 'user' | 'auto_elapsed' | 'manual_log';
    isDefaultEstimate?: boolean;
    allowDuplicate?: boolean;
  }): string => {
    const targetDate = item.date || selectedCardDate;
    const nowTs = Date.now();
    const dedupKey = `${normalizeTaskTextForDedup(item.text)}|${targetDate}|${item.start || ''}`;

    // PRD v0.3.63 Part C: Prevent rapid double trigger / same-millisecond StrictMode duplication (< 500ms)
    const cached = recentAddCacheRef.current.get(dedupKey);
    if (cached && nowTs - cached.at < 500) {
      return cached.id;
    }

    // PRD v0.3.61 Part C4: Guard against accidental duplicate creation within 60s
    if (!item.allowDuplicate) {
      const dupCheck = findRecentDuplicateCard(
        dailyCardItemsRef.current,
        { text: item.text, date: targetDate, start: item.start },
        nowTs,
        60_000
      );
      if (dupCheck.isDuplicate && dupCheck.existingItem) {
        showToast(i18n.t('journal:dedup.alreadyExists', 'Việc này đã có'));
        return dupCheck.existingItem.id;
      }
    }

    const goal = goals.find(g => g.id === item.goalId);
    const milestone = goal?.milestones?.find(m => m.id === item.milestoneId);
    const deviceLabel = isNativePlatform ? nativePlatformName : (typeof navigator !== 'undefined' && navigator.platform ? navigator.platform : 'desktop');
    const newItem: DailyCardItem = {
      id: `dc-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
      text: item.text,
      date: targetDate,
      groupId: item.groupId,
      goalId: item.goalId,
      goalName: item.goalName || goal?.name,
      milestoneId: item.milestoneId,
      milestoneName: item.milestoneName || milestone?.name,
      start: item.start,
      end: item.end,
      status: item.status || 'open',
      parallelOf: item.parallelOf,
      carryCount: 0,
      origin: item.origin || 'planned',
      recordSource: item.recordSource,
      isDefaultEstimate: item.isDefaultEstimate,
      createdAt: nowTs,
      deviceSource: deviceLabel,
      displacedItemId: item.displacedItemId,
      displacedItemTitle: item.displacedItemTitle,
      displacedMinutes: item.displacedMinutes,
      extra: item.extra,
      updatedAt: nowTs,
    };
    recentAddCacheRef.current.set(dedupKey, { id: newItem.id, at: nowTs });
    if (recentAddCacheRef.current.size > 50) {
      const oldestKey = recentAddCacheRef.current.keys().next().value;
      if (oldestKey) recentAddCacheRef.current.delete(oldestKey);
    }
    dailyCardItemsRef.current = [newItem, ...dailyCardItemsRef.current];
    setDailyCardItems(prev => {
      if (prev.some(x => x.id === newItem.id)) return prev;
      const next = [newItem, ...prev];
      saveDurableState('dailyCardItems', next, nowTs);
      return next;
    });
    if (newItem.status === 'in_progress') {
      setFocusTaskId(newItem.id);
    }
    return newItem.id;
  }, [goals, selectedCardDate, isNativePlatform, nativePlatformName, setFocusTaskId]);

  // PRD v0.3.63 Part C: Single idempotent list-item -> today transfer (500ms debounce + no setState side-effects)
  const sendListItemToToday = useCallback((itemId: string): string | null => {
    const nowTs = Date.now();
    const lastSent = recentSendListRef.current;
    if (lastSent.id === itemId && nowTs - lastSent.at < 500) {
      return null;
    }
    const li = listItemsRef.current.find(i => i.id === itemId && !i.archived);
    if (!li) return null;
    recentSendListRef.current = { id: itemId, at: nowTs };

    const todayStr = getDeviceCalendarDate();
    const suggested = !li.goalId
      ? suggestWorkGroup({
          text: li.text,
          groups: workGroupsRef.current,
          historyItems: dailyCardItemsRef.current,
          goals,
        })
      : null;

    const createdId = addDailyCardItem({
      text: li.text,
      date: todayStr,
      goalId: li.goalId,
      goalName: li.goalName,
      groupId: li.goalId ? undefined : (suggested?.groupId || undefined),
      origin: 'planned',
    });

    const isoNow = new Date(nowTs).toISOString();
    setListItems(prev => prev.map(i => (
      i.id === itemId
        ? { ...i, ideaState: i.ideaState !== undefined ? 'used' : i.ideaState, usedIn: todayStr, updatedAt: isoNow }
        : i
    )));
    showToast(i18n.t('journal:listToTodayToast', { title: li.text, defaultValue: `Đã đưa "${li.text}" vào hôm nay` }));
    return createdId;
  }, [addDailyCardItem, goals]);

  // PRD v0.3.63 Part B4.4: Move chronic carry-over item (>=10 carries) to Idea list
  const moveDailyCardItemToIdeaList = useCallback((itemId: string) => {
    const card = dailyCardItemsRef.current.find(c => c.id === itemId);
    if (!card) return;
    const nowTs = Date.now();
    const nowIso = new Date(nowTs).toISOString();
    let targetIdeaList = lists.find(l => l.type === 'idea' && !l.archived);
    let targetListId = targetIdeaList?.id;
    if (!targetListId) {
      targetListId = `lst-ideas-${nowTs}`;
      const newList: AppList = {
        id: targetListId,
        name: 'Ý tưởng TAIO.CLUB',
        type: 'idea',
        tag: '#ytuong',
        pinned: true,
        archived: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setLists(prev => [newList, ...prev]);
    }
    const newIdeaItem: ListItem = {
      id: `li-idea-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
      listId: targetListId,
      text: card.text,
      note: card.note,
      order: 1,
      archived: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      source: 'typed',
      ideaState: 'new',
      goalId: card.goalId,
      goalName: card.goalName,
    };
    setListItems(prev => [newIdeaItem, ...prev]);
    setDailyCardItems(prev => {
      const next = prev.map(it =>
        it.id === itemId ? { ...it, status: 'dropped' as const, dropReason: 'Đưa về danh sách ý tưởng', updatedAt: nowTs } : it
      );
      saveDurableState('dailyCardItems', next, nowTs);
      return next;
    });
    showToast(i18n.t('journal:movedToIdeaListToast', { title: card.text, defaultValue: `Đã đưa "${card.text}" về danh sách ý tưởng` }));
  }, [lists]);

  const updateDailyCardItem = useCallback((id: string, patch: Partial<DailyCardItem>): boolean => {
    const exists = dailyCardItemsRef.current.some(it => it.id === id);
    if (!exists) {
      return false;
    }
    const nowTs = Date.now();
    setDailyCardItems(prev => {
      const next = prev.map(it => {
        if (it.id !== id) return it;
        // PRD v0.3.39 Part E2.5: Gộp extra sâu theo từng khóa, không xóa các trường khác
        const mergedExtra = patch.extra !== undefined
          ? { ...(it.extra || {}), ...patch.extra }
          : it.extra;
        const merged: DailyCardItem = { ...it, ...patch, extra: mergedExtra, updatedAt: nowTs };
        // PRD v0.3.36 Part A4 & v0.3.58 Part A3: Việc xong phải luôn có end
        if ((merged.status === 'done' || merged.status === 'auto_done') && merged.start && !merged.end) {
          const startM = timeToMinutes(merged.start);
          const estM = (typeof merged.extra?.estimateMins === 'number' ? merged.extra.estimateMins : defaultTaskDurationMins);
          const frameEndM = startM + estM;
          const isItemToday = !merged.date || merged.date === getDeviceCalendarDate();
          const nowM = getDeviceTimeMinutes();
          const resolvedEndM = (isItemToday && merged.status === 'done' && nowM >= startM && nowM <= frameEndM) ? nowM : frameEndM;
          merged.end = minutesToTime(resolvedEndM % 1440);
        }
        return merged;
      });
      saveDurableState('dailyCardItems', next, nowTs);
      return next;
    });
    if (
      patch.status === 'done' ||
      patch.status === 'dropped' ||
      patch.status === 'left' ||
      patch.status === 'carried' ||
      patch.status === 'auto_done' ||
      patch.status === 'awaiting_confirm'
    ) {
      setFocusTaskIdState(curFocus => {
        if (curFocus === id) {
          focusTaskIdRef.current = null;
          saveDurableState('focusTaskId', null, nowTs);
          if (typeof window !== 'undefined') {
            try { window.localStorage.removeItem('taio_focus_task_id'); } catch {}
          }
          return null;
        }
        return curFocus;
      });
    } else if (patch.status === 'in_progress') {
      setFocusTaskId(id);
    }
    return true;
  }, [defaultTaskDurationMins, setFocusTaskId]);

  const removeDailyCardItem = (id: string) => {
    recordTombstone(id);
    if (focusTaskId === id) {
      setFocusTaskId(null);
    }
    setDailyCardItems(prev => {
      const next = prev.filter(it => it.id !== id);
      saveDurableState('dailyCardItems', next, Date.now());
      return next;
    });
  };

  const materializeTemplateBlock = useCallback((params: {
    templateItem: DailyCardItem & { isTemplateBlock?: boolean };
    date: string;
    overrideText?: string;
    overrideStart?: string;
    overrideDurationMins?: number;
    overrideStatus?: ItemStatus;
    overrideExtra?: Record<string, unknown>;
    silentUndo?: boolean;
  }): DailyCardItem => {
    const { templateItem, date } = params;
    const origBlock = blocks.find(b => b.id === templateItem.id);
    const res = materializeTemplateAsDailyCard({
      templateId: templateItem.id,
      templateTitle: origBlock?.title || templateItem.text,
      templateStart: origBlock?.startTime || templateItem.start,
      templateEnd: origBlock?.endTime || templateItem.end,
      templateEstimatedMinutes: origBlock?.estimatedMinutes,
      templateType: origBlock?.type,
      goalId: templateItem.goalId ?? origBlock?.goalId,
      goalName: templateItem.goalName ?? origBlock?.goalName,
      milestoneId: templateItem.milestoneId ?? origBlock?.milestoneId,
      milestoneName: templateItem.milestoneName ?? origBlock?.milestoneName,
      date,
      overrideText: params.overrideText,
      overrideStart: params.overrideStart,
      overrideDurationMins: params.overrideDurationMins,
      overrideStatus: params.overrideStatus,
      overrideExtra: params.overrideExtra,
      defaultDurationMins: defaultTaskDurationMins,
    });

    const newItem = res.newItem;
    const nowTs = Date.now();
    setDailyCardItems(prev => {
      const next = [newItem, ...prev];
      saveDurableState('dailyCardItems', next, nowTs);
      return next;
    });
    setBlocks(prev => {
      const next = applyTemplateReplacementToBlocks(prev, templateItem.id, date, newItem.id);
      saveDurableState('blocks', next, nowTs);
      return next;
    });

    if (newItem.status === 'in_progress') {
      setFocusTaskId(newItem.id);
    }

    if (!params.silentUndo) {
      showToast(
        language === 'vi' ? 'Đã thêm vào việc hôm nay' : "Added to today's tasks",
        () => {
          const undoTs = Date.now();
          recordTombstone(newItem.id, undoTs);
          setDailyCardItems(prev => {
            const next = prev.filter(it => it.id !== newItem.id);
            saveDurableState('dailyCardItems', next, undoTs);
            return next;
          });
          setBlocks(prev => {
            const next = applyTemplateReplacementToBlocks(prev, templateItem.id, date, undefined);
            saveDurableState('blocks', next, undoTs);
            return next;
          });
        },
        'confirmation',
        language === 'vi' ? 'Hoàn tác' : 'Undo'
      );
    }
    return newItem;
  }, [blocks, defaultTaskDurationMins, language, setFocusTaskId]);

  const mergeDuplicateCards = useCallback((keepId: string, dropId: string) => {
    const keep = dailyCardItemsRef.current.find(i => i.id === keepId);
    const drop = dailyCardItemsRef.current.find(i => i.id === dropId);
    if (!keep || !drop) return;
    const patch = buildMergedDuplicatePatch(keep, drop);
    recordTombstone(dropId);
    const nowTs = Date.now();
    setDailyCardItems(prev => {
      const next = prev
        .filter(i => i.id !== dropId)
        .map(i => (i.id === keepId ? { ...i, ...patch, updatedAt: nowTs } : i));
      saveDurableState('dailyCardItems', next, nowTs);
      return next;
    });
    showToast(language === 'vi' ? 'Đã gộp 2 việc trùng thành 1.' : 'Merged duplicate tasks.');
  }, [language]);

  const purgeAllRemainingMockData = useCallback((): number => {
    const report = detectRemainingMockData({ dailyCardItems: dailyCardItemsRef.current, blocks, goals, inbox });
    const nowTs = Date.now();
    const cardIds = new Set(report.cards.map(c => c.id));
    const blockIds = new Set(report.blocks.map(b => b.id));
    const goalIds = new Set(report.goals.map(g => g.id));
    const inboxIds = new Set(report.inbox.map(i => i.id));

    [...cardIds, ...blockIds, ...goalIds, ...inboxIds, ...getAllMockSeedIds()].forEach(id => recordTombstone(id, nowTs));

    if (cardIds.size > 0) {
      setDailyCardItems(prev => {
        const next = prev.filter(c => !cardIds.has(c.id) && !isMockCard(c));
        saveDurableState('dailyCardItems', next, nowTs);
        return next;
      });
    }
    if (blockIds.size > 0) {
      setBlocks(prev => {
        const next = prev.filter(b => !blockIds.has(b.id) && !isMockBlock(b));
        saveDurableState('blocks', next, nowTs);
        return next;
      });
    }
    if (goalIds.size > 0) {
      setGoals(prev => {
        const next = prev.filter(g => !goalIds.has(g.id));
        saveDurableState('goals', next, nowTs);
        return next;
      });
    }
    if (inboxIds.size > 0) {
      setInbox(prev => {
        const next = prev.filter(i => !inboxIds.has(i.id));
        saveDurableState('inbox', next, nowTs);
        return next;
      });
    }
    showToast(
      language === 'vi'
        ? `Đã xoá ${report.totalCount} dữ liệu mẫu cũ và ghi bia mộ vĩnh viễn.`
        : `Purged ${report.totalCount} legacy mock items with permanent tombstones.`
    );
    return report.totalCount;
  }, [blocks, goals, inbox, language]);

  const toggleDailyCardItem = (id: string) => {
    setDailyCardItems(prev => {
      const next = prev.map(item => {
        if (item.id === id) {
          const nextStatus: ItemStatus = item.status === 'done' ? 'open' : 'done';
          const updated: DailyCardItem = { ...item, status: nextStatus, updatedAt: Date.now() };
          // PRD v0.3.36 Part A4 & v0.3.58 Part A3: Việc xong phải luôn có end; không dùng đồng hồ hôm nay cho việc ngày khác
          if (nextStatus === 'done' && updated.start && !updated.end) {
            const startM = timeToMinutes(updated.start);
            const estM = (typeof updated.extra?.estimateMins === 'number' ? updated.extra.estimateMins : 30);
            const frameEndM = startM + estM;
            const isItemToday = !updated.date || updated.date === getDeviceCalendarDate();
            const nowM = getDeviceTimeMinutes();
            const resolvedEndM = (isItemToday && nowM >= startM && nowM <= frameEndM) ? nowM : frameEndM;
            updated.end = minutesToTime(resolvedEndM % 1440);
          }
          return updated;
        }
        return item;
      });
      saveDurableState('dailyCardItems', next, Date.now());
      return next;
    });
  };

  const dailyCardItemsRef = useRef(dailyCardItems);
  dailyCardItemsRef.current = dailyCardItems;

  const formatShortDateLabel = (dateStr: string) => {
    const [, m, d] = dateStr.split('-');
    return `${d}/${m}`;
  };

  const moveDailyCardItemsToDate = useCallback((ids: string[], targetDate: string, options?: { silent?: boolean }) => {
    if (!ids.length || !targetDate) return;
    const idSet = new Set(ids);
    const currentItems = dailyCardItemsRef.current;
    const snapshots = currentItems
      .filter(it => idSet.has(it.id) && it.date !== targetDate)
      .map(it => ({
        id: it.id,
        date: it.date,
        status: it.status,
        carryCount: it.carryCount,
        carriedFromId: it.carriedFromId,
        originalDate: it.originalDate,
        carryHistory: it.carryHistory,
        updatedAt: it.updatedAt,
      }));
    if (snapshots.length === 0) return;

    const nowTs = Date.now();
    setDailyCardItems(prev => {
      const next = prev.map(item => {
        if (!idSet.has(item.id) || item.date === targetDate) return item;
        return {
          ...item,
          date: targetDate,
          // PRD v0.3.61 Part C3: Carrying an in_progress task resets status to open (preserve other statuses)
          ...(item.status === 'in_progress'
            ? { status: 'open' as const, extra: { ...(item.extra || {}), startedAt: undefined } }
            : {}),
          carryCount: (item.carryCount || 0) + 1,
          carriedFromId: item.carriedFromId || item.id,
          originalDate: item.originalDate || item.date,
          carryHistory: [...(item.carryHistory || []), { from: item.date, to: targetDate, at: nowTs }],
          updatedAt: nowTs,
        };
      });
      saveDurableState('dailyCardItems', next, nowTs);
      return next;
    });
    if (focusTaskId && idSet.has(focusTaskId)) {
      setFocusTaskId(null);
    }

    if (!options?.silent) {
      const snapMap = new Map(snapshots.map(s => [s.id, s]));
      const dateLabel = formatShortDateLabel(targetDate);
      const firstTitle = currentItems.find(i => i.id === snapshots[0].id)?.text || '';
      const msg = snapshots.length === 1
        ? i18n.t('journal:dateChange.movedOneToast', {
            title: firstTitle,
            date: dateLabel,
            defaultValue: `Đã chuyển "${firstTitle}" sang ${dateLabel}`,
          })
        : i18n.t('journal:dateChange.movedManyToast', {
            count: snapshots.length,
            date: dateLabel,
            defaultValue: `Đã chuyển ${snapshots.length} việc sang ${dateLabel}`,
          });

      showToast(
        msg,
        () => {
          const undoTs = Date.now();
          setDailyCardItems(prev => {
            const restored = prev.map(item => {
              const snap = snapMap.get(item.id);
              if (!snap) return item;
              return {
                ...item,
                date: snap.date,
                status: snap.status,
                carryCount: snap.carryCount,
                carriedFromId: snap.carriedFromId,
                originalDate: snap.originalDate,
                carryHistory: snap.carryHistory,
                updatedAt: undoTs,
              };
            });
            saveDurableState('dailyCardItems', restored, undoTs);
            return restored;
          });
        },
        'confirmation',
        i18n.t('journal:dateChange.undo', 'Hoàn tác')
      );
    }
  }, []);

  const carryOverItem = (id: string, action: 'tomorrow' | 'today' | 'leave' | 'drop', reason?: string) => {
    const nowTs = Date.now();
    const prevItem = dailyCardItemsRef.current.find(it => it.id === id);
    if (!prevItem) return;

    const prevSnap = {
      date: prevItem.date,
      status: prevItem.status,
      carryCount: prevItem.carryCount,
      carriedFromId: prevItem.carriedFromId,
      originalDate: prevItem.originalDate,
      carryHistory: prevItem.carryHistory,
      dropReason: prevItem.dropReason,
    };

    let targetDateForToast: string | null = null;
    if (action === 'today') {
      targetDateForToast = getDeviceCalendarDate();
    } else if (action === 'tomorrow') {
      const [y, m, d] = prevItem.date.split('-').map(Number);
      const nextD = new Date(y, (m || 1) - 1, (d || 1) + 1);
      targetDateForToast = getDeviceCalendarDate(nextD);
    }

    setDailyCardItems(prev => {
      const next = prev.map(item => {
        if (item.id === id) {
          if (action === 'today' || action === 'tomorrow') {
            const targetDate = targetDateForToast!;
            return {
              ...item,
              date: targetDate,
              // PRD v0.3.61 Part C3: Carrying an in_progress task resets status to open
              ...(item.status === 'in_progress'
                ? { status: 'open' as const, extra: { ...(item.extra || {}), startedAt: undefined } }
                : {}),
              carryCount: (item.carryCount || 0) + 1,
              carriedFromId: item.carriedFromId || item.id,
              originalDate: item.originalDate || item.date,
              carryHistory: [...(item.carryHistory || []), { from: item.date, to: targetDate, at: nowTs }],
              updatedAt: nowTs,
            };
          } else if (action === 'leave') {
            return { ...item, status: 'left' as const, updatedAt: nowTs };
          } else if (action === 'drop') {
            return { ...item, status: 'dropped' as const, dropReason: reason || 'Bỏ qua cuối ngày', updatedAt: nowTs };
          }
        }
        return item;
      });
      saveDurableState('dailyCardItems', next, nowTs);
      return next;
    });

    if (targetDateForToast) {
      const dateLabel = formatShortDateLabel(targetDateForToast);
      const msg = i18n.t('journal:dateChange.carriedOneToast', {
        title: prevItem.text,
        date: dateLabel,
        defaultValue: `Đã dời "${prevItem.text}" sang ${dateLabel}`,
      });
      showToast(
        msg,
        () => {
          const undoTs = Date.now();
          setDailyCardItems(prev => {
            const restored = prev.map(item => {
              if (item.id !== id) return item;
              return {
                ...item,
                date: prevSnap.date,
                status: prevSnap.status,
                carryCount: prevSnap.carryCount,
                carriedFromId: prevSnap.carriedFromId,
                originalDate: prevSnap.originalDate,
                carryHistory: prevSnap.carryHistory,
                dropReason: prevSnap.dropReason,
                updatedAt: undoTs,
              };
            });
            saveDurableState('dailyCardItems', restored, undoTs);
            return restored;
          });
        },
        'confirmation',
        i18n.t('journal:dateChange.undo', 'Hoàn tác')
      );
    }
  };

  const generateMarkdownSnapshot = (): string => {
    const today = getDeviceCalendarDate();
    const exportTime = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    
    // 1. Header
    let md = `# TAIO Time App · Daily log ${today}\n`;
    md += `- Người dùng: ${userProfileDetail.displayName} (${userProfileDetail.salutation})\n`;
    md += `- Xuất lúc: ${exportTime} (GMT+7)\n`;
    md += `- Phiên bản ứng dụng: TAIO Time App v0.3.9\n`;
    md += `- Hồ sơ người dùng: ${profile.title} (${profile.workStyle || 'mixed'})\n`;
    md += `- Mã xuất dữ liệu: exp_${Date.now()}\n\n`;

    // 2. Schedule and results
    md += `## 1. Lịch trình và kết quả thực hiện (Schedule and results)\n`;
    md += `| Khung giờ | Nhiệm vụ | Loại | Cách kết thúc | Mục tiêu | Kết quả |\n`;
    md += `| --- | --- | --- | --- | --- | --- |\n`;
    blocks.forEach(b => {
      const outcome = b.status === 'done' ? 'Đã xong đúng hẹn' : b.status === 'in_progress' ? 'Đang thực hiện' : 'Chưa đến giờ';
      md += `| ${b.startTime} - ${b.endTime} | ${b.title} | ${b.type} | ${b.taskEndType || 'timebox'} | ${b.goalName || 'Ngoài mục tiêu'} | ${outcome} |\n`;
    });
    md += `\n`;

    // 3. Time ledger (24h continuous)
    md += `## 2. Sổ cái thời gian 24 giờ (Time ledger)\n`;
    timeLedger.forEach(s => {
      md += `- ${s.start} - ${s.end} (${s.durationMins}p): **${s.label}** [${s.category}]\n`;
    });
    md += `\n`;

    // 4. Interruptions
    md += `## 3. Việc phát sinh & Quỹ gián đoạn (Interruptions)\n`;
    md += `- Quỹ dự phòng: ${profile.interruptionReserveMins} phút\n`;
    if (interruptions.length === 0) {
      md += `- Chưa ghi nhận việc gián đoạn nào.\n`;
    } else {
      md += `| Thời điểm | Danh mục | Nội dung | Số phút | Quyết định |\n`;
      md += `| --- | --- | --- | --- | --- |\n`;
      interruptions.forEach(i => {
        md += `| ${i.timestamp} | ${i.category || 'Khác'} | ${i.title} | ${i.minutes}p | ${i.decision} |\n`;
      });
    }
    md += `\n`;

    // 5. Undeclared time & distraction
    md += `## 4. Khoảng thời gian chưa khai báo & Xao nhãng\n`;
    md += `- Khoảng trống: ${gaps.length} khoảng trống\n`;
    gaps.forEach(g => {
      md += `  + ${g.start} - ${g.end} (${g.durationMins}p): Nhãn "${g.label || 'Chưa gắn'}"\n`;
    });
    md += `\n`;

    // 6. Goals and projects
    md += `## 5. Mục tiêu lớn & Lộ trình (Goals and projects)\n`;
    goals.forEach(g => {
      md += `- **${g.name}** (${g.workArea}): Tiến độ ${g.progressPercent}%, Hạn chót ${g.deadline}, Ngân sách ${g.dailyBudgetMins}p/ngày\n`;
    });
    md += `\n`;

    // 7. Priority matrix
    md += `## 6. Ma trận ưu tiên Eisenhower\n`;
    md += `- Ô 1 (Làm ngay): ${blocks.filter(b => b.quadrant === 1).length} việc\n`;
    md += `- Ô 2 (Lên lịch - Trọng tâm): ${blocks.filter(b => b.quadrant === 2).length} việc\n`;
    md += `- Ô 3 (Ủy quyền): ${blocks.filter(b => b.quadrant === 3).length} việc\n`;
    md += `- Ô 4 (Bỏ qua): ${blocks.filter(b => b.quadrant === 4).length} việc\n\n`;

    // 8. Inbox (GTD)
    md += `## 7. Rổ công việc Inbox (GTD)\n`;
    md += `- Việc đang chờ xử lý: ${inbox.filter(i => i.status === 'inbox').length} việc\n`;
    md += `- Việc đã xử lý hôm nay: ${inbox.filter(i => i.status !== 'inbox').length} việc\n\n`;

    // 9. Daily card & carry-over (B25)
    md += `## 8. Thẻ ngày & Dời việc (Daily card & carry-over)\n`;
    dailyCardItems.forEach(dc => {
      const strike = dc.status === 'done' ? '✓ [Đã xong]' : dc.status === 'dropped' ? '✗ [Đã bỏ]' : '[ ]';
      const carry = dc.carryCount > 0 ? ` (Dời ↻${dc.carryCount})` : '';
      const orig = dc.origin === 'unplanned_goal' ? ' [Ngoài KH có MT]' : '';
      md += `- ${strike} ${dc.text}${carry}${orig}\n`;
    });
    md += `\n`;

    // 10. Day close
    md += `## 9. Đóng ngày (Day close)\n`;
    md += `- Trạng thái: ${dayClosed ? 'Đã đóng ngày an toàn' : 'Chưa đóng ngày'}\n`;
    md += `- Nhiệm vụ số 1 ngày mai: Sẵn sàng thực thi\n\n`;

    // 11. Lists & Projects (B26)
    md += `## 10. Danh sách & Dự án (Lists & Projects)\n`;
    lists.filter(l => !l.archived).forEach(l => {
      const items = listItems.filter(i => i.listId === l.id && !i.archived);
      md += `### ${l.name} [${l.type.toUpperCase()}]\n`;
      items.forEach(it => {
        if (l.type === 'checklist') {
          md += `- [${it.checked ? 'X' : ' '}] ${it.text}\n`;
        } else if (l.type === 'idea') {
          md += `- [${it.ideaState || 'new'}] ${it.text}${it.usedIn ? ` (Đã dùng: ${it.usedIn})` : ''}\n`;
        } else {
          md += `- **${it.text}** (${it.projectStatus || 'active'} - Tiến độ ${it.progress || 0}%) | Kế tiếp: ${it.nextAction || 'Chưa định'}\n`;
        }
      });
      md += `\n`;
    });

    // 12. Active Capture & Địa điểm (B30)
    md += `## 11. Thu thập chủ động & Địa điểm (Active Capture & Geofence)\n`;
    savedPlaces.forEach(p => {
      md += `- **${p.name}** (Bán kính ${p.radiusMeters}m${p.isCurrentLocation ? ' - Đang ở đây' : ''})\n`;
    });

    return md;
  };

  // Drilldown state (WYSIWYG)
  const [drilldown, setDrilldown] = useState<{
    isOpen: boolean;
    type: 'tasks' | 'deep_work' | 'interruptions' | 'goal_tasks' | 'protected_focus' | 'admin_stat';
    title: string;
    subtitle?: string;
    goalId?: string;
    adminData?: {
      statKey: string;
      title: string;
      total: string;
      items: { label: string; detail: string; status?: string; badge?: string }[];
    };
  }>({
    isOpen: false,
    type: 'tasks',
    title: '',
  });

  const openDrilldown = (config: {
    type: 'tasks' | 'deep_work' | 'interruptions' | 'goal_tasks' | 'protected_focus' | 'admin_stat';
    title: string;
    subtitle?: string;
    goalId?: string;
    adminData?: {
      statKey: string;
      title: string;
      total: string;
      items: { label: string; detail: string; status?: string; badge?: string }[];
    };
  }) => {
    setDrilldown({ ...config, isOpen: true });
  };

  const closeDrilldown = () => {
    setDrilldown(prev => ({ ...prev, isOpen: false }));
  };

  // 1-tap actions on blocks: Xong, Dời, Bỏ (FIX v0.3.28 A2: routed via updateScheduleEntry)
  const markTaskDone = (taskId: string) => {
    updateScheduleEntry(taskId, { status: 'done' }, { updateDailyCardItem, setBlocks, dailyCardItems });
    setCelebrationMsg(language === 'vi' ? '🎉 Đã đánh dấu xong! Số lượng hoàn thành cập nhật ngay.' : '🎉 Task marked done!');
  };

  const shiftTaskTime = (taskId: string, extraMins = 30) => {
    const res = extendTask(taskId, extraMins, {
      updateDailyCardItem,
      setBlocks,
      dailyCardItems,
      goals,
      setGoals,
    });
    setCelebrationMsg(
      language === 'vi'
        ? `Đã dời nhiệm vụ thêm ${extraMins} phút (kết thúc lúc ${res?.newEndTime || 'mới'}).`
        : `Task shifted by ${extraMins} mins.`
    );
  };

  const dropTask = (taskId: string) => {
    updateScheduleEntry(taskId, { status: 'dropped' }, { updateDailyCardItem, setBlocks, dailyCardItems });
    setCelebrationMsg(language === 'vi' ? 'Đã bỏ nhiệm vụ này khỏi trọng tâm hôm nay.' : 'Task dropped cleanly.');
  };

  // v0.8: Off-plan actions
  const toggleOffPlan = () => {
    setIsOffPlan(!isOffPlan);
  };

  const backToPlan = () => {
    setIsOffPlan(false);
    setCelebrationMsg(language === 'vi' ? 'Đã quay lại nhịp kế hoạch ban đầu!' : 'Back to original plan!');
  };

  // v0.9, v0.3.10 & v0.3.11: Action Nudge & Bell Notification actions (B14)
  const acceptActionNudge = () => {
    if (!actionNudge) return;
    const currentType = actionNudge.type;
    setActionNudge(null);
    if (currentType === 'sleep_next_day') {
      // B14 v0.3.10 -> opens bedtime check-in popover (PRD B12 next-day cost question)
      setBedtimePopoverOpen(true);
    } else if (currentType === 'close_day') {
      setCloseDayModalOpen(true);
    } else {
      setCelebrationMsg(language === 'vi' ? '✓ Đã hoàn tất hành động nhắc nhở!' : 'Action completed!');
    }
  };

  const dismissActionNudge = () => {
    if (!actionNudge) return;
    // Dismiss temporarily, returns after pause (15 min in production; 60s demo)
    setActionNudge(prev => prev ? { ...prev, isDismissed: true, repeatCount: prev.repeatCount + 1, status: 'ignored' } : null);
  };

  const markAllNotificationsRead = () => {
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  };

  const triggerNotificationAction = (notif: AppNotificationItem) => {
    setNotifications(prev => prev.map(n => n.id === notif.id ? { ...n, read: true } : n));
    if (notif.targetAction === 'sleep') {
      setBedtimePopoverOpen(true);
    } else if (notif.targetAction === 'start_deep') {
      setCurrentTab('now');
      setIsTimerRunning(true);
    } else if (notif.targetAction === 'open_questions') {
      setIsQuestionsModalOpen(true);
    } else if (notif.targetAction === 'open_checkin') {
      const target = (notif.targetBlockId && scheduleBlocks.find(b => b.id === notif.targetBlockId)) || currentBlock || null;
      if (target) {
        openFullCheckInForBlock(target, 'notification');
      }
    } else if (notif.targetAction === 'open_swipe') {
      setIsSwipeModalOpen(true);
    } else if (notif.targetAction === 'open_dayclose') {
      const nowMins = getDeviceTimeMinutes();
      const closeTargetMins = dayCloseConfig.enabled ? timeToMinutes(dayCloseConfig.time || '22:30') : 22 * 60 + 30;
      const dayToClose = findDayToClose(dailyCardItems, closedDays, undefined, { nowMins, closeTargetMins });
      if (dayToClose) {
        openCloseDayModalForDate(dayToClose.targetDate);
      } else {
        setCelebrationMsg(language === 'vi' ? 'Hôm nay và các ngày trước đã khép xong!' : 'All days wrapped up!');
      }
    }
  };

  // B27 v0.3.12: Wipe all personal data and return to onboarding
  const resetAllUserData = (deleteServerCopy: boolean) => {
    clearAllDurableState().catch(() => {});
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.clear();
      }
    } catch {}
    setBlocks([]);
    setInbox([]);
    setDailyCardItems([]);
    setLists([]);
    setListItems([]);
    setInterruptions([]);
    setGaps([]);
    setFocusTaskId(null);
    setPendingDayCloseReminders({});
    setOvertimeBannerBlock(null);
    setCloseDayTargetDate(null);
    setIsProfileModalOpen(false);
    setHasServerBackupToRestore(!deleteServerCopy);
    setIsOnboarded(false);
    showToast(
      deleteServerCopy
        ? 'Đã xóa toàn bộ dữ liệu trên thiết bị và yêu cầu xóa bản sao máy chủ.'
        : 'Đã xóa dữ liệu trên thiết bị và đăng xuất về màn hình thiết lập ban đầu.'
    );
  };

  const resolveServerBackupChoice = (choice: 'restore' | 'fresh') => {
    // PRD v0.3.61 Part F1: Never populate legacy mock tables on restore/fresh start unless user picks seed
    setBlocks([]);
    setInbox([]);
    setDailyCardItems([]);
    setLists([]);
    setListItems([]);
    setInterruptions([]);
    setGaps([]);
    showToast(choice === 'restore'
      ? 'Đã khôi phục dữ liệu từ máy chủ.'
      : 'Đã bắt đầu mới. Bản sao cũ được lưu trữ 30 ngày trước khi xóa hẳn.');
    setHasServerBackupToRestore(false);
  };

  // v0.10: Habit Insights actions (B15)
  const handleHabitAction = (id: string, action: 'try' | 'dismiss' | 'inaccurate') => {
    if (action === 'try') {
      const card = habitCards.find(c => c.id === id);
      setHabitCards(prev => prev.map(c => c.id === id ? { ...c, status: 'trying' } : c));
      if (card) {
        setExperiments(prev => [
          {
            id: `exp-${Date.now()}`,
            habit: card.example,
            startDate: new Date().toLocaleDateString('vi-VN'),
            baseline: card.evidence,
            result: 'Đang theo dõi trong 7 ngày tới...',
            status: 'running',
          },
          ...prev
        ]);
        setCelebrationMsg(language === 'vi' ? '🌟 Đã thêm thử nghiệm vào kế hoạch tuần này!' : 'Added weekly experiment!');
      }
    } else if (action === 'dismiss') {
      setHabitCards(prev => prev.map(c => c.id === id ? { ...c, status: 'dismissed' } : c));
    } else if (action === 'inaccurate') {
      setHabitCards(prev => prev.map(c => c.id === id ? { ...c, status: 'rejected' } : c));
      setCelebrationMsg(language === 'vi' ? 'Đã ghi nhận phản hồi để AI học chuẩn xác hơn.' : 'Feedback recorded.');
    }
  };

  const keepExperiment = (id: string) => {
    setExperiments(prev => prev.map(e => e.id === id ? { ...e, status: 'kept' } : e));
    setCelebrationMsg(language === 'vi' ? '🎉 Đã biến thói quen thử nghiệm thành thói quen cố định!' : 'Kept as permanent habit!');
  };

  // v0.11 & v0.3.18/v0.3.19: Priority Matrix Move (B16) — no Q1-Q4 codes on screen
  const moveTaskQuadrant = (taskId: string, targetQuadrant: 1 | 2 | 3 | 4) => {
    const isImportant = targetQuadrant === 1 || targetQuadrant === 2;
    const isUrgent = targetQuadrant === 1 || targetQuadrant === 3;
    updateScheduleEntry(
      taskId,
      {
        quadrant: targetQuadrant,
        isImportant,
        isUrgent,
        updatedAt: Date.now(),
      },
      { updateDailyCardItem, setBlocks, dailyCardItems }
    );
    const groupNameVi: Record<1 | 2 | 3 | 4, string> = {
      1: 'Khẩn cấp & Quan trọng',
      2: 'Quan trọng, chưa khẩn',
      3: 'Khẩn cấp, không quan trọng',
      4: 'Không khẩn, không quan trọng',
    };
    const groupNameEn: Record<1 | 2 | 3 | 4, string> = {
      1: 'Urgent & Important',
      2: 'Important, Not Urgent',
      3: 'Urgent, Not Important',
      4: 'Neither Urgent nor Important',
    };
    setCelebrationMsg(
      language === 'vi' 
        ? `Đã chuyển công việc sang nhóm "${groupNameVi[targetQuadrant]}"!` 
        : `Moved task to "${groupNameEn[targetQuadrant]}"!`
    );
  };

  // v0.9 & v0.11: Super Admin AI Suggestion Action (C6)
  const handleSuggestionAction = (id: string, action: 'accept' | 'reject' | 'test') => {
    setAiSuggestions(prev => prev.map(s => {
      if (s.id !== id) return s;
      return {
        ...s,
        status: action === 'accept' ? 'accepted' : action === 'reject' ? 'rejected' : 'testing',
      };
    }));
    setCelebrationMsg(
      language === 'vi' 
        ? `Đã cập nhật trạng thái đề xuất AI: ${action === 'accept' ? 'Chấp thuận' : action === 'reject' ? 'Từ chối' : 'A/B Test'}` 
        : `AI Suggestion updated!`
    );
  };

  // PRD FIX v0.3.28 A1 & v0.3.34 A2.3 & v0.3.36 Part E & v0.3.61 Part J: Unified schedule blocks
  const scheduleBlocks: TimeBlock[] = useMemo(() => {
    return buildTodaySchedule(
      blocks,
      dailyCardItems,
      getDeviceCalendarDate(),
      dayCloseConfig,
      dayCloseOverrides,
      defaultTaskDurationMins
    );
  }, [blocks, dailyCardItems, dayCloseConfig, dayCloseOverrides, defaultTaskDurationMins]);

  // PRD v0.3.61 Part I: Single source of truth for active task resolution
  const activeResolution = useMemo(() => {
    return resolveActiveTask(scheduleBlocks, focusTaskId, new Date(), dailyCardItems);
  }, [scheduleBlocks, focusTaskId, dailyCardItems]);

  const currentBlock: TimeBlock | undefined = useMemo(() => {
    if (activeResolution.activeTask && !activeResolution.isTemplateSuggestion) {
      return activeResolution.activeTask;
    }
    return undefined;
  }, [activeResolution]);

  // Sync remaining timer with in-progress block if running
  useEffect(() => {
    if (currentBlock && computeBlockStatus(currentBlock, getDeviceTimeMinutes()) === 'in_progress') {
      const remaining = Math.max(0, timeToMinutes(currentBlock.endTime) - getDeviceTimeMinutes());
      setTimerMinutesRemaining(remaining);
    }
  }, [currentBlock]);

  // PRD v0.3.22 B32: Alarm state & settings
  const [alarmSettings, setAlarmSettings] = useState<AlarmSettings>(() => loadAlarmSettings());
  const [activeAlarmState, setActiveAlarmState] = useState<ActiveAlarmState>({ isActive: false });
  const firedAlarmsRef = useRef<Set<string>>(new Set());
  // v0.3.24: which native path rings the phone ('alarmkit' rings even in the foreground, so the in-app ticker stays quiet)
  const nativeAlarmModeRef = useRef<NativeAlarmMode>('none');
  const soundMissingWarnedRef = useRef(false);

  // v0.3.24 B32 / v0.3.28 A2 / v0.3.62 A6: schedule native alarms for real tasks + evening Day Close reminder
  useEffect(() => {
    let cancelled = false;
    const sync = async () => {
      const todayDate = getDeviceCalendarDate();
      const blocksToSync = [...scheduleBlocks];
      if (dayCloseConfig.enabled && !checkIsDayClosed(closedDays, todayDate)) {
        const dayOfWeek = new Date().getDay();
        if ((dayCloseConfig.activeDays || []).includes(dayOfWeek)) {
          const ov = dayCloseOverrides?.[todayDate];
          const closeTime = ov?.time || dayCloseConfig.time || '21:30';
          const dur = ov?.durationMins || dayCloseConfig.durationMins || 30;
          blocksToSync.push({
            id: 'b-user-dayclose',
            title: language === 'vi' ? 'Khép lại hôm nay' : 'Wrap up today',
            date: todayDate,
            startTime: closeTime,
            endTime: ov?.endTime || minutesToTime((timeToMinutes(closeTime) + dur) % 1440),
            type: 'planning',
            status: 'planned',
            blockKind: 'ritual',
            isTemplateBlock: true,
            estimatedMinutes: dur,
          });
        }
      }
      const res = await syncNativeBlockAlarms(blocksToSync, alarmSettings);
      if (cancelled) return;
      nativeAlarmModeRef.current = res.mode;
      if (res.soundMissing && !soundMissingWarnedRef.current && alarmSettings.customSound) {
        soundMissingWarnedRef.current = true;
        showToast(`Không tìm thấy file âm thanh “${alarmSettings.customSound.name}” — đã dùng chuông mặc định. Chọn lại trong Cá nhân → Báo thức & âm thanh.`);
      }
    };
    sync();
    const onVisible = () => { if (document.visibilityState === 'visible') sync(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarmSettings, scheduleBlocks]);

  // Alarm ticker: checks every 15s if device clock matches block start time
  // PRD FIX v0.3.30 Part E2.5: Free timer completion check
  useEffect(() => {
    const checkFreeTimers = async () => {
      const now = Date.now();
      for (const t of freeTimers) {
        if (t.status === 'running' && t.endsAt && now >= t.endsAt) {
          const soundRes = await triggerAlarmSound(alarmSettings);
          setActiveAlarmState({
            isActive: true,
            blockTitle: `Hết giờ: ${t.title}`,
            startTime: getDeviceTimeString(),
            soundName: alarmSettings.customSound?.name,
            isFallbackDefault: soundRes.isFallbackDefault,
            fallbackReason: soundRes.fallbackReason,
            ringStartedAt: now,
          });
          setFreeTimers(prev => prev.map(item => item.id === t.id ? { ...item, status: 'done' } : item));
          break;
        }
      }
    };

    const interval = setInterval(checkFreeTimers, 2000);
    return () => clearInterval(interval);
  }, [freeTimers, alarmSettings]);

  useEffect(() => {
    if (!alarmSettings.enabled) return;

    const checkAlarmTrigger = async () => {
      const now = Date.now();
      const currentMinutes = getDeviceTimeMinutes();
      const todayDate = getDeviceCalendarDate();

      // Check scheduled snooze timestamp (spec F2.1.4)
      let snoozeTargetMs: number | null = null;
      try {
        const raw = window.localStorage.getItem('taio_snooze_target_ms');
        if (raw) snoozeTargetMs = Number(raw);
      } catch {}

      if (snoozeTargetMs && now >= snoozeTargetMs) {
        try { window.localStorage.removeItem('taio_snooze_target_ms'); } catch {}
        let storedTitle = 'Đến giờ bắt đầu khối';
        let prevCount = 0;
        try {
          storedTitle = window.localStorage.getItem('taio_snooze_title') || storedTitle;
          prevCount = Number(window.localStorage.getItem('taio_snooze_count') || '0');
        } catch {}

        const soundRes = await triggerAlarmSound(alarmSettings);
        setActiveAlarmState({
          isActive: true,
          blockTitle: storedTitle,
          startTime: getDeviceTimeString(),
          soundName: alarmSettings.customSound?.name,
          isFallbackDefault: soundRes.isFallbackDefault,
          fallbackReason: soundRes.fallbackReason,
          snoozeCount: prevCount,
          ringStartedAt: now,
          isAutoStopped: false,
        });

        // System notification on macOS (spec F2.4.1)
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification('TAIO Time Báo thức', {
              body: `Báo lại: ${storedTitle}`,
              icon: '/favicon.ico',
            });
          } catch {}
        }
        return;
      }

      for (const b of scheduleBlocks) {
        if (!b.startTime) continue;
        const startMins = timeToMinutes(b.startTime);
        const alarmKey = `${todayDate}_${b.id}_${b.startTime}`;

        if (startMins === currentMinutes && !firedAlarmsRef.current.has(alarmKey)) {
          firedAlarmsRef.current.add(alarmKey);

          // PRD v0.3.37 Part A1: An item started by pressing Play (has startedAt, or status is in_progress) NEVER triggers alarm
          const isUserStarted = !!((b.extra as Record<string, unknown> | undefined)?.startedAt) || b.status === 'in_progress';
          if (isUserStarted) {
            continue;
          }

          // v0.3.40 Part C3.2 & v0.3.61 Part I: Use unified runningTasks check
          const anyTaskRunning = activeResolution.runningTasks.some(other => other.id !== b.id);
          if (anyTaskRunning) {
            continue;
          }

          // v0.3.40 Part C3.1: Fullscreen loud sound alarm ONLY for:
          // 1. Core rituals explicitly configured: Day close (b-user-dayclose), Sleep ritual (b-10, b-ritual-close)
          // 2. Tasks with "Nhắc to" (loudAlarm: true) explicitly toggled by user
          // Routine template blocks (meals, personal time, founder sample blocks) NEVER trigger fullscreen loud alarms!
          const isCoreRitual = b.id === 'b-user-dayclose' || b.id === 'b-ritual-close' || b.id === 'b-10';
          const isLoudAlarm = b.loudAlarm === true || ((b.extra as Record<string, unknown> | undefined)?.loudAlarm === true);
          const isPrioritized = isCoreRitual || isLoudAlarm;

          if (isPrioritized) {
            if (nativeAlarmModeRef.current !== 'alarmkit') {
              const soundRes = await triggerAlarmSound(alarmSettings);
              setActiveAlarmState({
                isActive: true,
                blockId: b.id,
                blockTitle: b.title,
                startTime: b.startTime,
                soundName: alarmSettings.customSound?.name,
                isFallbackDefault: soundRes.isFallbackDefault,
                fallbackReason: soundRes.fallbackReason,
                snoozeCount: 0,
                ringStartedAt: now,
                isAutoStopped: false,
              });
            }

            // Part A3: Bring Mac app window to front when alarm triggers
            if (typeof window !== 'undefined') {
              const bridge = (window as unknown as { taioAPI?: { bringToFront?: () => void } }).taioAPI;
              if (bridge?.bringToFront) {
                bridge.bringToFront();
              }
            }
          } else {
            // Flexible/regular tasks get a lightweight gentle chime + system notification, not fullscreen takeover
            playGentleChime(alarmSettings.volume * 0.5);
            setTimeout(() => stopRingSessionAudio(), 2500);
          }

          // System notification on macOS (spec F2.4.1)
          if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            try {
              new Notification(isPrioritized ? 'TAIO Time Báo thức' : 'TAIO Time Nhắc nhở', {
                body: `${b.startTime}: ${b.title}`,
                icon: '/favicon.ico',
              });
            } catch {}
          }
          break;
        }
      }

      // PRD v0.3.62 Part A7: Template frame reminder ONLY chimes/toasts if that time slot is actually free (>= 15m)
      if (activeResolution.runningTasks.length === 0 && (blocks || []).length > 0) {
        const todayCards = (dailyCardItems || []).filter(i => i.date === todayDate);
        const tplSuggestions = computeTemplateSuggestionsForDate({
          date: todayDate,
          realItems: todayCards,
          templateBlocks: blocks || [],
          dayCloseConfig: undefined,
          defaultDurationMins: defaultTaskDurationMins,
        });
        for (const sug of tplSuggestions) {
          if (sug.kind !== 'template' || !sug.templateBlock) continue;
          const sugStartMins = timeToMinutes(sug.freeStart);
          const tplKey = `tpl_sug_${todayDate}_${sug.id}_${sug.freeStart}`;
          if (sugStartMins === currentMinutes && !firedAlarmsRef.current.has(tplKey)) {
            firedAlarmsRef.current.add(tplKey);
            playGentleChime(alarmSettings.volume * 0.45);
            setTimeout(() => stopRingSessionAudio(), 2000);
            const sugBlock = sug.templateBlock;
            showToast(
              i18n.t('journal:template.suggestionNowToast', {
                title: sug.title,
                defaultValue: `Gợi ý lúc này: ${sug.title}`,
              }),
              () => {
                materializeTemplateBlock({
                  templateItem: {
                    id: sugBlock.id,
                    text: sugBlock.title,
                    date: todayDate,
                    start: sug.freeStart,
                    end: minutesToTime((timeToMinutes(sug.freeStart) + sug.suggestedDurationMins) % 1440),
                    status: 'open',
                    carryCount: 0,
                    origin: 'planned',
                    isTemplateBlock: true,
                    goalId: sugBlock.goalId,
                    goalName: sugBlock.goalName,
                    milestoneId: sugBlock.milestoneId,
                    milestoneName: sugBlock.milestoneName,
                  },
                  date: todayDate,
                  overrideStart: sug.freeStart,
                  overrideDurationMins: sug.suggestedDurationMins,
                  overrideStatus: 'open',
                  silentUndo: false,
                });
              },
              'confirmation',
              i18n.t('journal:template.addSuggestionBtn', 'Thêm')
            );
            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              try {
                new Notification('TAIO Time', {
                  body: `${sug.freeStart}: ${sug.title}`,
                  icon: '/favicon.ico',
                });
              } catch {}
            }
            break;
          }
        }
      }

      // PRD v0.3.45 Part B3: Check ScheduledEvent reminders
      for (const ev of (scheduledEvents || [])) {
        if (!ev.reminders?.length || ev.deletedAt) continue;
        for (const rem of ev.reminders) {
          const remTime = rem.time || '08:00';
          const remMinutes = timeToMinutes(remTime);
          if (remMinutes !== currentMinutes) continue;

          let shouldTrigger = false;
          if (rem.trigger === 'day_of' && ev.startDate === todayDate) {
            shouldTrigger = true;
          } else if (rem.trigger === 'days_before') {
            const daysOffset = rem.amount || 1;
            const targetDate = new Date();
            targetDate.setDate(targetDate.getDate() + daysOffset);
            const targetDateStr = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;
            if (ev.startDate === targetDateStr) {
              shouldTrigger = true;
            }
          }

          const remKey = `ev_rem_${todayDate}_${ev.id}_${remTime}`;
          if (shouldTrigger && !firedAlarmsRef.current.has(remKey)) {
            firedAlarmsRef.current.add(remKey);

            if (rem.level === 'loud') {
              const soundRes = await triggerAlarmSound(alarmSettings);
              setActiveAlarmState({
                isActive: true,
                blockTitle: `Sự kiện: ${ev.title}`,
                startTime: remTime,
                soundName: alarmSettings.customSound?.name,
                isFallbackDefault: soundRes.isFallbackDefault,
                fallbackReason: soundRes.fallbackReason,
                ringStartedAt: Date.now(),
              });
            } else {
              playGentleChime(alarmSettings.volume * 0.5);
              setTimeout(() => stopRingSessionAudio(), 2500);
            }

            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
              try {
                new Notification('TAIO Time Nhắc sự kiện', {
                  body: `${remTime}: ${ev.title}`,
                  icon: '/favicon.ico',
                });
              } catch {}
            }
            break;
          }
        }
      }
    };

    checkAlarmTrigger();
    const interval = setInterval(checkAlarmTrigger, 10000);
    return () => clearInterval(interval);
  }, [alarmSettings, scheduleBlocks, scheduledEvents, blocks, dailyCardItems, activeResolution.runningTasks.length, defaultTaskDurationMins, materializeTemplateBlock]);

  const dismissAlarm = () => {
    stopAllAlarmSounds();
    stopRingSessionAudio();
    try {
      window.localStorage.removeItem('taio_snooze_target_ms');
      window.localStorage.removeItem('taio_snooze_title');
      window.localStorage.removeItem('taio_snooze_count');
    } catch {}
    const dismissedBlockId = activeAlarmState.blockId;
    setActiveAlarmState({ isActive: false });

    // Part A5: When user dismisses prioritized alarm, switch mini clock to this block (Main window pushes full clockState)
    if (dismissedBlockId && typeof window !== 'undefined') {
      const targetBlock = scheduleBlocks.find(b => b.id === dismissedBlockId);
      if (targetBlock) {
        if (!targetBlock.isTemplateBlock && targetBlock.blockKind !== 'ritual') {
          setFocusTaskId(targetBlock.id);
        }
        openClockWindowWithSync();
      } else {
        openClockWindowWithSync();
      }
    }
  };

  const snoozeBlock = (blockId: string, option: SnoozeOption, forDate?: string) => {
    return snoozeScheduleEntry(blockId, option, {
      updateDailyCardItem,
      setBlocks,
      dailyCardItems,
      scheduleBlocks,
      activeRunningTask: currentBlock,
      dayCloseConfig,
      dayCloseOverrides,
      setDayCloseOverrides,
      setPendingDayCloseReminders,
      onSkipPastDayClose: (date) => skipDayClose(date),
      forDate,
      scheduleNativeNotification,
      showToast,
      language,
    });
  };

  const snoozeAlarm = (mins: number = 5) => {
    stopAllAlarmSounds();
    stopRingSessionAudio();
    if (activeAlarmState.blockId) {
      snoozeBlock(activeAlarmState.blockId, { type: 'minutes', minutes: mins });
    } else {
      const targetMs = Date.now() + mins * 60 * 1000;
      const nextCount = (activeAlarmState.snoozeCount || 0) + 1;
      const title = activeAlarmState.blockTitle || 'Đến giờ bắt đầu khối';

      try {
        window.localStorage.setItem('taio_snooze_target_ms', String(targetMs));
        window.localStorage.setItem('taio_snooze_title', title);
        window.localStorage.setItem('taio_snooze_count', String(nextCount));
      } catch {}

      if (isNativePlatform) {
        scheduleNativeNotification({
          id: `snooze-${Date.now()}`,
          title: 'Báo thức (Báo lại)',
          body: title,
          delaySeconds: mins * 60,
        });
      }
      showToast(`Đã hoãn báo thức ${mins} phút`);
    }

    setActiveAlarmState({ isActive: false });
  };

  // Helper to open full check-in modal with trigger logging (PRD v0.3.61 Part E9)
  const openFullCheckInForBlock = useCallback((
    b: TimeBlock,
    trigger: 'schedule' | 'timer_end' | 'notification' | 'startup' | 'manual' = 'manual'
  ) => {
    const todayStr = getDeviceCalendarDate();
    const withDate: TimeBlock = {
      ...b,
      date: b.date || todayStr,
    };
    setCheckInTriggerSource(trigger);
    logDiagnosticEvent('check_in_open', `id=${b.id} trigger=${trigger} forDate=${withDate.date}`);
    setCheckInBlock(withDate);
    setCheckInModalOpen(true);
    setOvertimeBannerBlock(prev => (prev?.id === b.id ? null : prev));
  }, []);

  const dismissOvertimeBanner = useCallback((blockId: string) => {
    setOvertimeBannerBlock(prev => (prev?.id === blockId ? null : prev));
  }, []);

  // PRD v0.3.61 Part H1 & H7 & H9: Auto-elapsed recording + Non-blocking overtime banner
  useEffect(() => {
    if (!isHydrated) return;
    const runElapsedAndOvertimeCheck = () => {
      const nowMs = Date.now();
      const todayStr = getDeviceCalendarDate();
      const res = evaluateElapsedTasks(
        dailyCardItemsRef.current,
        nowMs,
        todayStr,
        defaultTaskDurationMins,
        undefined,
        focusTaskId
      );
      if (res.updates.length > 0) {
        const updateMap = new Map(res.updates.map(u => [u.id, u.patch]));
        setDailyCardItems(prev => {
          const next = prev.map(it => {
            const p = updateMap.get(it.id);
            return p ? { ...it, ...p } : it;
          });
          saveDurableState('dailyCardItems', next, nowMs);
          return next;
        });
        res.updates.forEach(u => {
          setOvertimeBannerBlock(prev => (prev?.id === u.id ? null : prev));
        });
      }
      if (res.clearedFocusId) {
        setFocusTaskId(null);
      }
    };

    runElapsedAndOvertimeCheck();
    const timer = setInterval(runElapsedAndOvertimeCheck, 15000);
    const onFocusOrVis = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        runElapsedAndOvertimeCheck();
      }
    };
    window.addEventListener('focus', onFocusOrVis);
    document.addEventListener('visibilitychange', onFocusOrVis);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVis);
      document.removeEventListener('visibilitychange', onFocusOrVis);
    };
  }, [defaultTaskDurationMins, focusTaskId, setFocusTaskId, isHydrated]);

  // Timer countdown ticker (PRD v0.3.61 Part H7 & H9 & E3: non-blocking compact banner, max 2 prompts, no fake day-close on other rituals)
  useEffect(() => {
    let interval: any = null;
    if (isTimerRunning && timerMinutesRemaining > 0) {
      interval = setInterval(() => {
        setTimerMinutesRemaining(prev => {
          if (prev <= 1) {
            if (currentBlock && !currentBlock.isTemplateBlock && currentBlock.blockKind !== 'ritual') {
              const count = overtimePromptCountRef.current[currentBlock.id] || 0;
              if (count < 2) {
                overtimePromptCountRef.current[currentBlock.id] = count + 1;
                const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
                const isTyping = activeEl && (
                  activeEl.tagName === 'INPUT' ||
                  activeEl.tagName === 'TEXTAREA' ||
                  (activeEl as HTMLElement).isContentEditable
                );
                const isAppHidden = typeof document !== 'undefined' && document.hidden;

                if (isAppHidden && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
                  try {
                    new Notification('TAIO Time · Hết giờ', {
                      body: `"${currentBlock.title}" đã hết khung giờ — Xong chưa?`,
                    });
                  } catch {}
                }

                // Only set non-blocking compact overtime banner (never full-screen overlay when typing or focused elsewhere!)
                if (!isTyping && (!focusTaskId || focusTaskId === currentBlock.id)) {
                  logDiagnosticEvent('overtime_banner', `id=${currentBlock.id} trigger=timer_end count=${count + 1}`);
                  setOvertimeBannerBlock({ ...currentBlock, date: currentBlock.date || getDeviceCalendarDate() });
                }
              }
            }
            return 0;
          }
          return prev - 1;
        });
      }, 60000);
    }
    return () => clearInterval(interval);
  }, [isTimerRunning, timerMinutesRemaining, currentBlock, focusTaskId]);

  // PRD v0.3.61 Part E1-E4 & G: Day Close reminder window [closeTargetMins, bedtimeMins], auto-close overnight/post-bedtime/wake
  const lastDayCloseAlertRef = useRef<string>(
    typeof window !== 'undefined' ? getStorageItemSync<string>('taio_last_day_close_alert_key', '') : ''
  );
  useEffect(() => {
    const bedtimeStr = profile.personalAnchors?.windDownTime || '23:00';
    const [bh, bm] = bedtimeStr.split(':').map(Number);
    const bedtimeMins = (bh || 23) * 60 + (bm || 0);

    const checkDayCloseState = () => {
      const nowM = getDeviceTimeMinutes();
      const todayDateStr = getDeviceCalendarDate();

      // E1: If day-close modal is currently open, auto-close if its forDate !== today OR past bedtime
      if (checkInModalOpen && checkInBlock?.id === 'b-user-dayclose') {
        const promptForDate = checkInBlock.date || todayDateStr;
        const pastBedtime = nowM >= bedtimeMins;
        if (promptForDate !== todayDateStr || pastBedtime) {
          logDiagnosticEvent('dayclose_autoclose', `forDate=${promptForDate} today=${todayDateStr} nowM=${nowM} bedtimeM=${bedtimeMins}`);
          setCheckInModalOpen(false);
          setCheckInBlock(null);
          return;
        }
      }

      if (!dayCloseConfig.enabled) return;
      if (checkIsDayHandled(closedDays, todayDateStr)) return;
      if (checkInModalOpen || closeDayModalOpen) return;

      const todayOverride = dayCloseOverrides?.[todayDateStr];
      if (todayOverride?.status === 'done' || todayOverride?.status === 'dropped') return;

      const effectiveTime = todayOverride?.time || dayCloseConfig.time || '21:30';
      const [ch, cm] = effectiveTime.split(':').map(Number);
      const closeTargetMins = (ch || 21) * 60 + (cm || 30);
      const dayOfWeek = new Date().getDay();
      if (!(dayCloseConfig.activeDays || []).includes(dayOfWeek)) return;

      // E4: Wider window from closeTargetMins up to bedtimeMins, fired ONCE per alertKey
      const alertKey = `${todayDateStr}_${effectiveTime}`;
      if (nowM >= closeTargetMins && nowM < bedtimeMins) {
        if (lastDayCloseAlertRef.current !== alertKey) {
          lastDayCloseAlertRef.current = alertKey;
          setStorageItemSync('taio_last_day_close_alert_key', alertKey);
          const dur = todayOverride?.durationMins || dayCloseConfig.durationMins || 15;
          const closeBlock: TimeBlock = scheduleBlocks.find(b => b.id === 'b-user-dayclose') || {
            id: 'b-user-dayclose',
            title: 'Khép lại hôm nay',
            date: todayDateStr,
            startTime: effectiveTime,
            endTime: todayOverride?.endTime || minutesToTime((closeTargetMins + dur) % 1440),
            type: 'planning' as const,
            status: 'planned' as const,
            blockKind: 'ritual' as const,
            isTemplateBlock: true,
            estimatedMinutes: dur,
            ageDays: 1,
            snoozeCount: todayOverride?.count || 0,
            snoozeHistory: todayOverride?.history || [],
          };
          openFullCheckInForBlock({ ...closeBlock, date: todayDateStr }, 'schedule');
        }
      }
    };

    checkDayCloseState();
    const interval = setInterval(checkDayCloseState, 10000);
    const onWakeOrFocus = () => checkDayCloseState();
    window.addEventListener('focus', onWakeOrFocus);
    document.addEventListener('visibilitychange', onWakeOrFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onWakeOrFocus);
      document.removeEventListener('visibilitychange', onWakeOrFocus);
    };
  }, [dayCloseConfig, dayCloseOverrides, closedDays, checkInModalOpen, checkInBlock, closeDayModalOpen, scheduleBlocks, profile.personalAnchors?.windDownTime, openFullCheckInForBlock]);

  // Interruption submission
  const handleInterruptionSubmit = ({
    title,
    decision,
    goalId,
    returnPoint,
    minutes,
    socialEndTime,
    sourcePerson,
    whatType,
    sourceType,
    category,
    note,
    situation,
    isDistraction,
  }: {
    title: string;
    decision: InterruptionDecision;
    goalId?: string;
    returnPoint?: string;
    minutes: number;
    socialEndTime?: string;
    sourcePerson?: string;
    whatType?: InterruptionWhatType;
    sourceType?: InterruptionSourceType;
    category?: InterruptionActivityCategory;
    note?: string;
    situation?: InterruptionSituation;
    isDistraction?: boolean;
  }) => {
    const goal = goals.find(g => g.id === goalId);
    const newInt: InterruptionRecord = {
      id: `int-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      title,
      minutes,
      decision,
      goalId,
      goalName: goal ? goal.name : 'Ngoài mục tiêu chính',
      returnPoint: returnPoint || undefined,
      socialEndTime,
      travelBufferMins: decision === 'go_social' ? 30 : undefined,
      date: getDeviceCalendarDate(), // v0.3.24: needed for the weekly social budget and next-day cost (B12)
      sourcePerson,
      whatType,
      sourceType,
      category,
      note,
      situation,
      isDistraction: isDistraction ?? (situation === 'review'),
    };

    setInterruptions(prev => [newInt, ...prev]);

    if (returnPoint) {
      setActiveReturnPoint(returnPoint);
      if (currentBlock) {
        updateScheduleEntry(currentBlock.id, { returnPoint }, { updateDailyCardItem, setBlocks, dailyCardItems });
      }
    }

    if (decision === 'postpone') {
      const isBodyNeed = category === 'eating_drinks' || category === 'travel' || category === 'break';
      if (!isBodyNeed) {
        // v0.3.9 B5: Việc yêu cầu (cuộc gọi, việc mới, gia đình) -> Cho vào Inbox
        const newInboxItem: InboxItem = {
          id: `inbox-${Date.now()}`,
          title: title,
          source: 'quick',
          createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
          nextAction: 'Xử lý sau',
          estimatedMinutes: minutes || 15,
          linkedGoalId: goalId,
          linkedGoalName: goal?.name,
          suggestedQuadrant: 2,
          status: 'inbox',
        };
        setInbox(prev => [newInboxItem, ...prev]);
        showToast('Đã cho vào Rổ công việc. Bạn có thể sắp xếp làm sau.');
      } else {
        // Nhu cầu cơ thể -> Nhắc khi hết block hiện tại
        showToast('Sẽ nhắc bạn khi hết khung giờ hiện tại.');
      }
    } else if (decision === 'do_now') {
      const todayStr = getDeviceCalendarDate();
      const currentNowMins = getDeviceTimeMinutes();
      const startStr = getDeviceTimeString();
      const dur = minutes || 15;
      const endMins = (currentNowMins + dur) % 1440;
      const endStr = minutesToTime(endMins);

      // PRD v0.3.57 Part H1: Stop previous running task cleanly if one was in progress
      if (currentBlock && !currentBlock.isTemplateBlock && currentBlock.blockKind !== 'ritual') {
        updateScheduleEntry(
          currentBlock.id,
          {
            endTime: startStr,
            status: 'partly_done',
            returnPoint: currentBlock.title,
            timeboxEndOutcome: 'continue_later',
            extra: {
              ...((currentBlock.extra as Record<string, unknown>) || {}),
              startedAt: undefined,
            },
          },
          { updateDailyCardItem, setBlocks, dailyCardItems }
        );
      }

      // Create interruption task
      addDailyCardItem({
        text: title,
        origin: 'interruption',
        date: todayStr,
        start: startStr,
        end: endStr,
        status: 'in_progress',
        goalId,
        extra: {
          actualMinutes: dur,
          startedAt: Date.now(),
          estimateMins: dur,
          interruptionReturnPoint: currentBlock ? currentBlock.title : undefined,
          interruptionPreviousId: currentBlock ? currentBlock.id : undefined,
        },
      });

      setTimerMinutesRemaining(dur);
      setIsTimerRunning(true);
      showToast(
        language === 'vi'
          ? `Đã dừng việc trước và bắt đầu "${title}" (${dur}p)!`
          : `Paused previous task and started "${title}" (${dur}m)!`
      );
    } else if (decision === 'parallel') {
      // PRD v0.3.33 Part F2.1: Dual-tasking (1 main task + 1 side task maximum)
      const todayStr = getDeviceCalendarDate();
      const currentNowMins = getDeviceTimeMinutes();
      const activeRunningCount = activeResolution.runningTasks.length;
      if (activeRunningCount >= 2) {
        // Third task: user must end one or move to basket
        const newInboxItem: InboxItem = {
          id: `inbox-${Date.now()}`,
          title: title,
          source: 'quick',
          createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
          nextAction: 'Làm sau (Đã đủ 2 việc song song)',
          estimatedMinutes: minutes || 15,
          linkedGoalId: goalId,
          linkedGoalName: goal?.name,
          suggestedQuadrant: 2,
          status: 'inbox',
        };
        setInbox(prev => [newInboxItem, ...prev]);
        showToast(
          language === 'vi'
            ? 'Đang có đủ 2 việc chạy cùng lúc (1 chính + 1 kèm). Đã chuyển việc mới vào Rổ!'
            : 'Already 2 parallel tasks running. New task moved to Basket!'
        );
      } else {
        const startStr = currentBlock?.startTime || getDeviceTimeString();
        const endMins = currentBlock ? timeToMinutes(currentBlock.endTime) : (currentNowMins + (minutes || 15));
        const endStr = minutesToTime(endMins);
        addDailyCardItem({
          text: title,
          origin: 'interruption',
          date: todayStr,
          start: startStr,
          end: endStr,
          goalId,
          parallelOf: currentBlock?.id,
          extra: {
            parallelOf: currentBlock?.id,
            actualMinutes: minutes || 15,
            startedAt: Date.now(),
          },
        });
        showToast(
          language === 'vi'
            ? `Đã thêm "${title}" làm việc kèm song song với "${currentBlock?.title || 'việc chính'}"!`
            : `Added "${title}" as parallel side task!`
        );
      }
    } else if (decision === 'delegate') {
      const newInboxItem: InboxItem = {
        id: `inbox-${Date.now()}`,
        title: title,
        source: 'quick',
        createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        nextAction: 'Chờ người khác xử lý (Waiting for)',
        estimatedMinutes: minutes || 15,
        linkedGoalId: goalId,
        linkedGoalName: goal?.name,
        suggestedQuadrant: 3,
        status: 'delegated',
      };
      setInbox(prev => [newInboxItem, ...prev]);
      showToast('Đã chuyển vào Rổ việc chờ người khác xử lý.');
    } else if (decision === 'decline') {
      showToast(
        language === 'vi' 
          ? `Tuyệt vời! Bạn vừa bảo vệ được ${minutes || 15} phút tập trung quý giá.` 
          : `Protected ${minutes || 15} focus minutes!`
      );
    } else if (decision === 'schedule') {
      showToast(
        language === 'vi' 
          ? `Đã xếp việc "${title}" vào khung giờ trống kế tiếp.` 
          : `Scheduled "${title}" to next free slot.`
      );
    } else if (decision === 'go_social') {
      showToast(
        language === 'vi' 
          ? `Đã ghi nhận giao lưu kèm 30 phút đệm di chuyển. App sẽ nhắc nhẹ giờ về lúc ${socialEndTime}!` 
          : `Social outing logged with 30m travel buffer. Gentle nudge set for ${socialEndTime}!`
      );
    }

    setInterruptionModalOpen(false);
  };

  // Contextual Coach Card triggers
  const triggerCoachCard = (moment: 'first_interruption' | 'first_timebox' | 'first_dod_done' | 'first_inbox' | 'first_matrix') => {
    const card = INITIAL_COACH_CARDS.find(c => c.triggerMoment === moment);
    if (card) {
      setActiveCoachCard(card);
    }
  };

  const dismissCoachCard = () => {
    setActiveCoachCard(null);
  };

  // Inbox operations (B20)
  const addInboxItem = (itemData: { 
    title: string; 
    source?: 'quick' | 'telegram' | 'voice' | 'meeting_followup'; 
    nextAction?: string; 
    estimatedMinutes?: number; 
    linkedGoalId?: string 
  }) => {
    const goal = goals.find(g => g.id === itemData.linkedGoalId);
    const newItem: InboxItem = {
      id: `inbox-${Date.now()}`,
      title: itemData.title,
      source: itemData.source || 'quick',
      createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      nextAction: itemData.nextAction || itemData.title,
      estimatedMinutes: itemData.estimatedMinutes || 15,
      linkedGoalId: itemData.linkedGoalId,
      linkedGoalName: goal?.name,
      suggestedQuadrant: itemData.linkedGoalId ? 2 : 3,
      status: 'inbox',
    };
    setInbox(prev => [newItem, ...prev]);
    setCelebrationMsg(language === 'vi' ? 'Đã thêm việc vào Rổ công việc (Inbox)!' : 'Added to Inbox!');
    triggerCoachCard('first_inbox');
  };

  const updateInboxItem = (id: string, patch: Partial<InboxItem>) => {
    setInbox(prev => prev.map(i => i.id === id ? { ...i, ...patch, updatedAt: Date.now() } : i));
  };

  const processInboxItem = (
    id: string, 
    action: 'schedule' | 'done_2min' | 'delegate' | 'drop', 
    details?: { quadrant?: 1 | 2 | 3 | 4 }
  ) => {
    const target = inbox.find(i => i.id === id);
    if (!target) return;

    if (action === 'done_2min') {
      setInbox(prev => prev.map(i => i.id === id ? { ...i, status: 'done_2min' } : i));
      setCelebrationMsg(language === 'vi' ? 'Đã hoàn thành ngay theo Quy tắc 2 phút (GTD)!' : 'Completed via 2-minute rule!');
    } else if (action === 'schedule') {
      setInbox(prev => prev.map(i => i.id === id ? { ...i, status: 'scheduled' } : i));
      // Add to blocks
      addNewBlock({
        title: target.title,
        startTime: '16:00',
        endTime: '16:30',
        type: 'deep',
        status: 'planned',
        goalId: target.linkedGoalId,
        goalName: target.linkedGoalName,
        quadrant: details?.quadrant || target.suggestedQuadrant || 2,
        estimatedMinutes: target.estimatedMinutes || 30,
        notes: `Từ Inbox: ${target.nextAction || ''}`,
      });
      setCelebrationMsg(language === 'vi' ? 'Đã lên lịch thành công từ Rổ việc vào Kế hoạch!' : 'Scheduled to Plan tab!');
    } else if (action === 'delegate') {
      setInbox(prev => prev.map(i => i.id === id ? { ...i, status: 'delegated' } : i));
      setCelebrationMsg(language === 'vi' ? 'Đã đánh dấu ủy quyền việc này.' : 'Delegated!');
    } else if (action === 'drop') {
      setInbox(prev => prev.map(i => i.id === id ? { ...i, status: 'dropped' } : i));
      setCelebrationMsg(language === 'vi' ? 'Đã loại bỏ / lưu tham khảo khỏi rổ việc.' : 'Archived!');
    }
  };

  // Check-in answers (v0.20 B9 Anatomy / FIX v0.3.28 A2 & A4: routed via updateScheduleEntry)
  const handleCheckInAnswer = (
    answer: 'done' | 'continue_later' | 'more_time' | 'remind_10m' | 'stop_here', 
    extraMins = 15,
    nextStep?: string
  ) => {
    if (!checkInBlock) return;

    try {
      let writeResult: ScheduleWriteResult | undefined;

      if (answer === 'done') {
        const actualMins = checkInBlock.startTime && checkInBlock.endTime
          ? Math.max(5, (timeToMinutes(checkInBlock.endTime) - timeToMinutes(checkInBlock.startTime) + 1440) % 1440)
          : (checkInBlock.estimatedMinutes || 30);

        writeResult = updateScheduleEntry(
          checkInBlock.id,
          { 
            status: 'done', 
            timeboxEndOutcome: 'done_on_time',
            touchTimeMinutes: actualMins,
            cycleTimeMinutes: actualMins,
            flowEfficiency: 1.0,
          },
          { updateDailyCardItem, setBlocks, blocks, dailyCardItems, dayCloseConfig, dayCloseOverrides, setDayCloseOverrides }
        );

        if (!writeResult?.success) {
          showToast(i18n.t('checkin.notRecordedRetry', { defaultValue: 'Chưa ghi nhận được việc này, thử lại?' }), undefined, 'error');
          return;
        }

        setIsTimerRunning(false);
        setCelebrationMsg(language === 'vi' ? '🎉 Hoàn thành! Tiến độ mục tiêu đã cập nhật.' : '🎉 Completed! Goal progress updated.');
        triggerCoachCard('first_dod_done');
        // PRD FIX v0.3.33 Part D1: Do NOT auto-assign 'in_progress' to next block!
        // Next block only becomes in_progress when its scheduled time window arrives or when started early.
      } else if (answer === 'continue_later' || answer === 'stop_here') {
        const stopTime = minutesToTime(getDeviceTimeMinutes());
        writeResult = updateScheduleEntry(
          checkInBlock.id,
          { 
            status: 'partly_done',
            timeboxEndOutcome: 'continue_later',
            endTime: stopTime,
            nextStep: nextStep || checkInBlock.nextStep || 'Làm tiếp bước kế tiếp',
            returnPoint: nextStep || checkInBlock.nextStep || 'Làm tiếp bước kế tiếp',
          },
          { updateDailyCardItem, setBlocks, blocks, dailyCardItems, dayCloseConfig, dayCloseOverrides, setDayCloseOverrides }
        );

        if (!writeResult?.success) {
          showToast(i18n.t('checkin.notRecordedRetry', { defaultValue: 'Chưa ghi nhận được việc này, thử lại?' }), undefined, 'error');
          return;
        }

        setIsTimerRunning(false);
        // Auto add residual step to Inbox so mind is clear (Zeigarnik effect reduction)
        if (nextStep) {
          addInboxItem({
            title: `Làm tiếp: ${checkInBlock.title}`,
            nextAction: nextStep,
            estimatedMinutes: 30,
            linkedGoalId: checkInBlock.goalId,
          });
        }
        setCelebrationMsg(language === 'vi' ? 'Đã lưu bước kế tiếp và đưa vào Rổ việc để tâm trí hoàn toàn thanh thản (Zeigarnik)!' : 'Saved next step cleanly!');
      } else if (answer === 'more_time') {
        const res = extendTask(
          checkInBlock.id,
          extraMins,
          { updateDailyCardItem, setBlocks, dailyCardItems, goals, setGoals }
        );
        if (res?.newEndTime) {
          setTimerMinutesRemaining(prev => prev + extraMins);
          setCelebrationMsg(
            language === 'vi'
              ? `Đã thêm +${extraMins} phút tập trung cho nhiệm vụ hiện tại (kết thúc lúc ${res.newEndTime}).`
              : `Added +${extraMins} minutes.`
          );
        }
      } else if (answer === 'remind_10m') {
        snoozeBlock(checkInBlock.id, { type: 'minutes', minutes: extraMins || 10 });
      }

      setCheckInModalOpen(false);
      setCheckInBlock(null);
    } catch (err) {
      console.error('[handleCheckInAnswer] Error:', err);
      showToast(i18n.t('checkin.notRecordedRetry', { defaultValue: 'Chưa ghi nhận được việc này, thử lại?' }), undefined, 'error');
    }
  };

  // D5 v0.3.11: Overlays must lock the screen behind them (fixes drag scrolling behind sheets on iOS)
  const isAnyOverlayOpen =
    !isOnboarded ||
    interruptionModalOpen ||
    checkInModalOpen ||
    closeDayModalOpen ||
    socialAuditModalOpen ||
    settingsModalOpen ||
    inboxModalOpen ||
    methodLibraryOpen ||
    exportModalOpen ||
    isListsModalOpen ||
    isProfileModalOpen ||
    isSwipeModalOpen ||
    isQuestionsModalOpen ||
    isActiveCaptureOpen ||
    !!drilldown.isOpen;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (isAnyOverlayOpen) {
      const scrollY = window.scrollY;
      document.body.style.position = 'fixed';
      document.body.style.top = `-${scrollY}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.width = '100%';
      return () => {
        const y = Math.abs(parseInt(document.body.style.top || '0', 10));
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.left = '';
        document.body.style.right = '';
        document.body.style.width = '';
        window.scrollTo(0, y);
      };
    }
  }, [isAnyOverlayOpen]);

  const handleLabelGap = (gapId: string, label: GapLabel) => {
    setGaps(prev => prev.map(g => g.id === gapId ? { ...g, label } : g));
  };

  const handleCloseDay = (tomorrowTask: string, targetDateToClose?: string) => {
    const actualBedtime = getDeviceTimeString();
    const todayDate = getDeviceCalendarDate();
    const targetDate = targetDateToClose || closeDayTargetDate || todayDate;
    const nowTs = Date.now();
    const prevClosedDaysSnapshot = closedDays;
    const prevCardsSnapshot = dailyCardItems;

    const nowMins = getDeviceTimeMinutes();
    const closeTargetMins = dayCloseConfig.enabled ? timeToMinutes(dayCloseConfig.time || '22:30') : 22 * 60 + 30;
    const isEarlyTodayClose = targetDate === todayDate && nowMins < closeTargetMins;

    setClosedDays(prev => {
      const next = applyMarkDayClosed(prev, targetDate, 'manual');
      saveDurableState('closedDays', next, nowTs);
      return next;
    });

    if (tomorrowTask && tomorrowTask.trim()) {
      const nextDate = targetDate < todayDate ? todayDate : getNextCalendarDate(targetDate);
      const newItem: DailyCardItem = {
        id: `task-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
        date: nextDate,
        text: tomorrowTask.trim(),
        status: 'open',
        carryCount: 0,
        origin: 'planned',
        updatedAt: nowTs,
      };
      setDailyCardItems(prev => {
        const next = [newItem, ...prev];
        saveDurableState('dailyCardItems', next, nowTs);
        return next;
      });
    }

    setCloseDayModalOpen(false);
    setCloseDayTargetDate(null);
    if (isEarlyTodayClose) {
      showToast(
        language === 'vi'
          ? `Đã khép sớm ngày ${targetDate} lúc ${actualBedtime}.`
          : `Closed ${targetDate} early at ${actualBedtime}.`,
        () => {
          const revertTs = Date.now();
          setClosedDays(prevClosedDaysSnapshot);
          saveDurableState('closedDays', prevClosedDaysSnapshot, revertTs);
          setDailyCardItems(prevCardsSnapshot);
          saveDurableState('dailyCardItems', prevCardsSnapshot, revertTs);
        }
      );
    }
    setCelebrationMsg(
      language === 'vi' 
        ? `Đã khép ngày ${targetDate} lúc ${actualBedtime}! ${tomorrowTask.trim() ? `Việc quan trọng: "${tomorrowTask}". ` : ''}Hãy nghỉ ngơi trọn vẹn!` 
        : `Day ${targetDate} closed at ${actualBedtime}! ${tomorrowTask.trim() ? `Focus task: "${tomorrowTask}". ` : ''}Rest well!`
    );
  };

  const addNewBlock = (blockData: Omit<TimeBlock, 'id'>) => {
    const nowTs = Date.now();
    if (blockData.isTemplateBlock) {
      const newB: TimeBlock = {
        ...blockData,
        id: `tpl-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
        estimatedMinutes: blockData.estimatedMinutes || 60,
        ageDays: 1,
        updatedAt: nowTs,
      };
      setBlocks(prev => {
        const next = [...prev, newB];
        saveDurableState('blocks', next, nowTs);
        return next;
      });
      return;
    }

    // E3.2: Non-template tasks are unified into dailyCardItems
    const today = getDeviceCalendarDate();
    const newCardItem: DailyCardItem = {
      id: `dc-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
      date: today,
      text: blockData.title,
      start: blockData.startTime,
      end: blockData.endTime,
      status: blockData.status === 'done' ? 'done' : 'open',
      goalId: blockData.goalId,
      goalName: blockData.goalName,
      milestoneId: blockData.milestoneId,
      milestoneName: blockData.milestoneName,
      origin: 'planned',
      carryCount: 0,
      extra: {
        ...(blockData.extra || {}),
        blockType: blockData.type,
      },
      updatedAt: nowTs,
    };
    setDailyCardItems(prev => {
      const next = [newCardItem, ...prev];
      saveDurableState('dailyCardItems', next, nowTs);
      return next;
    });
  };

  // E5 (PRD v0.3.16): Hydrate durable storage (SQLite on native / IndexedDB on web) on open
  // Local data is shown first and merged with server/seed data so a newer local change is NEVER overwritten.
  useEffect(() => {
    let cancelled = false;
    async function hydrateDurableData() {
      const [
        savedBlocks,
        savedDailyCards,
        savedInbox,
        savedGoals,
        savedLists,
        savedListItems,
        savedInterruptions,
        savedGaps,
        savedTimeLedger,
        savedBacklogCards,
        savedPlacesRec,
        savedProfileDetail,
        savedPalette,
        savedDeviceLook,
        savedDayTemplate,
        savedImportedDays,
        savedClosedDays,
        savedThemeMode,
        savedFocusTaskId,
        savedDefaultTaskDurationMins,
        savedPendingDayCloseReminders,
        savedWorkGroups,
        savedWeeklyBudgetHours,
        savedBudgetHistory,
      ] = await Promise.all([
        loadDurableState<TimeBlock[]>('blocks'),
        loadDurableState<DailyCardItem[]>('dailyCardItems'),
        loadDurableState<InboxItem[]>('inbox'),
        loadDurableState<Goal[]>('goals'),
        loadDurableState<AppList[]>('lists'),
        loadDurableState<ListItem[]>('listItems'),
        loadDurableState<InterruptionRecord[]>('interruptions'),
        loadDurableState<UndeclaredGap[]>('gaps'),
        loadDurableState<TimeLedgerSegment[]>('timeLedger'),
        loadDurableState<BacklogCard[]>('backlogCards'),
        loadDurableState<SavedPlace[]>('savedPlaces'),
        loadDurableState<UserProfileDetail>('userProfileDetail'),
        loadDurableState<ColorPalette>('palette'),
        loadDurableState<DeviceLook>('deviceLook'),
        loadDurableState<DayTemplateSlot[]>('dayTemplate'),
        loadDurableState<ExportedDayRecord[]>('importedDays'),
        loadDurableState<ClosedDaysMap>('closedDays'),
        loadDurableState<ThemeMode>('themeMode'),
        loadDurableState<string | null>('focusTaskId'),
        loadDurableState<number>('defaultTaskDurationMins'),
        loadDurableState<Record<string, { at: string; date: string; updatedAt: number }>>('pendingDayCloseReminders'),
        loadDurableState<WorkGroup[]>('workGroups'),
        loadDurableState<number>('weeklyBudgetHours'),
        loadDurableState<WorkGroupBudgetSnapshot[]>('workGroupBudgetHistory'),
      ]);

      if (cancelled) return;

      const initialBlockMap = new Map(INITIAL_BLOCKS.map(b => [b.id, b]));
      const initialGoalMap = new Map(INITIAL_GOALS.map(g => [g.id, g]));
      const tombstoneIds = new Set(loadTombstones().map(t => t.id));
      let purgedMockCount = 0;

      // PRD v0.3.61 Part F: Use single shared isMockCard predicate + tombstones across all saved cards
      let cards = (savedDailyCards?.value || []).filter(c => {
        if (tombstoneIds.has(c.id)) return false;
        if (isMockCard(c)) {
          recordTombstone(c.id);
          purgedMockCount++;
          return false;
        }
        return true;
      });

      if (purgedMockCount > 0) {
        logDiagnosticEvent('mock-cleanup', `Purged ${purgedMockCount} legacy mock card(s) and recorded tombstones on hydrate.`);
      }

      if (savedBlocks?.value) {
        // PRD v0.3.36 Part E: Merge b-ritual-close into dayCloseConfig and eliminate b-ritual-close completely
        const ritualCloseBlock = savedBlocks.value.find(b => b.id === 'b-ritual-close' || b.title?.includes('Đóng ngày làm việc'));
        if (ritualCloseBlock) {
          const start = ritualCloseBlock.startTime || '22:30';
          const startM = timeToMinutes(start);
          const endM = ritualCloseBlock.endTime ? timeToMinutes(ritualCloseBlock.endTime) : startM + 15;
          const dur = Math.max(15, (endM - startM + 1440) % 1440);
          setDayCloseConfigState(prev => {
            const next = {
              ...prev,
              enabled: true,
              time: start,
              durationMins: dur,
            };
            setStorageItemSync('taio_day_close_config', next);
            saveDurableState('dayCloseConfig', next, Date.now());
            return next;
          });
        }

        // FIX v0.3.34 Part A2.1 & v0.3.61 Part F: Purge any block matching isMockBlock + tombstones
        const nowMins = getDeviceTimeMinutes();
        const rawBlocks = savedBlocks.value.filter(b => {
          if (tombstoneIds.has(b.id)) return false;
          if (isMockBlock(b)) {
            recordTombstone(b.id);
            return false;
          }
          const initB = initialBlockMap.get(b.id);
          if (!initB) return true;
          return b.title !== initB.title || b.startTime !== initB.startTime || b.endTime !== initB.endTime;
        });

        const templateBlocks: TimeBlock[] = [];
        let migratedBlockCount = 0;
        const todayStr = getDeviceCalendarDate();

        for (const b of rawBlocks) {
          const isTemplate = b.isTemplateBlock || (b.blockKind === 'ritual' && b.id !== 'b-ritual-close');
          if (isTemplate) {
            // PRD v0.3.62 Part A9: Migrate ONLY user-clicked completed template overrides (with timestamp/outcome)
            // into real DailyCardItems (manual_log); drop stale clock/phantom overrides cleanly.
            const nextOverrides: NonNullable<TimeBlock['dailyOverrides']> = {};
            if (b.dailyOverrides) {
              for (const [ovDate, ov] of Object.entries(b.dailyOverrides)) {
                if (ov.replacedBy) {
                  nextOverrides[ovDate] = { replacedBy: ov.replacedBy };
                  continue;
                }
                const hasUserDoneProof =
                  ov.status === 'done' &&
                  (typeof ov.completedAt === 'number' || ov.outcome === 'done_on_time' || ov.outcome === 'done_over_time');
                if (hasUserDoneProof) {
                  const ovStart = ov.startTime || b.startTime || '09:00';
                  const ovEnd = ov.endTime || b.endTime || minutesToTime((timeToMinutes(ovStart) + (b.estimatedMinutes || 30)) % 1440);
                  const alreadyCard = cards.find(
                    c => c.date === ovDate && c.text === b.title && c.start === ovStart
                  );
                  if (alreadyCard) {
                    nextOverrides[ovDate] = { replacedBy: alreadyCard.id };
                  } else {
                    const estSpan = Math.max(5, (timeToMinutes(ovEnd) - timeToMinutes(ovStart) + 1440) % 1440 || 30);
                    const newCardId = `dc-tpldone-${b.id}-${ovDate}`;
                    if (!tombstoneIds.has(newCardId)) {
                      const migratedCard: DailyCardItem = {
                        id: newCardId,
                        date: ovDate,
                        text: b.title,
                        start: ovStart,
                        end: ovEnd,
                        status: 'done',
                        goalId: b.goalId,
                        goalName: b.goalName,
                        milestoneId: b.milestoneId,
                        milestoneName: b.milestoneName,
                        carryCount: 0,
                        origin: 'planned',
                        recordSource: 'manual_log',
                        confirmedAt: ov.completedAt || Date.now(),
                        extra: {
                          fromTemplateId: b.id,
                          migratedFromTemplateOverride: true,
                          blockType: b.type,
                          estimateMins: estSpan,
                          actualMinutes: estSpan,
                          recordSource: 'manual_log',
                        },
                        updatedAt: ov.completedAt || Date.now(),
                      };
                      cards.push(migratedCard);
                      migratedBlockCount++;
                      nextOverrides[ovDate] = { replacedBy: newCardId };
                    }
                  }
                } else if (ov.status === 'dropped') {
                  nextOverrides[ovDate] = { status: 'dropped' };
                }
              }
            }
            const cleanB: TimeBlock = {
              ...b,
              status: 'planned',
              timeboxEndOutcome: undefined,
              dailyStatus: undefined,
              dailyOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
            };
            templateBlocks.push(cleanB);
          } else {
            const alreadyExists = cards.some(c => c.text === b.title && c.start === b.startTime);
            if (!alreadyExists && !b.id.startsWith('dc-')) {
              migratedBlockCount++;
              const candidate: DailyCardItem = {
                id: `dc-migrated-${b.id}`,
                date: b.date || b.statusDate || b.deadline?.slice(0, 10) || todayStr,
                text: b.title,
                start: b.startTime,
                end: b.endTime,
                status: b.status === 'done' ? 'done' : b.status === 'dropped' ? 'dropped' : 'open',
                goalId: b.goalId,
                goalName: b.goalName,
                milestoneId: b.milestoneId,
                milestoneName: b.milestoneName,
                nextStep: b.nextStep || b.returnPoint,
                carryCount: 0,
                origin: 'planned',
                extra: {
                  ...((b.extra as Record<string, unknown> | undefined) || {}),
                  blockType: b.type,
                  actualMinutes: b.touchTimeMinutes,
                  taskEndType: b.taskEndType,
                },
                updatedAt: b.updatedAt || Date.now(),
              };
              if (!isMockCard(candidate) && !tombstoneIds.has(candidate.id)) {
                cards.push(candidate);
              }
            }
          }
        }

        if (migratedBlockCount > 0) {
          logDiagnosticEvent('migration', `Migrated ${migratedBlockCount} legacy block(s).`);
        }

        setBlocks(templateBlocks);
        saveDurableState('blocks', templateBlocks, Date.now());
        saveDurableState('dailyCardItems', cards, Date.now());
      }

      // PRD v0.3.36 Part A4 & v0.3.61 H2: Backfill missing end for done items using configured default
      const estDefault = typeof savedDefaultTaskDurationMins?.value === 'number'
        ? savedDefaultTaskDurationMins.value
        : defaultTaskDurationMins;
      let didBackfillEnd = false;
      cards = cards.map(c => {
        if (c.status === 'done' && c.start && !c.end) {
          didBackfillEnd = true;
          const startM = timeToMinutes(c.start);
          const estM = (typeof c.extra?.estimateMins === 'number' ? c.extra.estimateMins : estDefault);
          return {
            ...c,
            end: minutesToTime((startM + estM) % 1440),
          };
        }
        return c;
      });
      if (didBackfillEnd) {
        saveDurableState('dailyCardItems', cards, Date.now());
      }

      setDailyCardItems(cards);

      if (savedInbox?.value) {
        const cleanedInbox = savedInbox.value.filter(item => {
          if (tombstoneIds.has(item.id) || isMockInboxItem(item)) {
            if (isMockInboxItem(item)) recordTombstone(item.id);
            return false;
          }
          return true;
        });
        setInbox(cleanedInbox);
      } else {
        setInbox([]);
      }

      // FIX v0.3.34 Part A2.1 & v0.3.61 Part F: Purge unmodified sample goals & tombstones
      if (savedGoals?.value) {
        const rawGoals = savedGoals.value;
        const cleanedGoals = rawGoals.filter(g => {
          if (tombstoneIds.has(g.id)) return false;
          const hasRealTask = cards.some(c => c.goalId === g.id) || (savedInbox?.value || []).some(i => i.linkedGoalId === g.id);
          if (isMockGoal(g, hasRealTask)) {
            recordTombstone(g.id);
            return false;
          }
          const initG = initialGoalMap.get(g.id);
          if (!initG) return true;
          const isModified = g.name !== initG.name || g.measurableResult !== initG.measurableResult || g.committedHours !== initG.committedHours;
          return isModified || hasRealTask;
        });
        setGoals(cleanedGoals);
        saveDurableState('goals', cleanedGoals, Date.now());
      } else {
        setGoals([]);
      }
      if (savedLists?.value) {
        const cleanedLists = savedLists.value.filter(l => {
          if (tombstoneIds.has(l.id) || isMockList(l)) {
            if (isMockList(l)) recordTombstone(l.id);
            return false;
          }
          return true;
        });
        setLists(cleanedLists);
      } else {
        setLists([]);
      }
      if (savedListItems?.value) {
        const cleanedListItems = savedListItems.value.filter(li => {
          if (tombstoneIds.has(li.id) || isMockListItem(li)) {
            if (isMockListItem(li)) recordTombstone(li.id);
            return false;
          }
          return true;
        });
        setListItems(cleanedListItems);
      } else {
        setListItems([]);
      }
      if (savedFocusTaskId?.value !== undefined) {
        focusTaskIdRef.current = savedFocusTaskId.value;
        setFocusTaskIdState(savedFocusTaskId.value);
        setStorageItemSync('taio_focus_task_id', savedFocusTaskId.value);
      }
      if (typeof savedDefaultTaskDurationMins?.value === 'number') {
        setDefaultTaskDurationMins(savedDefaultTaskDurationMins.value);
      }
      if (savedPendingDayCloseReminders?.value) {
        setPendingDayCloseRemindersState(savedPendingDayCloseReminders.value);
        setStorageItemSync('taio_pending_dayclose_reminders', savedPendingDayCloseReminders.value);
      }
      if (Array.isArray(savedWorkGroups?.value) && savedWorkGroups.value.length > 0) {
        setWorkGroups(savedWorkGroups.value);
      }
      if (typeof savedWeeklyBudgetHours?.value === 'number' && savedWeeklyBudgetHours.value > 0) {
        setWeeklyBudgetHoursState(savedWeeklyBudgetHours.value);
      }
      if (Array.isArray(savedBudgetHistory?.value)) {
        setWorkGroupBudgetHistory(savedBudgetHistory.value);
      }
      if (savedInterruptions?.value) {
        setInterruptions(savedInterruptions.value);
      }
      if (savedGaps?.value) {
        setGaps(savedGaps.value);
      }
      if (savedTimeLedger?.value) {
        setTimeLedger(savedTimeLedger.value);
      }
      if (savedBacklogCards?.value) {
        setBacklogCards(savedBacklogCards.value);
      }
      if (savedPlacesRec?.value) {
        const cleanedPlaces = savedPlacesRec.value.filter(
          p => !['place-1', 'place-2', 'place-3'].includes(p.id) || typeof p.latitude === 'number'
        );
        setSavedPlaces(cleanedPlaces);
      }
      if (savedProfileDetail?.value) {
        setUserProfileDetail(savedProfileDetail.value);
      }
      if (savedPalette?.value) {
        setPalette(normalizePalette(savedPalette.value));
      }
      if (savedThemeMode?.value) {
        setThemeMode(savedThemeMode.value);
      }
      if (savedDayTemplate?.value) {
        setDayTemplate(savedDayTemplate.value);
      }
      if (savedImportedDays?.value) {
        setImportedDays(savedImportedDays.value);
      }
      if (savedDeviceLook?.value) {
        const caps = detectRuntimeCapabilities();
        const isMobileScreen = typeof window !== 'undefined' && window.innerWidth < 768;
        if (caps.isNative || isMobileScreen) {
          setDeviceLook('phone');
        } else {
          setDeviceLook(savedDeviceLook.value);
        }
      }

      if (savedClosedDays?.value) {
        let loadedClosedDays = savedClosedDays.value;
        const yesterday = getPreviousDay(getDeviceCalendarDate());
        if (!checkIsDayClosed(loadedClosedDays, yesterday)) {
          const cards = savedDailyCards?.value || [];
          const yItems = cards.filter(i => i.date === yesterday && i.status !== 'dropped');
          if (yItems.length > 0 && yItems.every(i => i.status === 'done')) {
            loadedClosedDays = applyMarkDayClosed(loadedClosedDays, yesterday, 'auto');
            saveDurableState('closedDays', loadedClosedDays, Date.now());
          }
        }
        setClosedDays(loadedClosedDays);
      }

      isHydratedRef.current = true;
      setIsHydrated(true);

      // PRD v0.3.63 A-1: Drain any window sync messages that arrived before hydration finished
      if (!cancelled && pendingWindowBusQueueRef.current.length > 0) {
        const queued = [...pendingWindowBusQueueRef.current];
        pendingWindowBusQueueRef.current = [];
        for (const qMsg of queued) {
          await processWindowBusMessageRef.current?.(qMsg);
        }
      }
    }

    hydrateDurableData();
    return () => {
      cancelled = true;
    };
  }, []);

  // B7 v0.3.18 & v0.3.19: Dynamically keep goal progressPercent synced with its chosen progressType
  useEffect(() => {
    setGoals(prev => {
      let changed = false;
      const next = prev.map(g => {
        const computed = computeGoalMetrics(g, scheduleBlocks, dailyCardItems);
        if (g.progressPercent !== computed.progressPercent) {
          changed = true;
          return { ...g, progressPercent: computed.progressPercent };
        }
        return g;
      });
      return changed ? next : prev;
    });
  }, [scheduleBlocks, dailyCardItems]);

  // E5: Persist every state change immediately to durable storage (SQLite + IndexedDB)
  // PRD v0.3.50 Part A & v0.3.63 A-4: Atomic broadcast for dailyCardItems + focusTaskId (no echo loop)
  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipNextBroadcastRef.current.blocks) {
      skipNextBroadcastRef.current.blocks = false;
      return;
    }
    saveDurableState('blocks', blocks, Date.now());
    broadcastWindowBus('blocks');
  }, [blocks]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    const sig = JSON.stringify({ dailyCardItems, focusTaskId });
    if (lastRemoteAppliedTaskFocusSigRef.current === sig) {
      return;
    }
    const nowTs = Date.now();
    saveDurableState('dailyCardItems', dailyCardItems, nowTs);
    saveDurableState('focusTaskId', focusTaskId, nowTs);
    broadcastWindowBus('taskFocusSync', {
      focusTaskId,
      syncClock: true,
      sourceWindow: getCurrentWindowRole(),
    });
  }, [dailyCardItems, focusTaskId]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipNextBroadcastRef.current.inbox) {
      skipNextBroadcastRef.current.inbox = false;
      return;
    }
    saveDurableState('inbox', inbox, Date.now());
    broadcastWindowBus('inbox');
  }, [inbox]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipNextBroadcastRef.current.goals) {
      skipNextBroadcastRef.current.goals = false;
      return;
    }
    saveDurableState('goals', goals, Date.now());
    broadcastWindowBus('goals');
  }, [goals]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipNextBroadcastRef.current.lists) {
      skipNextBroadcastRef.current.lists = false;
      return;
    }
    saveDurableState('lists', lists, Date.now());
    broadcastWindowBus('lists');
  }, [lists]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipNextBroadcastRef.current.listItems) {
      skipNextBroadcastRef.current.listItems = false;
      return;
    }
    saveDurableState('listItems', listItems, Date.now());
    broadcastWindowBus('listItems');
  }, [listItems]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipNextBroadcastRef.current.workGroups) {
      skipNextBroadcastRef.current.workGroups = false;
      return;
    }
    saveDurableState('workGroups', workGroups, Date.now());
    broadcastWindowBus('workGroups');
  }, [workGroups]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipNextBroadcastRef.current.workGroupBudgetHistory) {
      skipNextBroadcastRef.current.workGroupBudgetHistory = false;
      return;
    }
    saveDurableState('workGroupBudgetHistory', workGroupBudgetHistory, Date.now());
    broadcastWindowBus('workGroupBudgetHistory');
  }, [workGroupBudgetHistory]);

  // PRD v0.3.50 Part A, v0.3.57 Part J & v0.3.63 A-1/A-4/A-7:
  // Always keep latest cross-window sync processor in ref and subscribe unconditionally on mount.
  processWindowBusMessageRef.current = async (msg: WindowBusMessage) => {
    try {
      const winRole = getCurrentWindowRole();
      logDiagnosticEvent(
        'window_sync_rx',
        `win=${winRole} dataset=${msg.dataset} from=${(msg.senderId || '').slice(0, 8)}`
      );

      if (msg.dataset === 'clockSyncRequest') {
        if (isMainAppWindow()) {
          pushClockStateNowRef.current?.(true);
        }
        return;
      }

      const deletedIds = loadTombstones().map(t => t.id);

      if (msg.dataset === 'taskFocusSync' || msg.dataset === 'dailyCardItems' || msg.dataset === 'focusTaskId') {
        const [savedCards, savedFocus] = await Promise.all([
          loadDurableState<DailyCardItem[]>('dailyCardItems'),
          loadDurableState<string | null>('focusTaskId'),
        ]);

        let nextCards = dailyCardItemsRef.current;
        let cardsChanged = false;
        if (savedCards?.value && Array.isArray(savedCards.value)) {
          const activeId = getActiveEditingId('dailyCardItems');
          let local = dailyCardItemsRef.current;
          if (activeId) {
            local = local.map(item =>
              item.id === activeId ? { ...item, updatedAt: Math.max(Number(item.updatedAt) || 0, Date.now()) } : item
            );
          }
          nextCards = mergeCollectionsByUpdatedAt(
            local.filter(c => !isMockCard(c)),
            savedCards.value.filter(c => !isMockCard(c)),
            deletedIds
          );
          cardsChanged = JSON.stringify(nextCards) !== JSON.stringify(dailyCardItemsRef.current);
        }

        const payloadHasFocus = msg.payload && Object.prototype.hasOwnProperty.call(msg.payload, 'focusTaskId');
        const resolvedFocus = payloadHasFocus
          ? (msg.payload.focusTaskId as string | null)
          : (savedFocus?.value !== undefined ? savedFocus.value : focusTaskIdRef.current);
        const focusChanged = resolvedFocus !== focusTaskIdRef.current;

        if (cardsChanged || focusChanged) {
          lastRemoteAppliedTaskFocusSigRef.current = JSON.stringify({
            dailyCardItems: nextCards,
            focusTaskId: resolvedFocus,
          });
        }
        if (cardsChanged) {
          dailyCardItemsRef.current = nextCards;
          setDailyCardItems(nextCards);
        }
        if (focusChanged) {
          focusTaskIdRef.current = resolvedFocus;
          setFocusTaskIdState(resolvedFocus);
          setStorageItemSync('taio_focus_task_id', resolvedFocus);
        }
        if (isMainAppWindow() && msg.payload?.syncClock && !cardsChanged && !focusChanged) {
          pushClockStateNowRef.current?.(true);
        }
      } else if (msg.dataset === 'blocks') {
        const saved = await loadDurableState<TimeBlock[]>('blocks');
        if (saved?.value && Array.isArray(saved.value)) {
          const activeId = getActiveEditingId('blocks');
          skipNextBroadcastRef.current.blocks = true;
          setBlocks(prev => {
            let local = prev;
            if (activeId) {
              local = local.map(b =>
                b.id === activeId ? { ...b, updatedAt: Math.max(Number(b.updatedAt) || 0, Date.now()) } : b
              );
            }
            return mergeCollectionsByUpdatedAt(local, saved.value, deletedIds);
          });
        }
      } else if (msg.dataset === 'goals') {
        const saved = await loadDurableState<Goal[]>('goals');
        if (saved?.value && Array.isArray(saved.value)) {
          const activeId = getActiveEditingId('goals');
          skipNextBroadcastRef.current.goals = true;
          setGoals(prev => {
            let local = prev;
            if (activeId) {
              local = local.map(g =>
                g.id === activeId ? { ...g, updatedAt: Math.max(Number(g.updatedAt) || 0, Date.now()) } : g
              );
            }
            return mergeCollectionsByUpdatedAt(local, saved.value, deletedIds);
          });
        }
      } else if (msg.dataset === 'inbox') {
        const saved = await loadDurableState<InboxItem[]>('inbox');
        if (saved?.value && Array.isArray(saved.value)) {
          skipNextBroadcastRef.current.inbox = true;
          setInbox(prev => mergeCollectionsByUpdatedAt(prev, saved.value, deletedIds));
        }
      } else if (msg.dataset === 'lists') {
        const saved = await loadDurableState<AppList[]>('lists');
        if (saved?.value && Array.isArray(saved.value)) {
          skipNextBroadcastRef.current.lists = true;
          setLists(prev => mergeCollectionsByUpdatedAt(prev, saved.value, deletedIds));
        }
      } else if (msg.dataset === 'listItems') {
        const saved = await loadDurableState<ListItem[]>('listItems');
        if (saved?.value && Array.isArray(saved.value)) {
          skipNextBroadcastRef.current.listItems = true;
          setListItems(prev => mergeCollectionsByUpdatedAt(prev, saved.value, deletedIds));
        }
      } else if (msg.dataset === 'workGroups') {
        const saved = await loadDurableState<WorkGroup[]>('workGroups');
        if (saved?.value && Array.isArray(saved.value)) {
          skipNextBroadcastRef.current.workGroups = true;
          setWorkGroups(saved.value);
        }
      } else if (msg.dataset === 'workGroupBudgetHistory') {
        const [savedHist, savedHours] = await Promise.all([
          loadDurableState<WorkGroupBudgetSnapshot[]>('workGroupBudgetHistory'),
          loadDurableState<number>('weeklyBudgetHours'),
        ]);
        if (savedHist?.value && Array.isArray(savedHist.value)) {
          skipNextBroadcastRef.current.workGroupBudgetHistory = true;
          setWorkGroupBudgetHistory(savedHist.value);
        }
        if (typeof savedHours?.value === 'number' && savedHours.value > 0) {
          setWeeklyBudgetHoursState(savedHours.value);
        }
      } else if (msg.dataset === 'closedDays') {
        const saved = await loadDurableState<ClosedDaysMap>('closedDays');
        if (saved?.value) {
          setClosedDays(prev => ({ ...prev, ...saved.value }));
        }
      }
    } catch {}
  };

  useEffect(() => {
    const unsubscribe = subscribeWindowBus((msg) => {
      if (!isHydratedRef.current) {
        pendingWindowBusQueueRef.current.push(msg);
        logDiagnosticEvent(
          'window_sync_queued',
          `win=${getCurrentWindowRole()} dataset=${msg.dataset} qLen=${pendingWindowBusQueueRef.current.length}`
        );
        return;
      }
      void processWindowBusMessageRef.current?.(msg);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    saveDurableState('interruptions', interruptions, Date.now());
  }, [interruptions]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    saveDurableState('gaps', gaps, Date.now());
  }, [gaps]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    saveDurableState('timeLedger', timeLedger, Date.now());
  }, [timeLedger]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    saveDurableState('backlogCards', backlogCards, Date.now());
  }, [backlogCards]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    saveDurableState('savedPlaces', savedPlaces, Date.now());
  }, [savedPlaces]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    saveDurableState('userProfileDetail', userProfileDetail, Date.now());
  }, [userProfileDetail]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      const norm = normalizePalette(palette);
      document.documentElement.setAttribute('data-palette', norm);
    }
    if (!isHydratedRef.current) return;
    saveDurableState('palette', palette, Date.now());
  }, [palette]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    saveDurableState('themeMode', themeMode, Date.now());
  }, [themeMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const currentHour = new Date().getHours();
    const isDaytime = currentHour >= 6 && currentHour < 18;
    const isDark = themeMode === 'dark' || (themeMode === 'system' && !isDaytime && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', isDark);

    if (themeMode === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = (e: MediaQueryListEvent) => {
        const hour = new Date().getHours();
        const isDay = hour >= 6 && hour < 18;
        const dark = !isDay && e.matches;
        document.documentElement.classList.toggle('dark', dark);
        setSystemDarkTick(t => (t + 1) % 10000);
      };
      mq.addEventListener('change', listener);
      return () => mq.removeEventListener('change', listener);
    }
  }, [themeMode, palette]);

  // PRD v0.3.50 Part B2: Sync preferences to iOS UserDefaults & App Group
  useEffect(() => {
    if (!isHydrated) return;
    syncPreferencesToNative({
      languagePreference: language,
      palette,
      themeMode,
    });

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        syncPreferencesToNative({
          languagePreference: language,
          palette,
          themeMode,
        });
      }
    };

    document.addEventListener('visibilitychange', handleResume);
    return () => document.removeEventListener('visibilitychange', handleResume);
  }, [language, palette, themeMode, isHydrated]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-device-look', deviceLook);
    }
    if (!isHydratedRef.current) return;
    saveDurableState('deviceLook', deviceLook, Date.now());
  }, [deviceLook]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    saveDurableState('dayTemplate', dayTemplate, Date.now());
  }, [dayTemplate]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    saveDurableState('importedDays', importedDays, Date.now());
  }, [importedDays]);

  // B24 v0.3.20: Import & Export `taio-time-export` v1 JSON
  const importTaioData = (rawJson: string, mode: 'merge' | 'replace'): TaioImportSummary | null => {
    const preview = parseAndValidateTaioExport(rawJson);
    if (!preview.isValidFormat || !preview.payload) {
      showToast(preview.errorMessage || 'File dữ liệu không hợp lệ.', undefined, 'error');
      return null;
    }
    return applyImportPayload(preview.payload, mode, false);
  };

  // v0.3.25: shared by file import (B24) and cross-device sync (silent = no toast, no date jump)
  const applyImportPayload = (
    payload: TaioExportV1,
    mode: 'merge' | 'replace',
    silent: boolean
  ): TaioImportSummary => {
    const { nextState, summary } = applyTaioImport(
      payload,
      {
        profile,
        userProfileDetail,
        workGroups,
        weeklyBudgetHours,
        workGroupBudgetHistory,
        goals,
        lists,
        listItems,
        blocks,
        dailyCardItems,
        interruptions,
        backlogCards,
        timeLedger,
        dayTemplate,
        importedDays,
      },
      mode
    );

    const nowTs = Date.now();
    setProfile(nextState.profile);
    setUserProfileDetail(nextState.userProfileDetail);
    if (Array.isArray(nextState.workGroups)) {
      setWorkGroups(nextState.workGroups);
      saveDurableState('workGroups', nextState.workGroups, nowTs);
    }
    if (typeof nextState.weeklyBudgetHours === 'number') {
      setWeeklyBudgetHoursState(nextState.weeklyBudgetHours);
      saveDurableState('weeklyBudgetHours', nextState.weeklyBudgetHours, nowTs);
    }
    if (Array.isArray(nextState.workGroupBudgetHistory)) {
      setWorkGroupBudgetHistory(nextState.workGroupBudgetHistory);
      saveDurableState('workGroupBudgetHistory', nextState.workGroupBudgetHistory, nowTs);
    }
    setGoals(nextState.goals);
    setLists(nextState.lists);
    setListItems(nextState.listItems);
    setBlocks(nextState.blocks);
    setDailyCardItems(nextState.dailyCardItems);
    setInterruptions(nextState.interruptions);
    setBacklogCards(nextState.backlogCards);
    setTimeLedger(nextState.timeLedger);
    setDayTemplate(nextState.dayTemplate);
    setImportedDays(nextState.importedDays);

    if (!silent && nextState.importedDays.length > 0) {
      const sortedDates = nextState.importedDays.map(d => d.date).sort();
      setSelectedCardDate(sortedDates[sortedDates.length - 1]);
    }

    // Immediate durable writes (E5)
    saveDurableState('userProfileDetail', nextState.userProfileDetail, nowTs);
    saveDurableState('goals', nextState.goals, nowTs);
    saveDurableState('lists', nextState.lists, nowTs);
    saveDurableState('listItems', nextState.listItems, nowTs);
    saveDurableState('blocks', nextState.blocks, nowTs);
    saveDurableState('dailyCardItems', nextState.dailyCardItems, nowTs);
    saveDurableState('interruptions', nextState.interruptions, nowTs);
    saveDurableState('backlogCards', nextState.backlogCards, nowTs);
    saveDurableState('timeLedger', nextState.timeLedger, nowTs);
    saveDurableState('dayTemplate', nextState.dayTemplate, nowTs);
    saveDurableState('importedDays', nextState.importedDays, nowTs);

    if (!silent) {
      showToast(
        `Đã nhập dữ liệu (${mode === 'merge' ? 'Gộp' : 'Thay thế'}): thêm +${summary.added}, cập nhật ${summary.updated}, giữ nguyên ${summary.skippedUnchanged}.`
      );
    }

    return summary;
  };

  const generateJsonExportV1 = (): string => {
    const exportedObj = buildTaioExportV1({
      profile,
      userProfileDetail,
      workGroups,
      weeklyBudgetHours,
      workGroupBudgetHistory,
      goals,
      lists,
      listItems,
      blocks,
      dailyCardItems,
      interruptions,
      backlogCards,
      timeLedger,
      dayTemplate,
      importedDays,
    });
    return JSON.stringify(exportedObj, null, 2);
  };

  // v0.3.25 B24: cross-device sync (encrypted snapshots via Supabase), see features/sync
  useSyncLoop(
    {
      getPayload: () => JSON.parse(generateJsonExportV1()) as TaioExportV1,
      applyPayload: (payload, mode) => {
        const summary = applyImportPayload(payload, mode, true);
        if (summary.added + summary.updated > 0) showToast(`Đã đồng bộ từ máy khác: thêm ${summary.added}, cập nhật ${summary.updated}.`);
        return summary;
      },
    },
    [workGroups, weeklyBudgetHours, workGroupBudgetHistory, goals, lists, listItems, blocks, dailyCardItems, interruptions, backlogCards, timeLedger, dayTemplate, importedDays]
  );

  const exportTaioJsonV1 = () => {
    const jsonContent = generateJsonExportV1();
    const todayStr = getDeviceCalendarDate();
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `taio-time-export-${todayStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Đã xuất file JSON (taio-time-export v1).');
  };

  const addGoalWithBackplanning = (goalData: Omit<Goal, 'id' | 'milestones' | 'progressPercent'>) => {
    const goalId = `g-${Date.now()}`;
    const generatedMilestones: Milestone[] = goalData.deadline
      ? generateSuggestedMilestones(goalId, goalData.horizonDays, goalData.deadline)
      : [];

    const newG: Goal = {
      ...goalData,
      id: goalId,
      progressPercent: 0,
      milestones: generatedMilestones,
    };
    setGoals(prev => {
      const next = [...prev, newG];
      saveDurableState('goals', next, Date.now());
      return next;
    });

    // PRD v0.3.54 Part O: Trigger Method Explainer once on first goal with milestones
    if (typeof window !== 'undefined' && generatedMilestones.length > 0) {
      const seen = getStorageItemSync('taio_method_explainer_seen', false);
      if (!seen) {
        setStorageItemSync('taio_method_explainer_seen', true);
        window.dispatchEvent(new CustomEvent('taio:open-method-explainer'));
      }
    }
  };

  // PRD v0.3.54 Part N: Milestone CRUD & Backplanning updates
  const updateMilestone = (goalId: string, milestoneId: string, updates: Partial<Milestone>) => {
    setGoals(prev => {
      const next = prev.map(g => {
        if (g.id !== goalId) return g;
        const nextMilestones = (g.milestones || []).map(m => {
          if (m.id !== milestoneId) return m;
          return { ...m, ...updates, seeded: false };
        });
        return { ...g, milestones: nextMilestones, updatedAt: Date.now() };
      });
      saveDurableState('goals', next, Date.now());
      return next;
    });
  };

  const addMilestone = (goalId: string, name: string, dueDate: string) => {
    setGoals(prev => {
      const next = prev.map(g => {
        if (g.id !== goalId) return g;
        const newM: Milestone = {
          id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          goalId,
          name,
          dueDate,
          status: 'pending',
          seeded: false,
        };
        const nextMilestones = [...(g.milestones || []), newM];
        return { ...g, milestones: nextMilestones, updatedAt: Date.now() };
      });
      saveDurableState('goals', next, Date.now());
      return next;
    });
  };

  const deleteMilestone = (goalId: string, milestoneId: string) => {
    setGoals(prev => {
      const next = prev.map(g => {
        if (g.id !== goalId) return g;
        const nextMilestones = (g.milestones || []).filter(m => m.id !== milestoneId);
        const total = nextMilestones.length;
        const completed = nextMilestones.filter(m => m.status === 'completed' || m.status === 'done').length;
        const progressPercent = total > 0 ? Math.round((completed / total) * 100) : g.progressPercent;
        return { ...g, milestones: nextMilestones, progressPercent, updatedAt: Date.now() };
      });
      saveDurableState('goals', next, Date.now());
      return next;
    });
  };

  const reorderMilestones = (goalId: string, milestones: Milestone[]) => {
    setGoals(prev => {
      const next = prev.map(g => {
        if (g.id !== goalId) return g;
        return { ...g, milestones, updatedAt: Date.now() };
      });
      saveDurableState('goals', next, Date.now());
      return next;
    });
  };

  const toggleMilestoneDone = (goalId: string, milestoneId: string) => {
    setGoals(prev => {
      const next = prev.map(g => {
        if (g.id !== goalId) return g;
        const nextMilestones = (g.milestones || []).map(m => {
          if (m.id !== milestoneId) return m;
          const isDone = m.status === 'completed' || m.status === 'done';
          const newStatus: 'pending' | 'completed' = isDone ? 'pending' : 'completed';
          return { ...m, status: newStatus, seeded: false };
        });
        const total = nextMilestones.length;
        const completed = nextMilestones.filter(m => m.status === 'completed' || m.status === 'done').length;
        const progressPercent = total > 0 ? Math.round((completed / total) * 100) : g.progressPercent;
        return { ...g, milestones: nextMilestones, progressPercent, updatedAt: Date.now() };
      });
      saveDurableState('goals', next, Date.now());
      return next;
    });
  };

  const resetMilestonesToSuggestions = (goalId: string) => {
    setGoals(prev => {
      const next = prev.map(g => {
        if (g.id !== goalId) return g;
        const regenerated = generateSuggestedMilestones(goalId, g.horizonDays || 30, g.deadline);
        return { ...g, milestones: regenerated, updatedAt: Date.now() };
      });
      saveDurableState('goals', next, Date.now());
      return next;
    });
    showToast(i18n.t('goals.milestonesRegenerated', 'Đã dựng lại 3 cột mốc theo gợi ý.'));
  };

  // PRD v0.3.54 Part K: Seeded Profession Onboarding
  const importProfessionSeed = (role: ProfessionRole) => {
    const seedPayload = getSeedData(role);
    applyImportPayload(seedPayload, 'merge', false);
  };

  const clearSeededSampleData = () => {
    const nowTs = Date.now();
    setGoals(prev => {
      const next = prev.filter(g => !g.seeded);
      saveDurableState('goals', next, nowTs);
      return next;
    });
    setBlocks(prev => {
      const next = prev.filter(b => !b.seeded);
      saveDurableState('blocks', next, nowTs);
      return next;
    });
    setDailyCardItems(prev => {
      const next = prev.filter(d => !d.seeded);
      saveDurableState('dailyCardItems', next, nowTs);
      return next;
    });
    setBacklogCards(prev => {
      const next = prev.filter(c => !c.seeded);
      saveDurableState('backlogCards', next, nowTs);
      return next;
    });
    setImportedDays(prev => {
      const next = prev.filter(day => !day.seeded);
      saveDurableState('importedDays', next, nowTs);
      return next;
    });
    showToast(i18n.t('settings.seededDataCleared', 'Đã xoá toàn bộ dữ liệu mẫu.'));
  };

  const hasSeededData = useMemo(() => {
    return goals.some(g => g.seeded) ||
      blocks.some(b => b.seeded) ||
      dailyCardItems.some(d => d.seeded);
  }, [goals, blocks, dailyCardItems]);

  // PRD v0.3.54 Part P: Goal update & custom area names
  const updateGoal = (goalId: string, patch: Partial<Goal>) => {
    setGoals(prev => {
      const next = prev.map(g => {
        if (g.id !== goalId) return g;
        return { ...g, ...patch, updatedAt: Date.now() };
      });
      saveDurableState('goals', next, Date.now());
      return next;
    });
  };

  const [customAreaNames, setCustomAreaNames] = useState<Record<string, string>>(() => {
    if (typeof window === 'undefined') return {};
    const saved = getStorageItemSync<Record<string, string> | null>('taio_custom_area_names', null);
    if (saved && typeof saved === 'object') return saved;
    // Check if existing user (has profile or goals saved before this version)
    const isExistingUser = getStorageItemSync<boolean>('taio_area_names_initialized', false);
    const hasGoalsOrProfile = !!getStorageItemSync('taio_profile', null) || !!getStorageItemSync('taio_durable_goals', null);
    if (!isExistingUser && hasGoalsOrProfile) {
      // Preserve existing names for legacy user as if custom-defined (Acceptance P13)
      const legacy: Record<string, string> = {
        Product: 'Sản phẩm',
        Business: 'Kinh doanh',
        Operations: 'Vận hành',
        Personal: 'Cá nhân',
      };
      setStorageItemSync('taio_custom_area_names', legacy);
      setStorageItemSync('taio_area_names_initialized', true);
      return legacy;
    }
    setStorageItemSync('taio_area_names_initialized', true);
    return {};
  });

  const updateCustomAreaNames = (patch: Record<string, string>) => {
    setCustomAreaNames(prev => {
      const next = { ...prev, ...patch };
      Object.keys(next).forEach(k => {
        if (!next[k] || !next[k].trim()) {
          delete next[k];
        }
      });
      setStorageItemSync('taio_custom_area_names', next);
      return next;
    });
  };

  const resetCustomAreaNames = () => {
    setCustomAreaNames({});
    setStorageItemSync('taio_custom_area_names', {});
  };

  const deleteGoal = (goalId: string) => {
    recordTombstone(goalId);
    setGoals(prev => {
      const next = prev.filter(g => g.id !== goalId);
      saveDurableState('goals', next, Date.now());
      return next;
    });
    showToast(language === 'vi' ? 'Đã xóa mục tiêu.' : 'Goal deleted.');
  };

  const remainingSampleGoals = useMemo(() => {
    const initialGoalIds = new Set(INITIAL_GOALS.map(g => g.id));
    return goals.filter(g => initialGoalIds.has(g.id));
  }, [goals]);

  // Keep latest state in refs for IPC timer listeners without re-binding
  const currentBlockRef = useRef(currentBlock);
  currentBlockRef.current = currentBlock;
  const activeResolutionRef = useRef(activeResolution);
  activeResolutionRef.current = activeResolution;
  const scheduleBlocksRef = useRef(scheduleBlocks);
  scheduleBlocksRef.current = scheduleBlocks;
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;

  // PRD FIX v0.3.28 A2 #7 & C2 & v0.3.43: Electron Mac Quick Note & Timer listener
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bridge = (window as unknown as {
      taioAPI?: {
        onQuickNoteReceived?: (cb: (text: string) => void) => (() => void) | void;
        onTimerAction?: (cb: (action: { type: string; minutes?: number; timerId?: string }) => void) => (() => void) | void;
        onOpenTodayJournal?: (cb: (taskId?: string) => void) => (() => void) | void;
        onClockError?: (cb: (err: { message?: string; stack?: string }) => void) => (() => void) | void;
        updateTimer?: (payload: any) => void;
      };
    }).taioAPI;

    const cleanups: Array<() => void> = [];

    if (bridge?.onQuickNoteReceived) {
      const unsub = bridge.onQuickNoteReceived((text: string) => {
        commitQuickLine(text, getDeviceCalendarDate(), { addDailyCardItem, goals });
        setCelebrationMsg(language === 'vi' ? `✓ Đã ghi nhận: "${text}"` : `✓ Note added: "${text}"`);
      });
      if (typeof unsub === 'function') cleanups.push(unsub);
    }

    if (bridge?.onTimerAction) {
      const unsub = bridge.onTimerAction((action: { type: string; minutes?: number; timerId?: string }) => {
        const todayStr = getDeviceCalendarDate();
        const resolved = activeResolutionRef.current;
        const cur = (resolved?.activeTask && !resolved.isTemplateSuggestion)
          ? resolved.activeTask
          : (currentBlockRef.current && (!currentBlockRef.current.date || currentBlockRef.current.date === todayStr) && currentBlockRef.current.status === 'in_progress'
            ? currentBlockRef.current
            : undefined);
        if (action.type === 'done') {
          if (cur) {
            markTaskDone(cur.id);
          }
        } else if (action.type === 'extend') {
          if (cur) {
            shiftTaskTime(cur.id, action.minutes || 5);
          } else {
            // Do NOT generate duplicate quick focus tasks on extend click!
            showToast?.(language === 'vi' ? 'Chưa có việc đang làm để thêm giờ' : 'No active task to extend');
          }
        } else if (action.type === 'start-quick') {
          // PRD v0.3.57 Part I: ALWAYS start a new quick task, never hijack into shiftTaskTime
          const mins = action.minutes || 15;
          const startStr = getDeviceTimeString();
          const startM = getDeviceTimeMinutes();
          const endStr = minutesToTime((startM + mins) % 1440);

          // If a real task was currently in progress, pause it cleanly as partly_done
          if (cur && !cur.isTemplateBlock && cur.blockKind !== 'ritual') {
            updateScheduleEntry(
              cur.id,
              {
                endTime: startStr,
                status: 'partly_done',
                returnPoint: cur.title,
                timeboxEndOutcome: 'continue_later',
                extra: {
                  ...((cur.extra as Record<string, unknown>) || {}),
                  startedAt: undefined,
                },
              },
              { updateDailyCardItem, setBlocks, dailyCardItems }
            );
          }

          const newItem: DailyCardItem = {
            id: `dc-${Date.now()}`,
            date: todayStr,
            text: language === 'vi' ? 'Việc tập trung nhanh' : 'Quick focus task',
            start: startStr,
            end: endStr,
            status: 'in_progress',
            carryCount: 0,
            origin: 'interruption',
            extra: { startedAt: Date.now(), estimateMins: mins },
          };
          addDailyCardItem(newItem);
          setFocusTaskId(newItem.id);
          showToast?.(language === 'vi' ? `▶ Bắt đầu việc nhanh (${mins}p)` : `▶ Started quick task (${mins}m)`);
        } else if (action.type === 'add-suggested-template' && (action as any).templateId) {
          const tplId = (action as any).templateId as string;
          const tb = blocksRef.current.find(b => b.id === tplId);
          if (tb) {
            const st = clockState(
              scheduleBlocksRef.current,
              dayTemplate,
              new Date(),
              language as 'vi' | 'en',
              focusTaskIdRef.current,
              dailyCardItemsRef.current,
              blocksRef.current
            );
            const sug = st.suggestedTemplateItem;
            const freeStart = sug?.freeStart || getDeviceTimeString();
            const dur = sug?.suggestedDurationMins || tb.estimatedMinutes || defaultTaskDurationMins;
            const added = materializeTemplateBlock({
              templateItem: {
                id: tb.id,
                text: tb.title,
                date: todayStr,
                start: freeStart,
                end: minutesToTime((timeToMinutes(freeStart) + dur) % 1440),
                status: 'open',
                carryCount: 0,
                origin: 'planned',
                isTemplateBlock: true,
              },
              date: todayStr,
              overrideStart: freeStart,
              overrideDurationMins: dur,
              overrideStatus: 'open',
              silentUndo: false,
            });
            showToast?.(language === 'vi' ? `Đã thêm "${added.text}" (${added.start}–${added.end})` : `Added "${added.text}" (${added.start}–${added.end})`);
          }
        } else if (action.type === 'open-journal') {
          setCurrentTab('plan');
        } else if (action.type === 'free-timer-stop') {
          if (action.timerId) {
            setFreeTimers(prev => prev.map(t => t.id === action.timerId ? { ...t, status: 'paused', pausedAt: Date.now() } : t));
          }
        } else if (action.type === 'free-timer-done') {
          if (action.timerId) {
            setFreeTimers(prev => prev.map(t => t.id === action.timerId ? { ...t, status: 'done' } : t));
          }
        }
      });
      if (typeof unsub === 'function') cleanups.push(unsub);
    }

    // PRD v0.3.33 Part I: Open Today's Journal on specific row
    const openJournalBridge = bridge as unknown as { onOpenTodayJournal?: (cb: (taskId?: string) => void) => (() => void) | void };
    if (openJournalBridge?.onOpenTodayJournal) {
      const unsub = openJournalBridge.onOpenTodayJournal((taskId?: string) => {
        setCurrentTab('plan');
        if (taskId) {
          setTimeout(() => {
            const el = document.getElementById(`daily-card-row-${taskId}`) || document.getElementById(`schedule-block-${taskId}`);
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              el.classList.add('ring-2', 'ring-offset-2', 'ring-[var(--taio-brand)]');
              setTimeout(() => {
                el.classList.remove('ring-2', 'ring-offset-2', 'ring-[var(--taio-brand)]');
              }, 3000);
            }
          }, 200);
        }
      });
      if (typeof unsub === 'function') cleanups.push(unsub);
    }

    // v0.3.46 Part A4: Log clock window runtime error to 20-line error journal
    if (bridge?.onClockError) {
      const unsub = bridge.onClockError((err: { message?: string; stack?: string }) => {
        logAppError({
          tab: 'clock-window',
          message: err?.message || 'Clock window runtime error',
          stack: err?.stack || '',
        });
      });
      if (typeof unsub === 'function') cleanups.push(unsub);
    }

    return () => {
      cleanups.forEach(fn => fn());
    };
  }, [addDailyCardItem, goals, language, markTaskDone, shiftTaskTime, setCurrentTab]);

  // PRD FIX v0.3.28 C2, v0.3.33 Part I & v0.3.63 A-2/A-3/A-4/A-7:
  // Single authoritative clock snapshot broadcaster (Main window ONLY) with monotonic seq & full payload replacement.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!isMainAppWindow()) return;
    const bridge = (window as unknown as {
      taioAPI?: {
        updateTimer?: (payload: any) => void;
        onClockSyncNeeded?: (cb: () => void) => (() => void) | void;
      };
    }).taioAPI;
    if (!bridge?.updateTimer) return;

    const pushClockState = (force: boolean = false) => {
      const now = new Date();
      const st = clockState(scheduleBlocks, dayTemplate, now, language as 'vi' | 'en', focusTaskId, dailyCardItems, blocks);
      const targetGoal = st.block ? goals.find(g => g.id === st.block?.goalId) : undefined;
      const targetHours = targetGoal?.size === 'XS' ? 4 : targetGoal?.size === 'S' ? 10 : targetGoal?.size === 'L' ? 100 : targetGoal?.size === 'XL' ? 250 : 40;
      const spentTotalMins = (targetGoal?.actualMinutesTotal || 0);
      const goalHours = Math.floor(spentTotalMins / 60);
      const goalMins = spentTotalMins % 60;
      const normPalette = normalizePalette(palette);
      const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

      // PRD v0.3.48 Part C4: Include all active free timers (up to 3)
      const runningFreeTimers = (freeTimers || [])
        .filter(ft => ft.status === 'running')
        .slice(0, 3)
        .map(ft => {
          const sec = ft.mode === 'stopwatch'
            ? getFreeTimerElapsedSeconds(ft, now.getTime())
            : getFreeTimerRemainingSeconds(ft, now.getTime());
          return {
            id: ft.id,
            title: ft.title,
            timeStr: formatTimerSeconds(sec),
            remainingSeconds: sec,
            isCountDown: ft.mode !== 'stopwatch',
          };
        });

      const baseSnapshot: DesktopTimerPayload = {
        taskId: st.block?.id || null,
        title: st.title,
        subtitle: st.subtitle,
        mode: st.mode,
        startedAt: st.startedAt,
        endsAt: st.endsAt,
        remaining: `${Math.round(st.remainingSeconds / 60)}p`,
        lang: language,
        palette: normPalette,
        theme: isDark ? 'dark' : 'light',
        goalTitle: targetGoal?.name || '',
        goalSize: targetGoal?.size || '',
        goalTargetHours: targetHours,
        goalHours,
        goalMins,
        isCountDown: st.isCountDown,
        freeTimers: runningFreeTimers,
        freeTimer: null,
        suggestionText: st.suggestionText || null,
        suggestionTemplateId: st.suggestionTemplateId || null,
      };

      const sig = JSON.stringify(baseSnapshot);
      if (!force && lastClockPayloadSigRef.current === sig) {
        return;
      }

      timerSeqRef.current += 1;
      const seq = timerSeqRef.current;
      const fullPayload: DesktopTimerPayload = {
        ...baseSnapshot,
        seq,
        computedAt: now.getTime(),
        sourceWindow: getCurrentWindowRole(),
      };

      if (sendDesktopTimerSnapshot(fullPayload)) {
        lastClockPayloadSigRef.current = sig;
        logDiagnosticEvent(
          'clock_push',
          `win=${fullPayload.sourceWindow} seq=${seq} taskId=${fullPayload.taskId ?? 'null'} mode=${fullPayload.mode}`
        );
      }
    };

    pushClockStateNowRef.current = pushClockState;
    pushClockState(false);

    const ticker = setInterval(() => pushClockState(false), 2000);
    const unsubSyncNeeded = typeof bridge.onClockSyncNeeded === 'function'
      ? bridge.onClockSyncNeeded(() => pushClockState(true))
      : undefined;

    return () => {
      clearInterval(ticker);
      if (typeof unsubSyncNeeded === 'function') unsubSyncNeeded();
      if (pushClockStateNowRef.current === pushClockState) {
        pushClockStateNowRef.current = null;
      }
    };
  }, [scheduleBlocks, blocks, dayTemplate, language, goals, freeTimers, focusTaskId, dailyCardItems, palette, themeMode, systemDarkTick, isHydrated]);

  return (
    <AppContext.Provider value={{
      profile,
      setProfile,
      isOnboarded,
      setIsOnboarded,
      currentTab,
      setCurrentTab,
      language,
      setLanguage: handleSetLanguage,
      toneLevel,
      setToneLevel,
      currentUserRole,
      setCurrentUserRole,
      isOffPlan,
      offPlanMinutes,
      toggleOffPlan,
      backToPlan,
      goals,
      setGoals,
      blocks,
      scheduleBlocks,
      setBlocks,
      deadlines,
      interruptions,
      gaps,
      currentBlock,
      activeReturnPoint,
      setActiveReturnPoint,
      timerMinutesRemaining,
      setTimerMinutesRemaining,
      isTimerRunning,
      setIsTimerRunning,
      interruptionModalOpen,
      setInterruptionModalOpen,
      checkInModalOpen,
      setCheckInModalOpen,
      closeDayModalOpen,
      setCloseDayModalOpen,
      socialAuditModalOpen,
      setSocialAuditModalOpen,
      bedtimePopoverOpen,
      setBedtimePopoverOpen,
      checkInBlock,
      setCheckInBlock,
      handleInterruptionSubmit,
      handleCheckInAnswer,
      handleLabelGap,
      handleCloseDay,
      addNewBlock,
      addGoalWithBackplanning,
      updateGoal,
      deleteGoal,
      customAreaNames,
      updateCustomAreaNames,
      resetCustomAreaNames,
      remainingSampleGoals,
      dayCloseConfig,
      setDayCloseConfig,
      dayCloseOverrides,
      setDayCloseOverrides,
      snoozeBlock,
      dayClosed,
      closedDays,
      markDayClosed,
      skipDayClose,
      isDayClosed: (d: string) => checkIsDayClosed(closedDays, d),
      focusTaskId,
      setFocusTaskId,
      defaultTaskDurationMins,
      setDefaultTaskDurationMins,
      overtimeBannerBlock,
      dismissOvertimeBanner,
      openFullCheckInForBlock,
      checkInTriggerSource,
      closeDayTargetDate,
      openCloseDayModalForDate,
      pendingDayCloseReminders,
      setPendingDayCloseReminders,
      celebrationMsg,
      setCelebrationMsg,
      toastMsg,
      toastType,
      toastUndoAction,
      toastActionLabel,
      showToast,
      dismissToast,
      notifications,
      setNotifications,
      markAllNotificationsRead,
      triggerNotificationAction,
      resetAllUserData,
      hasServerBackupToRestore,
      resolveServerBackupChoice,
      drilldown,
      openDrilldown,
      closeDrilldown,
      markTaskDone,
      shiftTaskTime,
      dropTask,
      actionNudge,
      acceptActionNudge,
      dismissActionNudge,
      habitCards,
      experiments,
      handleHabitAction,
      keepExperiment,
      moveTaskQuadrant,
      aiSuggestions,
      handleSuggestionAction,
      deviceLook,
      setDeviceLook,
      themeMode,
      setThemeMode,
      palette,
      setPalette,
      currentPaletteColors,
      settingsModalOpen,
      setSettingsModalOpen,
      inbox,
      inboxModalOpen,
      setInboxModalOpen,
      addInboxItem,
      updateInboxItem,
      processInboxItem,
      timeLedger,
      setTimeLedger,
      methodLibraryOpen,
      setMethodLibraryOpen,
      methodConcepts,
      activeCoachCard,
      dismissCoachCard,
      triggerCoachCard,
      dailyCardItems,
      selectedCardDate,
      setSelectedCardDate,
      addDailyCardItem,
      toggleDailyCardItem,
      updateDailyCardItem,
      removeDailyCardItem,
      carryOverItem,
      moveDailyCardItemsToDate,
      materializeTemplateBlock,
      mergeDuplicateCards,
      purgeAllRemainingMockData,
      scheduledEvents,
      addScheduledEvent,
      updateScheduledEvent,
      deleteScheduledEvent,
      addOccurrenceException,
      exportModalOpen,
      setExportModalOpen,
      shareToken,
      rotateShareToken,
      generateMarkdownSnapshot,
      generateJsonExportV1,
      exportTaioJsonV1,
      importTaioData,
      dayTemplate,
      importedDays,
      importProfessionSeed,
      clearSeededSampleData,
      hasSeededData,
      updateMilestone,
      addMilestone,
      deleteMilestone,
      reorderMilestones,
      toggleMilestoneDone,
      resetMilestonesToSuggestions,
      lists,
      listItems,
      activeListId,
      setActiveListId,
      isListsModalOpen,
      setIsListsModalOpen,
      createList,
      archiveList,
      togglePinList,
      addListItem,
      toggleListItemCheck,
      updateListItem,
      archiveListItem,
      sendListItemToToday,
      workGroups,
      setWorkGroups,
      weeklyBudgetHours,
      setWeeklyBudgetHours,
      workGroupBudgetHistory,
      updateWorkGroupPercent,
      updateWorkGroupMeta,
      applyWorkGroupPreset,
      addCustomWorkGroup,
      archiveWorkGroup,
      recordWorkGroupBudgetSnapshot,
      swipePriorityGroupId,
      setSwipePriorityGroupId,
      moveDailyCardItemToIdeaList,
      userProfileDetail,
      setUserProfileDetail,
      updateUserProfileDetail,
      communityConfig,
      isProfileModalOpen,
      setIsProfileModalOpen,
      screenDwells,
      recordScreenDwell,
      backlogCards,
      isSwipeModalOpen,
      setIsSwipeModalOpen,
      handleSwipeAction,
      isNativePlatform,
      nativePlatformName,
      reminderQuestions,
      isQuestionsModalOpen,
      setIsQuestionsModalOpen,
      activeQuestion,
      setActiveQuestion,
      triggerReminderQuestion,
      isActiveCaptureOpen,
      setIsActiveCaptureOpen,
      savedPlaces,
      passiveSuggestions,
      acceptPassiveSuggestion,
      ignorePassiveSuggestion,
      backfillTime,
      savePlace,
      deletePlace,
      togglePlaceLocation,
      alarmSettings,
      setAlarmSettings,
      activeAlarmState,
      dismissAlarm,
      snoozeAlarm,
      freeTimers,
      addFreeTimer,
      togglePauseFreeTimer,
      addFreeTimerSeconds,
      finishFreeTimer,
      deleteFreeTimer,
      restartFreeTimer,
    }}>
      {children}
      <AlarmScreen
        alarmState={activeAlarmState}
        alarmSettings={alarmSettings}
        onDismiss={dismissAlarm}
        onSnooze={snoozeAlarm}
        onUpdateSettings={patch => setAlarmSettings({ ...alarmSettings, ...patch })}
        onOpenSettings={() => setIsProfileModalOpen(true)}
      />
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
