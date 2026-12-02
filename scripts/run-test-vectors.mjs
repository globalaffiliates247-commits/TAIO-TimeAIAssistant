// TAIO Time Domain — Golden Test Vector Runner (PRD v0.3.38 Part F2.5)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { validateWorkNode, rollUpNodeMinutes } from '../src/domain/workNode.ts';
import { computeEvmPacing, computeEstimationEfficiency, extractTaskActualMinutes } from '../src/domain/goalLedger.ts';
import { matchLinesWithStableIds } from '../src/features/sticky/model/lineMatcher.ts';
import { hasStickyChanged } from '../src/features/sticky/model/stickyStore.ts';
import { updateScheduleEntry } from '../src/features/tasks/scheduleWrite.ts';
import { buildTodaySchedule } from '../src/features/tasks/todaySchedule.ts';
import { computeBlockStatus, getDeviceCalendarDate } from '../src/core/clock/index.ts';
import { expandOccurrences } from '../src/domain/events/index.ts';
import { defaultLunarProvider } from '../src/domain/lunar/index.ts';
import { newFreeSticky, updateSticky, closeSticky, getStickyNotesForExport } from '../src/features/sticky/model/stickyStore.ts';
import { computeRingArc } from '../src/domain/clockRing.ts';
import { clockState } from '../src/features/clock/model/clockState.ts';
import { mergeCollectionsByUpdatedAt } from '../src/core/storage/durableStorage.ts';
import { normalizeSpokenVi } from '../src/features/intake/normalizeSpokenVi.ts';
import { normalizeSpokenEn } from '../src/features/intake/normalizeSpokenEn.ts';
import { normalizeGoalVoice } from '../src/features/intake/normalizeGoalVoice.ts';
import { intakeTask } from '../src/features/intake/intakeTask.ts';
import { coalesceAppUsageRecords } from '../src/features/app-usage/coalesce.ts';
import { materializeTemplateAsDailyCard, applyTemplateReplacementToBlocks } from '../src/features/tasks/model/templateDetach.ts';
import { resolveActiveTask } from '../src/features/clock/model/resolveActiveTask.ts';
import { evaluateStartTaskStep } from '../src/features/tasks/model/startTaskDecision.ts';
import { evaluateDayClosePromptAction } from '../src/features/dayclose/model/dayCloseDecision.ts';
import { findDayToClose } from '../src/features/dayclose/model/dayToClose.ts';
import { markDayClosed, isDayClosed, isDayHandled, getDayCloseStatus } from '../src/features/dayclose/model/closedDays.ts';
import { evaluateElapsedTasks, evaluateManualPastTask } from '../src/features/tasks/model/autoElapsed.ts';
import { findRecentDuplicateCard, findDuplicateCardGroups, buildMergedDuplicatePatch } from '../src/features/tasks/model/dedupTasks.ts';
import { computeTemplateSuggestionsForDate, computeGapsWithSuggestions, findCurrentTemplateSuggestion } from '../src/features/tasks/model/templateSuggestions.ts';
import { isMockCard, detectRemainingMockData } from '../src/features/data-transfer/model/mockCleanup.ts';
import { applySequencedTimerPacket } from '../src/core/clock/desktopBridge.ts';
import {
  createWorkGroupsFromPreset,
  updateGroupTargetPercent,
  buildBudgetSnapshot,
  resolveBudgetForDate,
  resolveItemGroup,
  suggestWorkGroup,
  budgetVsActual,
  computeFourWeekGroupTrend,
} from '../src/features/workgroups/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const testVectorPath = path.resolve(__dirname, '../docs/test-vectors/workNode/workNode.test.json');
if (!fs.existsSync(testVectorPath)) {
  console.log('[test-vectors] Skipping: workNode.test.json not found');
  process.exit(0);
}

const suite = JSON.parse(fs.readFileSync(testVectorPath, 'utf8'));
let passed = 0;
let failed = 0;

for (const tc of suite.testCases) {
  if (tc.name.startsWith('validateWorkNode')) {
    const res = validateWorkNode(tc.input);
    if (res.valid === tc.expected.valid && res.errors.length === tc.expected.errorsCount) {
      passed++;
    } else {
      console.error(`[FAIL] ${tc.name}: expected ${JSON.stringify(tc.expected)}, got ${JSON.stringify(res)}`);
      failed++;
    }
  } else if (tc.name.startsWith('rollUpNodeMinutes')) {
    const allNodes = [tc.parentGoal, tc.childProject, tc.childMilestone];
    const mTotal = rollUpNodeMinutes(tc.childMilestone.id, allNodes, tc.taskMinutesMap);
    const pTotal = rollUpNodeMinutes(tc.childProject.id, allNodes, tc.taskMinutesMap);
    const gTotal = rollUpNodeMinutes(tc.parentGoal.id, allNodes, tc.taskMinutesMap);

    if (
      mTotal === tc.expected.milestoneTotal &&
      pTotal === tc.expected.projectTotal &&
      gTotal === tc.expected.goalTotal
    ) {
      passed++;
    } else {
      console.error(`[FAIL] ${tc.name}: got m=${mTotal}, p=${pTotal}, g=${gTotal}, expected ${JSON.stringify(tc.expected)}`);
      failed++;
    }
  }
}

// 2. Goal Ledger test vectors
const goalLedgerPath = path.resolve(__dirname, '../docs/test-vectors/goalLedger/goalLedger.test.json');
if (fs.existsSync(goalLedgerPath)) {
  const glSuite = JSON.parse(fs.readFileSync(goalLedgerPath, 'utf8'));
  for (const tc of glSuite.testCases) {
    if (tc.name.startsWith('B4.2')) {
      const res = computeEvmPacing(
        tc.input.startDate,
        tc.input.deadlineDate,
        tc.input.plannedHours,
        tc.input.actualHours,
        tc.input.progressPercent,
        new Date(tc.input.asOfDate)
      );
      if (
        res.shouldBeAtPercent === tc.expected.shouldBeAtPercent &&
        res.paceStatus === tc.expected.paceStatus &&
        res.paceLabel === tc.expected.paceLabel
      ) {
        passed++;
      } else {
        console.error(`[FAIL] ${tc.name}: expected ${JSON.stringify(tc.expected)}, got ${JSON.stringify(res)}`);
        failed++;
      }
    } else if (tc.name.startsWith('B4.3')) {
      const res = computeEstimationEfficiency(tc.input.doneTasks);
      if (
        res.efficiencyPercent === tc.expected.efficiencyPercent &&
        res.label === tc.expected.label
      ) {
        passed++;
      } else {
        console.error(`[FAIL] ${tc.name}: expected ${JSON.stringify(tc.expected)}, got ${JSON.stringify(res)}`);
        failed++;
      }
    } else if (tc.name.startsWith('B4.4')) {
      const res = extractTaskActualMinutes(tc.input.task);
      if (res.minutes === tc.expected.minutes && res.isEstimated === tc.expected.isEstimated) {
        passed++;
      } else {
        console.error(`[FAIL] ${tc.name}: expected ${JSON.stringify(tc.expected)}, got ${JSON.stringify(res)}`);
        failed++;
      }
    }
  }
}

// 3. PRD v0.3.39 Part E Tests: Sticky Line Matching & Store Loop Protection
{
  const oldLines = [
    { id: 'l-1', text: '10:00 Họp nhóm 30p', done: false },
    { id: 'l-2', text: '11:00 Viết kịch bản 60p', done: false },
  ];
  // Test E.1: Inserting blank line at top preserves line IDs and task association
  const insertedTop = matchLinesWithStableIds(['', '10:00 Họp nhóm 30p', '11:00 Viết kịch bản 60p'], oldLines);
  if (insertedTop.length === 3 && insertedTop[1].id === 'l-1' && insertedTop[2].id === 'l-2') {
    passed++;
  } else {
    console.error(`[FAIL] Part E.1 matchLinesWithStableIds top insert mismatch:`, insertedTop);
    failed++;
  }

  // Test E.2: Editing line text preserves id
  const editedText = matchLinesWithStableIds(['10:00 Họp nhóm 45p', '11:00 Viết kịch bản 60p'], oldLines);
  if (editedText.length === 2 && editedText[1].id === 'l-2' && editedText[0].id === 'l-1') {
    passed++;
  } else {
    console.error(`[FAIL] Part E.2 matchLinesWithStableIds text edit mismatch:`, editedText);
    failed++;
  }

  // Test E.3: hasStickyChanged returns false for identical content
  const mockNote = {
    id: 'note-1',
    kind: 'free',
    color: 'pink',
    title: 'Ghi chú',
    content: 'hello',
    lines: [{ id: 'l-1', text: 'hello', done: false }],
    scheduledMap: { 'l-1': 'task-1' },
    pinned: false,
    collapsed: false,
    open: true,
    lastOpen: true,
    updatedAt: 1000,
  };
  const noChange = hasStickyChanged(mockNote, {
    content: 'hello',
    lines: [{ id: 'l-1', text: 'hello', done: false }],
    scheduledMap: { 'l-1': 'task-1' },
    title: 'Ghi chú',
  });
  if (noChange === false) {
    passed++;
  } else {
    console.error(`[FAIL] Part E.3 hasStickyChanged should be false when data unchanged`);
    failed++;
  }

  // Test E.4: hasStickyChanged returns true when content changed
  const realChange = hasStickyChanged(mockNote, {
    content: 'hello world',
  });
  if (realChange === true) {
    passed++;
  } else {
    console.error(`[FAIL] Part E.4 hasStickyChanged should be true when data changed`);
    failed++;
  }
}

// 4. PRD v0.3.40 Part A Tests: Schedule Write Gateway & Template Invariance
{
  const today = getDeviceCalendarDate();
  const tomDate = new Date();
  tomDate.setDate(tomDate.getDate() + 1);
  const tomorrow = getDeviceCalendarDate(tomDate);

  // Test A.1: Stopping a card task sets end time and status 'left' without error
  let dailyCardItems = [
    { id: 'dc-1', date: today, text: 'TAIO MKT', start: '17:20', end: '18:30', status: 'open' },
  ];
  const updateDailyCardItem = (id, patch) => {
    dailyCardItems = dailyCardItems.map(it => it.id === id ? { ...it, ...patch } : it);
  };
  let blocks = [
    {
      id: 'tb-dinner',
      title: 'Ăn tối, thời gian cá nhân',
      startTime: '18:00',
      endTime: '22:00',
      type: 'personal',
      status: 'planned',
      isTemplateBlock: true,
      blockKind: 'routine',
    },
  ];
  const setBlocks = fn => {
    blocks = typeof fn === 'function' ? fn(blocks) : fn;
  };

  updateScheduleEntry('dc-1', { status: 'partly_done', endTime: '17:35', nextStep: 'Review clip' }, {
    updateDailyCardItem,
    setBlocks,
    dailyCardItems,
  });

  const stoppedCard = dailyCardItems.find(i => i.id === 'dc-1');
  const todaySched1 = buildTodaySchedule(blocks, dailyCardItems, today);
  const cardBlock = todaySched1.find(b => b.id === 'dc-1');

  if (stoppedCard && stoppedCard.status === 'left' && stoppedCard.end === '17:35' && cardBlock && cardBlock.status === 'partly_done') {
    passed++;
  } else {
    console.error(`[FAIL] Part A.1 Stop card task failed:`, { stoppedCard, cardBlock });
    failed++;
  }

  // Test A.2: Stopping a fixed template block must NOT mutate root template block in `blocks`
  updateScheduleEntry('tb-dinner', { status: 'partly_done', endTime: '18:45', timeboxEndOutcome: 'continue_later' }, {
    updateDailyCardItem,
    setBlocks,
    dailyCardItems,
  });

  const rootBlock = blocks.find(b => b.id === 'tb-dinner');
  const todaySched2 = buildTodaySchedule(blocks, dailyCardItems, today);

  // PRD v0.3.62: Template blocks stay out of real task schedule (appear only as gap suggestions)
  const rootUnchanged = rootBlock.startTime === '18:00' && rootBlock.endTime === '22:00' && rootBlock.status === 'planned';
  const excludedFromRealSchedule = !todaySched2.some(b => b.id === 'tb-dinner');

  if (rootUnchanged && excludedFromRealSchedule) {
    passed++;
  } else {
    console.error(`[FAIL] Part A.2 Template invariance failed: rootUnchanged=${rootUnchanged}, excludedFromRealSchedule=${excludedFromRealSchedule}`, { rootBlock });
    failed++;
  }

  // Test A.3: Tomorrow suggestions from template blocks keep original 18:00–22:00
  const tomorrowSuggestions = computeTemplateSuggestionsForDate({
    date: tomorrow,
    realItems: [],
    templateBlocks: blocks,
  });
  const tomorrowDinner = tomorrowSuggestions.find(s => s.id === 'tb-dinner');
  if (tomorrowDinner && tomorrowDinner.freeStart === '18:00' && tomorrowDinner.freeEnd === '22:00') {
    passed++;
  } else {
    console.error(`[FAIL] Part A.3 Tomorrow suggestion mutated:`, tomorrowDinner);
    failed++;
  }
}

// 5. PRD v0.3.43 Part E2.7: Sticky Note Persistence Across Close/Reopen
{
  const testNoteId = newFreeSticky('pink');
  const sampleText = 'Dòng 1: Gặp đối tác\nDòng 2: Chuẩn bị slide\nDòng 3: Gửi báo cáo';
  updateSticky(testNoteId, { content: sampleText });

  // Close note
  closeSticky(testNoteId);
  let notes = getStickyNotesForExport();
  let closedNote = notes.find(n => n.id === testNoteId);

  if (closedNote && closedNote.open === false && closedNote.content === sampleText) {
    passed++;
  } else {
    console.error(`[FAIL] Part E2.7 Sticky close failed to preserve content:`, closedNote);
    failed++;
  }

  // Reopen note
  updateSticky(testNoteId, { open: true });
  notes = getStickyNotesForExport();
  let reopenedNote = notes.find(n => n.id === testNoteId);

  if (reopenedNote && reopenedNote.open === true && reopenedNote.content === sampleText) {
    passed++;
  } else {
    console.error(`[FAIL] Part E2.7 Sticky reopen failed to restore content:`, reopenedNote);
    failed++;
  }
}

// 6. PRD v0.3.43 Part A2: Pure Occurrence Engine (expandOccurrences)
{
  // Test A2.1: Annual solar recurring event
  const annualBday = {
    id: 'evt-bday',
    title: 'Sinh nhật bạn',
    startDate: '2025-05-15',
    allDay: true,
    recurrence: {
      freq: 'yearly',
      interval: 1,
    },
    source: 'taio',
    createdAt: 1000,
    updatedAt: 1000,
  };
  const bdayOccs = expandOccurrences([annualBday], '2025-01-01', '2027-12-31');
  const bdayDates = bdayOccs.map(o => o.date);
  if (
    bdayOccs.length === 3 &&
    bdayDates[0] === '2025-05-15' &&
    bdayDates[1] === '2026-05-15' &&
    bdayDates[2] === '2027-05-15'
  ) {
    passed++;
  } else {
    console.error(`[FAIL] Part A2.1 Annual recurrence mismatch:`, bdayDates);
    failed++;
  }

  // Test A2.2: Weekly event with count limit
  const weeklySync = {
    id: 'evt-weekly',
    title: 'Họp tuần',
    startDate: '2025-06-02', // Monday
    start: '10:00',
    end: '11:00',
    recurrence: {
      freq: 'weekly',
      interval: 1,
      count: 4,
    },
    source: 'taio',
    createdAt: 1000,
    updatedAt: 1000,
  };
  const weeklyOccs = expandOccurrences([weeklySync], '2025-06-01', '2025-08-31');
  if (weeklyOccs.length === 4 && weeklyOccs[3].date === '2025-06-23') {
    passed++;
  } else {
    console.error(`[FAIL] Part A2.2 Weekly count limit mismatch:`, weeklyOccs);
    failed++;
  }

  // Test A2.3: Single event with exception override (skip & custom time)
  const singleEvt = {
    id: 'evt-single',
    title: 'Gặp khách',
    startDate: '2025-07-10',
    start: '14:00',
    end: '15:00',
    exceptions: {
      '2025-07-10': { start: '15:30', end: '16:30' },
    },
    source: 'taio',
    createdAt: 1000,
    updatedAt: 1000,
  };
  const singleOccs = expandOccurrences([singleEvt], '2025-07-01', '2025-07-31');
  if (singleOccs.length === 1 && singleOccs[0].start === '15:30' && singleOccs[0].isException === true) {
    passed++;
  } else {
    console.error(`[FAIL] Part A2.3 Exception override mismatch:`, singleOccs);
    failed++;
  }
}

// 7. PRD v0.3.43 Part C: Vietnamese Lunar Calendar Algorithm & Recurrence
{
  // Test C.1: Solar to Lunar for Tết 2025 (2025-01-29 -> 1/1 Ất Tỵ)
  const lunar2025 = defaultLunarProvider.toLunar({ day: 29, month: 1, year: 2025 });
  if (lunar2025 && lunar2025.day === 1 && lunar2025.month === 1 && lunar2025.year === 2025) {
    passed++;
  } else {
    console.error(`[FAIL] Part C.1 Tết 2025 Solar->Lunar mismatch:`, lunar2025);
    failed++;
  }

  // Test C.2: Lunar to Solar for Tết 2026 (1/1 Bính Ngọ -> 2026-02-17)
  const solar2026 = defaultLunarProvider.toSolar({ day: 1, month: 1, year: 2026 }, 2026);
  if (solar2026 && solar2026.day === 17 && solar2026.month === 2 && solar2026.year === 2026) {
    passed++;
  } else {
    console.error(`[FAIL] Part C.2 Tết 2026 Lunar->Solar mismatch:`, solar2026);
    failed++;
  }

  // Test C.3: Lunar recurring event expansion across 3 years
  const tetEvt = {
    id: 'evt-tet',
    title: 'Tết Nguyên Đán',
    startDate: '2025-01-29',
    allDay: true,
    recurrence: {
      freq: 'yearly',
      interval: 1,
      calendar: 'lunar',
    },
    source: 'taio',
    createdAt: 1000,
    updatedAt: 1000,
  };
  const tetOccs = expandOccurrences([tetEvt], '2025-01-01', '2027-12-31', defaultLunarProvider);
  const tetDates = tetOccs.map(o => o.date);
  if (
    tetOccs.length === 3 &&
    tetDates[0] === '2025-01-29' &&
    tetDates[1] === '2026-02-17' &&
    tetDates[2] === '2027-02-06'
  ) {
    passed++;
  } else {
    console.error(`[FAIL] Part C.3 Lunar recurring occurrence mismatch:`, tetDates);
    failed++;
  }

  // Test C.4: Day 30 clamp rule (C1.4): for 29-day month (e.g. Month 2/2025), day 30 clamps safely to 29
  const d29 = defaultLunarProvider.toSolar({ day: 29, month: 2, year: 2025 }, 2025);
  const d30 = defaultLunarProvider.toSolar({ day: 30, month: 2, year: 2025 }, 2025);
  if (d29 && d30 && d29.day === 28 && d29.month === 3 && d30.day === d29.day && d30.month === d29.month) {
    passed++;
  } else {
    console.error(`[FAIL] Part C.4 Day 30 clamp mismatch:`, { d29, d30 });
    failed++;
  }
}

// 6. Clock Window Controller test vectors (PRD v0.3.46 Part A6 & v0.3.54 Part A)
const clockJsPath = path.resolve(__dirname, '../desktop/windows/clock/script.js');
if (fs.existsSync(clockJsPath)) {
  const clockCode = fs.readFileSync(clockJsPath, 'utf8');
  const modesToTest = [undefined, 'remaining', 'elapsed', 'goal', 'corrupted_state_!#$'];

  for (const mode of modesToTest) {
    try {
      const store = {};
      if (mode !== undefined) {
        store['taio_clock_three_view_mode'] = mode;
      }

      const elements = {};
      function getEl(id) {
        if (!elements[id]) {
          elements[id] = {
            id,
            style: {},
            classList: { toggle: () => {}, add: () => {}, remove: () => {} },
            innerText: '',
            addEventListener: () => {}
          };
        }
        return elements[id];
      }

      const mockDocument = {
        getElementById: (id) => getEl(id),
        documentElement: { clientWidth: 260, clientHeight: 140 }
      };

      const mockWindow = {
        addEventListener: () => {},
        innerWidth: 260,
        innerHeight: 140,
        updateUI: null,
        close: () => {},
        taioAPI: {
          onSyncTimer: () => {},
          getTimerData: () => Promise.resolve(null),
          notifyClockReady: () => {},
          sendTimerAction: () => {},
          sendClockError: () => {}
        }
      };

      const mockLocalStorage = {
        getItem: (k) => store[k] || null,
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; }
      };

      const sandbox = {
        window: mockWindow,
        document: mockDocument,
        localStorage: mockLocalStorage,
        setInterval: () => {},
        console: { ...console, error: () => {} },
        Date,
        Math
      };

      vm.createContext(sandbox);
      vm.runInContext(clockCode, sandbox);

      if (typeof mockWindow.updateUI !== 'function') {
        throw new Error(`window.updateUI was not created for mode: ${mode}`);
      }

      // Test active task update
      const endsAt = Date.now() + 52 * 60 * 1000;
      const startedAt = Date.now() - 8 * 60 * 1000;
      mockWindow.updateUI({
        title: 'Khoá học Claude',
        subtitle: 'Học AI',
        mode: 'task',
        endsAt,
        startedAt,
        goalHours: 2,
        goalMins: 15,
        goalTitle: 'Khóa học Claude',
        goalTargetHours: 40
      });

      const barTitle = getEl('barTitle').innerText;
      const barDigits = getEl('barDigits').innerText;
      if (barTitle === 'Khoá học Claude' && barDigits.length > 0) {
        passed++;
      } else {
        console.error(`[FAIL] Clock test for mode ${mode}: barTitle=${barTitle}, barDigits=${barDigits}`);
        failed++;
      }
    } catch (err) {
      console.error(`[FAIL] Clock test crashed for mode ${mode}:`, err);
      failed++;
    }
  }
}

// 10. Clock Ring & Bar Geometry test vectors (PRD v0.3.47 Part C)
const ringCirc = 100;
const ringTests = [
  { e: 0, remDash: 100, remOffset: 0, elapDash: 0, elapOffset: 0, isOverrun: false },
  { e: 0.25, remDash: 75, remOffset: -25, elapDash: 25, elapOffset: 0, isOverrun: false },
  { e: 0.5, remDash: 50, remOffset: -50, elapDash: 50, elapOffset: 0, isOverrun: false },
  { e: 1.0, remDash: 0, remOffset: -100, elapDash: 100, elapOffset: 0, isOverrun: false },
  { e: 0.8, remDash: 100, remOffset: 0, elapDash: 100, elapOffset: 0, isOverrun: true },
];

for (const rt of ringTests) {
  const rem = computeRingArc('remaining', rt.e, ringCirc, rt.isOverrun);
  const elap = computeRingArc('elapsed', rt.e, ringCirc, rt.isOverrun);

  if (
    rem.dashLength === rt.remDash &&
    rem.dashOffset === rt.remOffset &&
    elap.dashLength === rt.elapDash &&
    elap.dashOffset === rt.elapOffset
  ) {
    passed++;
  } else {
    console.error(`[FAIL] Ring test for e=${rt.e}, overrun=${rt.isOverrun}: got rem=(${rem.dashLength}, ${rem.dashOffset}), elap=(${elap.dashLength}, ${elap.dashOffset})`);
    failed++;
  }
}

// 11. Gap Time Stability & StartedAt Non-Reset Test Vector (PRD v0.3.48 Part A4)
{
  const testBlocks = [
    {
      id: 'block-prev',
      title: 'Khối sâu 1',
      startTime: '09:00',
      endTime: '10:00',
      status: 'completed',
    },
    {
      id: 'block-next',
      title: 'Khối sâu 2',
      startTime: '10:30',
      endTime: '11:30',
      status: 'planned',
    },
  ];

  // At T1 = 10:01:00 (1 minute after previous block ended at 10:00)
  const t1Date = new Date();
  t1Date.setHours(10, 1, 0, 0);
  const state1 = clockState(testBlocks, [], t1Date);

  const tPrevEnd = new Date(t1Date);
  tPrevEnd.setHours(10, 0, 0, 0);
  const expectedStartMs = tPrevEnd.getTime();
  const elapsedSec1 = Math.floor((t1Date.getTime() - state1.startedAt) / 1000);

  // At T2 = 10:01:02 (2 seconds later, mimicking the 2000ms syncTimer pulse)
  const t2Date = new Date();
  t2Date.setHours(10, 1, 2, 0);
  const state2 = clockState(testBlocks, [], t2Date);
  const elapsedSec2 = Math.floor((t2Date.getTime() - state2.startedAt) / 1000);

  if (
    state1.mode === 'gap' &&
    state2.mode === 'gap' &&
    state1.startedAt === expectedStartMs &&
    state2.startedAt === expectedStartMs &&
    state1.startedAt === state2.startedAt &&
    elapsedSec1 === 60 &&
    elapsedSec2 === 62
  ) {
    passed++;
  } else {
    console.error(`[FAIL] Gap clockState test A4: 
      mode1=${state1.mode}, mode2=${state2.mode},
      startedAt1=${state1.startedAt}, startedAt2=${state2.startedAt}, expectedStartMs=${expectedStartMs},
      elapsedSec1=${elapsedSec1} (expected 60), elapsedSec2=${elapsedSec2} (expected 62)`);
    failed++;
  }
}

// PRD v0.3.50 Part A: Test vectors for mergeCollectionsByUpdatedAt with tombstones
{
  const localItems = [
    { id: 'item-1', title: 'Gọi anh Minh', updatedAt: 1000 },
    { id: 'item-2', title: 'Soạn báo cáo (bản cũ)', updatedAt: 1200 },
    { id: 'item-3', title: 'Chỉ có ở cửa sổ A', updatedAt: 1500 },
  ];

  const remoteItems = [
    { id: 'item-1', title: 'Gọi anh Minh (vẫn thế)', updatedAt: 900 },
    { id: 'item-2', title: 'Soạn báo cáo (đã sửa ở cửa sổ B)', updatedAt: 1800 },
    { id: 'item-4', title: 'Mua vé (mới ở cửa sổ B)', updatedAt: 1600 },
    { id: 'item-5', title: 'Mục đã bị xoá nhưng còn sót', updatedAt: 2000 },
  ];

  const deletedIds = ['item-5']; // Tombstone

  const merged = mergeCollectionsByUpdatedAt(localItems, remoteItems, deletedIds);

  const item1 = merged.find(i => i.id === 'item-1');
  const item2 = merged.find(i => i.id === 'item-2');
  const item3 = merged.find(i => i.id === 'item-3');
  const item4 = merged.find(i => i.id === 'item-4');
  const item5 = merged.find(i => i.id === 'item-5');

  if (
    item1?.title === 'Gọi anh Minh' &&
    item2?.title === 'Soạn báo cáo (đã sửa ở cửa sổ B)' &&
    item3?.title === 'Chỉ có ở cửa sổ A' &&
    item4?.title === 'Mua vé (mới ở cửa sổ B)' &&
    item5 === undefined &&
    merged.length === 4
  ) {
    passed++;
  } else {
    console.error(`[FAIL] mergeCollectionsByUpdatedAt test failed: ${JSON.stringify(merged)}`);
    failed++;
  }
}

// PRD v0.3.50 Part F3: Quote parity test between Vietnamese and English
{
  const viQuotes = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../src/features/motivation/model/defaultQuotes.vi.json'), 'utf8'));
  const enQuotes = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../src/features/motivation/model/defaultQuotes.en.json'), 'utf8'));

  const enQuoteKeys = new Set(enQuotes.map(q => q.quoteKey).filter(Boolean));
  const missingKeys = [];

  for (const q of viQuotes) {
    if (q.quoteKey && !enQuoteKeys.has(q.quoteKey)) {
      missingKeys.push(q.quoteKey);
    }
  }

  if (missingKeys.length === 0 && viQuotes.length === enQuotes.length) {
    passed++;
  } else {
    console.error(`[FAIL] Part F3 Quote parity test: missing in EN: ${missingKeys.join(', ')} (VI: ${viQuotes.length}, EN: ${enQuotes.length})`);
    failed++;
  }
}

// PRD v0.3.52 Part A5: Vietnamese spoken speech normalization (20 test cases)
{
  const viCases = [
    ['tám giờ', '8h'],
    ['tám giờ ba mươi', '8h30'],
    ['tám giờ rưỡi', '8h30'],
    ['mười lăm phút', '15 phút'],
    ['một tiếng rưỡi', '1h30'],
    ['hai mươi phút', '20 phút'],
    ['nửa tiếng', '30 phút'],
    ['bảy giờ tối', '19h'],
    ['bảy giờ sáng', '7h'],
    ['mười hai giờ trưa', '12h'],
    ['mười hai giờ đêm', '0h'],
    ['hai giờ chiều', '14h'],
    ['năm giờ chiều', '17h'],
    ['mười giờ đêm', '22h'],
    ['nửa giờ', '30 phút'],
    ['hai tiếng', '2h'],
    ['hai tiếng rưỡi', '2h30'],
    ['ba tiếng', '3h'],
    ['tám giờ rưỡi họp với anh Minh ba mươi phút', '8h30 họp với anh Minh 30 phút'],
    ['bảy giờ tối gọi khách', '19h gọi khách']
  ];

  let viPassed = 0;
  for (const [input, expected] of viCases) {
    const res = normalizeSpokenVi(input);
    if (res === expected) {
      viPassed++;
    } else {
      console.error(`[FAIL] normalizeSpokenVi('${input}'): got '${res}', expected '${expected}'`);
    }
  }

  if (viPassed === viCases.length) {
    passed++;
  } else {
    failed++;
  }
}

// PRD v0.3.52 Part A5: English spoken speech normalization (10 test cases)
{
  const enCases = [
    ['eight thirty', '8:30'],
    ['seven pm', '19:00'],
    ['seven am', '7:00'],
    ['half an hour', '30m'],
    ['one and a half hours', '1h30'],
    ['fifteen minutes', '15m'],
    ['twenty minutes', '20m'],
    ['quarter past eight', '8:15'],
    ['quarter to nine', '8:45'],
    ['two and a half hours', '2h30']
  ];

  let enPassed = 0;
  for (const [input, expected] of enCases) {
    const res = normalizeSpokenEn(input);
    if (res === expected) {
      enPassed++;
    } else {
      console.error(`[FAIL] normalizeSpokenEn('${input}'): got '${res}', expected '${expected}'`);
    }
  }

  if (enPassed === enCases.length) {
    passed++;
  } else {
    failed++;
  }
}

// PRD v0.3.52 Part A6: Goal voice reference normalization
{
  const sampleGoals = [{ id: 'g1', name: 'Kênh AI' }, { id: 'g2', name: 'Sức khỏe' }];
  const res1 = normalizeGoalVoice('làm clip cho mục tiêu Kênh AI', sampleGoals);
  const res2 = normalizeGoalVoice('viết bài cho mục tiêu không tồn tại', sampleGoals);

  if (res1 === 'làm clip #KênhAI' && res2 === 'viết bài cho mục tiêu không tồn tại') {
    passed++;
  } else {
    console.error(`[FAIL] normalizeGoalVoice test failed: res1='${res1}', res2='${res2}'`);
    failed++;
  }
}

// PRD v0.3.52 Part B3: External intake deduplication
{
  const extId = `test-ext-${Date.now()}`;
  const first = intakeTask({ source: 'voice', rawText: 'việc thử nghiệm', externalId: extId });
  const second = intakeTask({ source: 'voice', rawText: 'việc thử nghiệm', externalId: extId });

  if (first.status === 'committed' && second.status === 'duplicate') {
    passed++;
  } else {
    console.error(`[FAIL] intakeTask deduplication failed: first=${first.status}, second=${second.status}`);
    failed++;
  }
}

// PRD v0.3.53 Part A3: Coalesce sub-10s intervals
{
  const recs = [
    { id: '1', date: '2026-11-21', startTime: '10:00:00', endTime: '10:05:00', durationSeconds: 300, appName: 'Safari', bundleId: 'com.apple.Safari', state: 'in_taio', source: 'mac-focus' },
    { id: '2', date: '2026-11-21', startTime: '10:05:00', endTime: '10:05:05', durationSeconds: 5, appName: 'Finder', bundleId: 'com.apple.finder', state: 'in_taio', source: 'mac-focus' },
    { id: '3', date: '2026-11-21', startTime: '10:05:05', endTime: '10:20:00', durationSeconds: 895, appName: 'Figma', bundleId: 'com.figma.Desktop', state: 'left_clock_running', source: 'mac-focus' }
  ];
  const coalesced = coalesceAppUsageRecords(recs);

  if (coalesced.length === 2 && coalesced[0].durationSeconds === 305 && coalesced[1].durationSeconds === 895) {
    passed++;
  } else {
    console.error(`[FAIL] coalesceAppUsageRecords test failed: ${JSON.stringify(coalesced)}`);
    failed++;
  }
}

// =====================================================================
// PRD v0.3.61 Test Vectors (Parts J-8, I-7, A-6, G-6, H-11, C, F)
// =====================================================================

// Part J-8: Template detach & intrinsic duration
{
  const tplBlocks = [
    {
      id: 'tpl-lunch',
      title: 'Nghỉ trưa & Ăn',
      startTime: '12:00',
      endTime: '13:00',
      estimatedMinutes: 60,
      type: 'personal',
      status: 'planned',
      isTemplateBlock: true,
      goalId: 'g-none',
    },
    {
      id: 'tpl-missing-end',
      title: 'Nghỉ ngắn',
      startTime: '15:00',
      endTime: '',
      type: 'personal',
      status: 'planned',
      isTemplateBlock: true,
      goalId: 'g-none',
    },
  ];
  const today = '2026-12-01';
  const matExplicit = materializeTemplateAsDailyCard({
    templateId: 'tpl-lunch',
    templateTitle: 'Nghỉ trưa & Ăn',
    templateStart: '12:00',
    templateEnd: '13:00',
    templateEstimatedMinutes: 60,
    date: today,
    overrideText: 'Ăn trưa với đối tác',
    overrideDurationMins: 90,
    defaultDurationMins: 30,
  });
  const matIntrinsic = materializeTemplateAsDailyCard({
    templateId: 'tpl-lunch',
    templateTitle: 'Nghỉ trưa & Ăn',
    templateStart: '12:00',
    templateEnd: '13:00',
    templateEstimatedMinutes: 60,
    date: today,
    overrideText: 'Ăn trưa phở',
    defaultDurationMins: 25,
  });
  const matMissingEnd = materializeTemplateAsDailyCard({
    templateId: 'tpl-missing-end',
    templateTitle: 'Nghỉ ngắn',
    templateStart: '15:00',
    date: today,
    overrideText: 'Uống trà',
    defaultDurationMins: 20,
  });
  const updatedBlocks = applyTemplateReplacementToBlocks(tplBlocks, 'tpl-lunch', today, matIntrinsic.newItem.id);
  const builtToday = buildTodaySchedule(updatedBlocks, [matIntrinsic.newItem], today);
  const builtTomorrow = buildTodaySchedule(updatedBlocks, [], '2026-12-02');

  const ok =
    matExplicit.durationMins === 90 &&
    matExplicit.newItem.end === '13:30' &&
    matIntrinsic.durationMins === 60 &&
    matIntrinsic.newItem.end === '13:00' &&
    matMissingEnd.durationMins === 20 &&
    matMissingEnd.newItem.end === '15:20' &&
    !builtToday.some(b => b.id === 'tpl-lunch') &&
    builtToday.some(b => b.id === matIntrinsic.newItem.id) &&
    !builtTomorrow.some(b => b.id === 'tpl-lunch');

  if (ok) passed++;
  else {
    console.error('[FAIL] Part J-8 template detach test failed');
    failed++;
  }
}

// Part I-7: Single Active Task Resolver (resolveActiveTask)
{
  const now = new Date(2026, 11, 1, 15, 0, 0); // 15:00 today (2026-12-01)
  const taskA = {
    id: 't-a',
    title: 'Việc A',
    startTime: '10:02',
    endTime: '16:00',
    status: 'in_progress',
    date: '2026-12-01',
    type: 'deep',
    goalId: 'g1',
    extra: { startedAt: new Date(2026, 11, 1, 10, 2, 0).getTime() },
  };
  const taskB = {
    id: 't-b',
    title: 'Việc B',
    startTime: '14:53',
    endTime: '16:30',
    status: 'in_progress',
    date: '2026-12-01',
    type: 'deep',
    goalId: 'g1',
    extra: { startedAt: new Date(2026, 11, 1, 14, 53, 0).getTime() },
  };
  const pastA = {
    ...taskA,
    id: 't-past',
    endTime: '12:00',
  };
  const tplOnly = {
    id: 'tpl-1',
    title: 'Khung mẫu chiều',
    startTime: '14:00',
    endTime: '16:00',
    status: 'in_progress',
    isTemplateBlock: true,
    type: 'personal',
    goalId: 'g-none',
  };

  const r1 = resolveActiveTask([taskA, taskB], null, now);
  const r2 = resolveActiveTask([taskA, taskB], 't-a', now);
  const r3 = resolveActiveTask([pastA, taskB], 't-past', now);
  const r4 = resolveActiveTask([tplOnly], null, now);
  const r4Sug = findCurrentTemplateSuggestion({ date: '2026-12-01', realItems: [], templateBlocks: [tplOnly], currentNowMins: 15 * 60 });
  const r5 = resolveActiveTask([taskB], 'deleted-id', now);

  const ok =
    r1.activeTask?.id === 't-b' && r1.runningCount === 2 &&
    r2.activeTask?.id === 't-a' &&
    r3.activeTask?.id === 't-b' &&
    r4.activeTask === undefined && r4.isTemplateSuggestion === false && r4.runningCount === 0 &&
    r4Sug?.id === 'tpl-1' &&
    r5.activeTask?.id === 't-b';

  if (ok) passed++;
  else {
    console.error('[FAIL] Part I-7 resolveActiveTask failed:', {
      r1: r1.activeTask?.id,
      r2: r2.activeTask?.id,
      r3: r3.activeTask?.id,
      r4: { id: r4.activeTask?.id, tpl: r4.isTemplateSuggestion },
      r5: r5.activeTask?.id,
    });
    failed++;
  }
}

// Part A-6: Loop-free Start-Task Decision State Machine
{
  const nextTask = {
    id: 'next-1',
    title: 'Họp nhóm',
    startTime: '15:10',
    endTime: '16:00',
    status: 'planned',
    type: 'meeting',
    goalId: 'g1',
  };
  const pastItem = {
    id: 'dc-start-1',
    date: '2026-12-01',
    text: 'Đọc báo cáo',
    start: '13:00',
    end: '13:45',
    status: 'open',
    carryCount: 0,
    origin: 'planned',
  };

  // Combo 1: keepOriginalTime: false + fitGap: true -> must start in 1 step, never loop back to past_time
  const s1 = evaluateStartTaskStep({ item: pastItem, options: { keepOriginalTime: false, pastTimeConfirmed: true, fitGap: true, overrunConfirmed: true }, scheduleBlocks: [nextTask], nowMins: 15 * 60 });
  // Combo 2: keepOriginalTime: false + fitGap: false -> must start with full 45m
  const s2 = evaluateStartTaskStep({ item: pastItem, options: { keepOriginalTime: false, pastTimeConfirmed: true, fitGap: false, overrunConfirmed: true }, scheduleBlocks: [nextTask], nowMins: 15 * 60 });
  // Combo 3: keepOriginalTime: true -> preserves 13:00-13:45 without overrun prompt
  const s3 = evaluateStartTaskStep({ item: pastItem, options: { keepOriginalTime: true, pastTimeConfirmed: true }, scheduleBlocks: [nextTask], nowMins: 15 * 60 });
  // Combo 4: step transition past_time prompt -> confirm false -> overrun prompt -> confirm fitGap -> start
  const stepA = evaluateStartTaskStep({ item: pastItem, options: {}, scheduleBlocks: [nextTask], nowMins: 15 * 60 });
  const stepB = evaluateStartTaskStep({ item: pastItem, options: { ...stepA.preservedOptions, keepOriginalTime: false, pastTimeConfirmed: true }, scheduleBlocks: [nextTask], nowMins: 15 * 60 });
  const stepC = evaluateStartTaskStep({ item: pastItem, options: { ...stepB.preservedOptions, fitGap: true, overrunConfirmed: true }, scheduleBlocks: [nextTask], nowMins: 15 * 60 });

  const ok =
    s1.outcome === 'start' && s1.durationMins === 10 &&
    s2.outcome === 'start' && s2.durationMins === 45 &&
    s3.outcome === 'start' && s3.effectiveStart === '13:00' &&
    stepA.outcome === 'prompt' && stepA.modalType === 'past_time' &&
    stepB.outcome === 'prompt' && stepB.modalType === 'overrun' &&
    stepC.outcome === 'start' && stepC.effectiveStart === '15:00' && stepC.durationMins === 10;

  if (ok) passed++;
  else {
    console.error('[FAIL] Part A-6 evaluateStartTaskStep failed', { s1, s2, s3, stepA, stepB, stepC });
    failed++;
  }
}

// Part G-6: Day Close Decision Gate & ClosedDays Status Matrix
{
  const d1 = evaluateDayClosePromptAction({
    forDate: '2026-12-01', today: '2026-12-01', nowMins: 9 * 60, closeTargetMins: 21 * 60 + 30, bedtimeMins: 22 * 60 + 30, action: 'close_now',
  });
  const d2 = evaluateDayClosePromptAction({
    forDate: '2026-12-01', today: '2026-12-01', nowMins: 9 * 60, closeTargetMins: 21 * 60 + 30, bedtimeMins: 22 * 60 + 30, action: 'snooze',
  });
  const d3 = evaluateDayClosePromptAction({
    forDate: '2026-11-30', today: '2026-12-01', nowMins: 9 * 60, closeTargetMins: 21 * 60 + 30, bedtimeMins: 22 * 60 + 30, action: 'snooze',
  });
  const d4 = evaluateDayClosePromptAction({
    forDate: '2026-11-30', today: '2026-12-01', nowMins: 9 * 60, closeTargetMins: 21 * 60 + 30, bedtimeMins: 22 * 60 + 30, action: 'skip',
  });
  const d5 = evaluateDayClosePromptAction({
    forDate: '2026-12-01', today: '2026-12-01', nowMins: 22 * 60, closeTargetMins: 21 * 60 + 30, bedtimeMins: 22 * 60 + 30, action: 'close_now',
  });

  const cMap = markDayClosed({}, '2026-11-30', 'skipped');
  const dayRes = findDayToClose(
    [
      { id: 'old-open', date: '2026-11-30', text: 'Việc cũ', status: 'open', carryCount: 0, origin: 'planned' },
      { id: 'today-open', date: '2026-12-01', text: 'Việc hôm nay', status: 'open', carryCount: 0, origin: 'planned' },
    ],
    cMap,
    '2026-12-01',
    { nowMins: 22 * 60, closeTargetMins: 21 * 60 + 30 }
  );

  const ok =
    d1.askEarlyCloseConfirm === true && d1.openCloseDayForDate === null &&
    d2.writeSnoozeToToday === false && d2.keepTodayReminderIntact === true &&
    d3.writeSnoozeToPastReminderDate === '2026-11-30' && d3.writeSnoozeToToday === false &&
    d4.markSkippedDate === '2026-11-30' && d4.keepTodayReminderIntact === true &&
    d5.openCloseDayForDate === '2026-12-01' && d5.askEarlyCloseConfirm === false &&
    getDayCloseStatus(cMap, '2026-11-30') === 'skipped' &&
    isDayClosed(cMap, '2026-11-30') === false &&
    isDayHandled(cMap, '2026-11-30') === true &&
    dayRes?.targetDate === '2026-12-01';

  if (ok) passed++;
  else {
    console.error('[FAIL] Part G-6 Day Close matrix failed', { d1, d2, d3, d4, d5, dayRes });
    failed++;
  }
}

// Part H-11: Auto-Elapsed Recording & Manual Past Task & Efficiency Exclusion
{
  const nowMs = new Date(2026, 11, 1, 16, 0, 0).getTime(); // 16:00 on 2026-12-01
  const cards = [
    { id: 'h-reg', date: '2026-12-01', text: 'Việc thường quá giờ', start: '10:00', end: '11:00', status: 'open', carryCount: 0, origin: 'planned' },
    { id: 'h-started', date: '2026-12-01', text: 'Việc đã Play quá giờ', start: '13:00', end: '14:00', status: 'in_progress', carryCount: 0, origin: 'planned', extra: { startedAt: new Date(2026, 11, 1, 13, 12, 0).getTime() } },
    { id: 'h-no-end', date: '2026-12-01', text: 'Việc không có giờ kết', start: '14:00', status: 'open', carryCount: 0, origin: 'planned' },
    { id: 'h-result', date: '2026-12-01', text: 'Việc có DoD', start: '11:00', end: '12:00', status: 'open', carryCount: 0, origin: 'planned', extra: { taskEndType: 'until_done_pausable' }, dodChecklist: [{ id: 'd1', text: 'Gửi file', completed: false }] },
    { id: 'h-tpl', date: '2026-12-01', text: 'Khung mẫu', start: '09:00', end: '10:00', status: 'open', carryCount: 0, origin: 'planned', isTemplateBlock: true },
  ];
  const autoRes = evaluateElapsedTasks(cards, nowMs, '2026-12-01', 20, 10, 'h-started');
  const uReg = autoRes.updates.find(u => u.id === 'h-reg');
  const uStart = autoRes.updates.find(u => u.id === 'h-started');
  const uNoEnd = autoRes.updates.find(u => u.id === 'h-no-end');
  const uRes = autoRes.updates.find(u => u.id === 'h-result');
  const uTpl = autoRes.updates.find(u => u.id === 'h-tpl');

  const mPast = evaluateManualPastTask({ date: '2026-12-01', start: '09:00', end: '09:30', todayStr: '2026-12-01', nowMins: 16 * 60 });
  const mOngoing = evaluateManualPastTask({ date: '2026-12-01', start: '15:30', end: '16:30', todayStr: '2026-12-01', nowMins: 16 * 60 });

  const eff = computeEstimationEfficiency([
    { id: 'e1', estimatedMinutes: 60, actualMinutes: 60, status: 'done', goalId: 'g1' },
    { id: 'e2', estimatedMinutes: 30, actualMinutes: 30, status: 'done', goalId: 'g1' },
    { id: 'e3', estimatedMinutes: 45, actualMinutes: 45, status: 'done', goalId: 'g1' },
    { id: 'e4', estimatedMinutes: 120, actualMinutes: 10, status: 'auto_done', isAutoElapsed: true, goalId: 'g1' },
  ]);

  const ok =
    uReg?.patch.status === 'auto_done' && uReg?.patch.recordSource === 'auto_elapsed' &&
    uStart?.patch.start === '13:12' && uStart?.patch.status === 'auto_done' &&
    uNoEnd?.patch.end === '14:20' && uNoEnd?.patch.isDefaultEstimate === true &&
    uRes?.patch.status === 'awaiting_confirm' &&
    !uTpl && autoRes.clearedFocusId === true &&
    mPast.kind === 'entirely_past' &&
    mOngoing.kind === 'ongoing_from_past' &&
    eff?.efficiencyPercent === 100;

  if (ok) passed++;
  else {
    console.error('[FAIL] Part H-11 auto-elapsed / efficiency failed', { autoRes, mPast, mOngoing, eff });
    failed++;
  }
}

// Part C & Part F: Dedup 60s window & Mock Cleanup detector
{
  const nowMs = Date.now();
  const list = [
    { id: 'c1', date: '2026-12-01', text: 'Gọi khách hàng A', start: '10:00', status: 'open', carryCount: 0, origin: 'planned', createdAt: nowMs - 10_000, updatedAt: nowMs - 10_000 },
    { id: 'c2', date: '2026-12-01', text: '  gọi   khách hàng a ', start: '10:00', status: 'open', carryCount: 0, origin: 'planned', goalId: 'g-1', createdAt: nowMs - 5_000, updatedAt: nowMs - 5_000 },
    { id: 'dc-1', date: '2026-11-02', text: 'Thiết kế luồng "Có việc đột xuất" (Interruption Card) & Check-in', start: '09:00', end: '10:30', status: 'done', carryCount: 0, origin: 'planned' },
  ];
  const recentDup = findRecentDuplicateCard(list, { text: 'Gọi Khách Hàng A', date: '2026-12-01', start: '10:00' }, nowMs);
  const groups = findDuplicateCardGroups(list);
  const merged = buildMergedDuplicatePatch(list[0], list[1]);
  const mockRep = detectRemainingMockData({ dailyCardItems: list, blocks: [], goals: [], inbox: [] });

  const ok =
    recentDup.isDuplicate === true &&
    groups.length === 1 &&
    merged.goalId === 'g-1' &&
    isMockCard(list[2]) === true &&
    mockRep.cards.length === 1;

  if (ok) passed++;
  else {
    console.error('[FAIL] Part C / Part F dedup & mockCleanup failed', { recentDup, groups, merged, mockRep });
    failed++;
  }
}

// PRD v0.3.62 A-11: Template & Day Close Gap-Only Suggestions (a)-(f)
{
  const date = '2026-12-01';
  const lunchTpl = {
    id: 'tpl-lunch-a11',
    title: 'Nghỉ trưa',
    startTime: '12:00',
    endTime: '13:00',
    type: 'personal',
    status: 'planned',
    isTemplateBlock: true,
    blockKind: 'routine',
  };
  const morningTpl = {
    id: 'tpl-morning-a11',
    title: 'Lập kế hoạch ngày',
    startTime: '08:00',
    endTime: '09:00',
    type: 'deep',
    status: 'planned',
    isTemplateBlock: true,
    blockKind: 'routine',
  };
  const dayCloseCfg = {
    enabled: true,
    hour: 21,
    minute: 30,
    activeDays: [0, 1, 2, 3, 4, 5, 6],
  };

  // (a) Template 12:00-13:00 with no real tasks -> 1 suggestion 12:00-13:00 (freeMins: 60)
  const sugA = computeTemplateSuggestionsForDate({
    date,
    realItems: [],
    templateBlocks: [lunchTpl],
  });
  const okA =
    sugA.length === 1 &&
    sugA[0].freeStart === '12:00' &&
    sugA[0].freeEnd === '13:00' &&
    sugA[0].freeMins === 60;

  // (b) Template 12:00-13:00 with real task 12:00-12:50 -> 10 free mins (< 15m) -> 0 suggestions
  const sugB = computeTemplateSuggestionsForDate({
    date,
    realItems: [{ id: 'r-b', date, text: 'Việc dài', start: '12:00', end: '12:50', status: 'open', carryCount: 0 }],
    templateBlocks: [lunchTpl],
  });
  const okB = sugB.length === 0;

  // (c) Template 12:00-13:00 with real task 12:00-12:30 -> 1 suggestion 12:30-13:00 (freeMins: 30)
  const sugC = computeTemplateSuggestionsForDate({
    date,
    realItems: [{ id: 'r-c', date, text: 'Việc nửa buổi', start: '12:00', end: '12:30', status: 'done', carryCount: 0 }],
    templateBlocks: [lunchTpl],
  });
  const okC =
    sugC.length === 1 &&
    sugC[0].freeStart === '12:30' &&
    sugC[0].freeEnd === '13:00' &&
    sugC[0].freeMins === 30;

  // (d) Day Close 21:30 (30m) empty evening vs occupied 21:00-22:00
  const sugDEmpty = computeTemplateSuggestionsForDate({
    date,
    realItems: [],
    templateBlocks: [],
    dayCloseConfig: dayCloseCfg,
    isDayClosed: false,
  });
  const sugDOccupied = computeTemplateSuggestionsForDate({
    date,
    realItems: [{ id: 'r-d', date, text: 'Họp tối', start: '21:00', end: '22:00', status: 'open', carryCount: 0 }],
    templateBlocks: [],
    dayCloseConfig: dayCloseCfg,
    isDayClosed: false,
  });
  const okD =
    sugDEmpty.length === 1 &&
    sugDEmpty[0].kind === 'dayclose' &&
    sugDEmpty[0].freeStart === '21:30' &&
    sugDOccupied.filter(s => s.kind === 'dayclose').length === 0;

  // (e) Past template 08:00-09:00 at 17:00 -> computeBlockStatus stays 'planned' (never auto-done), excluded from buildTodaySchedule
  const pastTplStatus = computeBlockStatus(morningTpl, 17 * 60, date);
  const builtTodayE = buildTodaySchedule([morningTpl], [], date);
  const okE = pastTplStatus === 'planned' && builtTodayE.length === 0;

  // (f) Materializing (c) suggestion fits free window (12:30-13:00, 30m <= 30m free)
  const matF = sugC[0]
    ? materializeTemplateAsDailyCard({
        templateId: sugC[0].templateBlock?.id || lunchTpl.id,
        templateTitle: sugC[0].title,
        templateStart: sugC[0].slotStart,
        templateEnd: sugC[0].slotEnd,
        templateEstimatedMinutes: sugC[0].suggestedDurationMins,
        date,
        overrideStart: sugC[0].freeStart,
        overrideDurationMins: sugC[0].suggestedDurationMins,
      })
    : null;
  const okF =
    Boolean(matF) &&
    matF.newItem.start === '12:30' &&
    matF.newItem.end === '13:00' &&
    matF.durationMins === 30 &&
    matF.durationMins <= sugC[0].freeMins;

  if (okA && okB && okC && okD && okE && okF) {
    passed++;
  } else {
    console.error('[FAIL] PRD v0.3.62 A-11 vectors failed', { okA, okB, okC, okD, okE, okF, sugA, sugB, sugC, sugDEmpty, sugDOccupied, pastTplStatus, matF });
    failed++;
  }
}

// PRD v0.3.63 A-5: Playing past task (08:00-08:30) at 17:50 with keepOriginalTime keeps 08:00 start & extends end to 18:20 -> active running task
{
  const todayStr = getDeviceCalendarDate();
  const now1750 = new Date();
  now1750.setHours(17, 50, 0, 0);
  const nowMins1750 = 17 * 60 + 50;

  const pastCard = {
    id: 'dc-past-play-a5',
    date: todayStr,
    text: 'Việc buổi sáng bị trễ',
    start: '08:00',
    end: '08:30',
    status: 'open',
    carryCount: 0,
    origin: 'planned',
  };

  const dec = evaluateStartTaskStep({
    item: pastCard,
    options: { keepOriginalTime: true, pastTimeConfirmed: true },
    activeRunningTask: undefined,
    scheduleBlocks: [],
    nowMins: nowMins1750,
    defaultDurationMins: 30,
  });

  const startedCard = {
    ...pastCard,
    start: dec.outcome === 'start' ? dec.effectiveStart : pastCard.start,
    end: dec.outcome === 'start' ? dec.effectiveEnd : pastCard.end,
    status: 'in_progress',
    extra: { startedAt: now1750.getTime(), estimateMins: dec.outcome === 'start' ? dec.durationMins : 30 },
  };
  const built = buildTodaySchedule([], [startedCard], todayStr);
  const resolved = resolveActiveTask(built, startedCard.id, now1750, [startedCard]);

  const ok =
    dec.outcome === 'start' &&
    dec.effectiveStart === '08:00' &&
    dec.effectiveEnd === '18:20' &&
    dec.durationMins === 30 &&
    resolved.activeTask?.id === 'dc-past-play-a5' &&
    resolved.runningCount === 1;

  if (ok) passed++;
  else {
    console.error('[FAIL] PRD v0.3.63 A-5 keepOriginalTime Play failed', { dec, resolved });
    failed++;
  }
}

// PRD v0.3.63 A-6 & A-3: Real-only next task in clockState (templates only in suggestionText) + monotonic seq arbiter
{
  const todayStr = getDeviceCalendarDate();
  const now1557 = new Date();
  now1557.setHours(15, 57, 0, 0);

  const dinnerTpl = {
    id: 'tpl-dinner-a6',
    title: 'Ăn tối, thời gian cá nhân',
    startTime: '16:11',
    endTime: '17:11',
    type: 'personal',
    status: 'planned',
    isTemplateBlock: true,
    blockKind: 'routine',
  };
  const currentTpl = {
    id: 'tpl-afternoon-a6',
    title: 'Đọc sách chiều',
    startTime: '15:30',
    endTime: '16:30',
    type: 'personal',
    status: 'planned',
    isTemplateBlock: true,
    blockKind: 'routine',
  };
  const dayTplSlots = [
    { start: '16:11', end: '17:11', title: 'Ăn tối, thời gian cá nhân', type: 'personal' },
  ];

  // Empty real schedule at 15:57 -> must NOT label dinner template as next planned task
  const stEmpty = clockState([dinnerTpl, currentTpl], dayTplSlots, now1557, 'vi', null, [], [dinnerTpl, currentTpl]);
  const okEmpty =
    stEmpty.next === undefined &&
    !stEmpty.subtitle.includes('Ăn tối') &&
    !stEmpty.subtitle.includes('nữa tới') &&
    stEmpty.suggestionText === 'Đọc sách chiều';

  // With a REAL upcoming task at 16:20 -> next must be the REAL task only
  const realTask = {
    id: 'dc-real-next-a6',
    date: todayStr,
    text: 'Họp đồng bộ',
    start: '16:20',
    end: '16:50',
    status: 'open',
    carryCount: 0,
    origin: 'planned',
  };
  const builtWithReal = buildTodaySchedule([dinnerTpl, currentTpl], [realTask], todayStr);
  const stWithReal = clockState(builtWithReal, dayTplSlots, now1557, 'vi', null, [realTask], [dinnerTpl, currentTpl]);
  const okReal =
    stWithReal.mode === 'gap' &&
    stWithReal.next?.id === 'dc-real-next-a6' &&
    stWithReal.subtitle.includes('nữa tới: Họp đồng bộ') &&
    !stWithReal.subtitle.includes('Ăn tối');

  // Monotonic seq packet replacement (A-3)
  const pkt1 = applySequencedTimerPacket({ seq: 0, title: 'Trống', mode: 'gap' }, 5, { seq: 4, taskId: 'old', title: 'Cũ' });
  const pkt2 = applySequencedTimerPacket({ seq: 5, taskId: 'dc-1', title: 'Việc 1', mode: 'task' }, 5, { seq: 6, taskId: null, title: 'Trống', mode: 'gap' });
  const okSeq =
    pkt1.accepted === false &&
    pkt1.nextSeq === 5 &&
    pkt2.accepted === true &&
    pkt2.nextSeq === 6 &&
    pkt2.nextData.taskId === null &&
    pkt2.nextData.mode === 'gap';

  if (okEmpty && okReal && okSeq) passed++;
  else {
    console.error('[FAIL] PRD v0.3.63 A-6/A-3 vectors failed', { okEmpty, okReal, okSeq, stEmpty, stWithReal, pkt1, pkt2 });
    failed++;
  }
}

// PRD v0.3.63 Part B & Part C Golden Vectors: WorkGroups, Time Budgets, Historical Snapshots & Same-ms Dedup
{
  const groups = createWorkGroupsFromPreset('product_focus', 1000);

  // 1. Auto-suggest classification (B4.2)
  const sgMkt = suggestWorkGroup({ text: 'Post clip LinkedIn', groups });
  const sgHealth = suggestWorkGroup({ text: 'Tập gym sáng', groups });
  const sgProduct = suggestWorkGroup({ text: 'Fix bug iOS Xcode', groups });
  const sgDirectOverride = resolveItemGroup(
    { groupId: 'wg-social', goalId: 'goal-prod' },
    [{ id: 'goal-prod', title: 'App', groupId: 'wg-product', timeframe: 'weekly', progress: 0 }],
    groups
  );
  const okSuggest =
    sgMkt.groupId === 'wg-mkt' &&
    sgHealth.groupId === 'wg-health' &&
    sgProduct.groupId === 'wg-product' &&
    sgDirectOverride.groupId === 'wg-social' &&
    sgDirectOverride.source === 'item';

  // 2. Budget rebalancing absorbs reserve first and keeps total <= 100% (B3.2)
  const rebalanced = updateGroupTargetPercent(groups, 'wg-product', 45, 2000); // reserve was 5%, so increase of +10% shrinks reserve to 0% and trims others by 5%
  const sumPct = rebalanced.groups.reduce((s, g) => s + g.targetPercent, 0) + rebalanced.reservePercent;
  const okRebalance =
    rebalanced.reservePercent === 0 &&
    rebalanced.groups.find(g => g.id === 'wg-product')?.targetPercent === 45 &&
    Math.abs(sumPct - 100) < 0.01;

  // 3. budgetVsActual 3 hour buckets + uncategorized row (B4.3 & B5)
  const weekSnap = buildBudgetSnapshot(groups, 50, '2026-11-30', 1000);
  const items = [
    { id: 'dc-1', text: 'Build feature', date: '2026-12-01', start: '09:00', end: '11:00', status: 'done', groupId: 'wg-product' }, // 2h measured
    { id: 'dc-2', text: 'Auto log video', date: '2026-12-01', start: '13:00', end: '14:00', status: 'auto_done', groupId: 'wg-mkt' }, // 1h logged
    { id: 'dc-3', text: 'Left open task', date: '2026-12-01', start: '15:00', end: '16:00', status: 'awaiting_confirm', groupId: 'wg-mkt' }, // 1h unclear
    { id: 'dc-4', text: 'Misc errand', date: '2026-12-01', start: '17:00', end: '17:30', status: 'done' }, // 0.5h uncategorized
  ];
  const bva = budgetVsActual(items, groups, weekSnap, { startDate: '2026-11-30', endDate: '2026-12-06' }, []);
  const prodRow = bva.rows.find(r => r.groupId === 'wg-product');
  const mktRow = bva.rows.find(r => r.groupId === 'wg-mkt');
  const okBva =
    prodRow?.measuredMinutes === 120 &&
    prodRow?.plannedHours === 17.5 &&
    mktRow?.loggedMinutes === 60 &&
    mktRow?.unclearMinutes === 60 &&
    bva.uncategorizedRow.actualHours === 0.5 &&
    bva.totalMeasuredHours === 2.5 &&
    bva.totalLoggedHours === 1 &&
    bva.totalUnclearHours === 1;

  // 4. Historical effectiveFrom snapshot & 4-week trend with >=2 shortfall weeks (B3.4 & B4.4)
  const adjustedGroups = updateGroupTargetPercent(groups, 'wg-product', 15, 3000).groups;
  const histSnapshots = [
    buildBudgetSnapshot(groups, 50, '2026-11-01', 1000),         // past weeks: wg-product 35% (17.5h)
    buildBudgetSnapshot(adjustedGroups, 50, '2026-11-30', 3000), // current week: wg-product 15% (7.5h)
  ];
  const pastSnap = resolveBudgetForDate(histSnapshots, adjustedGroups, 50, '2026-11-18');
  const currSnap = resolveBudgetForDate(histSnapshots, adjustedGroups, 50, '2026-12-01');
  const trendItems = [
    { id: 'w1', text: 'Done W-3', date: '2026-11-11', start: '09:00', end: '19:00', status: 'done', groupId: 'wg-product' }, // 10h
    { id: 'w2', text: 'Done W-2', date: '2026-11-18', start: '09:00', end: '11:00', status: 'done', groupId: 'wg-product' }, // 2h (< 85% of 17.5h)
    { id: 'w3', text: 'Done W-1', date: '2026-11-25', start: '09:00', end: '11:00', status: 'done', groupId: 'wg-product' }, // 2h (< 85% of 17.5h)
    { id: 'w4', text: 'Done W-0', date: '2026-12-02', start: '09:00', end: '11:00', status: 'done', groupId: 'wg-product' }, // 2h (< 85% of 7.5h)
  ];
  const trendRows = computeFourWeekGroupTrend(trendItems, adjustedGroups, histSnapshots, 50, '2026-12-02', []);
  const prodTrend = trendRows.find(r => r.groupId === 'wg-product');
  const okTrend =
    pastSnap.groupPercents['wg-product'] === 35 &&
    currSnap.groupPercents['wg-product'] === 15 &&
    prodTrend?.weeks[1]?.plannedHours === 17.5 &&
    prodTrend?.weeks[3]?.plannedHours === 7.5 &&
    (prodTrend?.consecutiveShortfallWeeks ?? 0) >= 2 &&
    prodTrend?.needsAdjustmentSuggestion === true;

  // 5. Same-millisecond duplicate detection (Part C)
  const sameMsDup = findRecentDuplicateCard(
    [{ id: 'dc-1733120000000', text: 'Quay video ngắn', date: '2026-12-02', start: '', status: 'todo' }],
    { text: 'Quay video ngắn', date: '2026-12-02', start: '' },
    1733120000000,
    500
  );
  const okPartCDedup = sameMsDup.isDuplicate === true;

  if (okSuggest && okRebalance && okBva && okTrend && okPartCDedup) {
    passed++;
  } else {
    console.error('[FAIL] PRD v0.3.63 Part B/C vectors failed', { okSuggest, okRebalance, okBva, okTrend, okPartCDedup, bva, prodTrend });
    failed++;
  }
}

if (failed > 0) {
  console.error(`[test-vectors] FAILED: ${failed} failed, ${passed} passed`);
  process.exit(1);
} else {
  console.log(`[test-vectors] PASSED: All ${passed} golden test vectors passed.`);
}
