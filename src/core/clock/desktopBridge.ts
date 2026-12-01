/**
 * Unified desktop clock window synchronization & launcher (PRD v0.3.44 Part B3 & v0.3.63 Part A2/A3)
 * Only the Main window is allowed to push timer snapshots via `taio-timer-update`.
 * Detached windows open the clock and signal Main to recompute immediately.
 */
import { broadcastWindowBus } from '../storage/windowBus.ts';

export interface DesktopTimerPayload {
  seq?: number;
  computedAt?: number;
  sourceWindow?: string;
  taskId?: string | null;
  title?: string;
  subtitle?: string;
  mode?: string;
  startedAt?: number;
  endsAt?: number;
  remaining?: string;
  lang?: string;
  palette?: string;
  theme?: string;
  isCountDown?: boolean;
  suggestionText?: string | null;
  suggestionTemplateId?: string | null;
  freeTimers?: Array<{
    id: string;
    title: string;
    timeStr: string;
    remainingSeconds: number;
    isCountDown: boolean;
  }>;
  freeTimer?: {
    title: string;
    timeStr: string;
    mode?: string;
  } | null;
  goalTitle?: string;
  goalSize?: string;
  goalTargetHours?: number;
  goalHours?: number;
  goalMins?: number;
}

export function getCurrentWindowRole(): string {
  if (typeof window === 'undefined') return 'main';
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') || 'main';
  } catch {
    return 'main';
  }
}

export function isMainAppWindow(): boolean {
  return getCurrentWindowRole() === 'main';
}

/**
 * Pure monotonic sequence arbiter used by Main/Electron & test vectors:
 * Ignores packets with `seq < currentSeq`, accepts newer full packets without shallow merge.
 */
export function applySequencedTimerPacket<T extends { seq?: number }>(
  currentData: T,
  currentSeq: number,
  incoming: T
): { accepted: boolean; nextData: T; nextSeq: number } {
  if (!incoming || typeof incoming !== 'object') {
    return { accepted: false, nextData: currentData, nextSeq: currentSeq };
  }
  const incomingSeq = typeof incoming.seq === 'number' ? incoming.seq : undefined;
  if (incomingSeq !== undefined && incomingSeq < currentSeq) {
    return { accepted: false, nextData: currentData, nextSeq: currentSeq };
  }
  return {
    accepted: true,
    nextData: { ...incoming },
    nextSeq: incomingSeq !== undefined ? incomingSeq : currentSeq,
  };
}

/**
 * Main-window-only authoritative timer snapshot push.
 * Detached windows are strictly blocked from calling `updateTimer` (PRD v0.3.63 A-2).
 */
export function sendDesktopTimerSnapshot(payload: DesktopTimerPayload): boolean {
  if (typeof window === 'undefined') return false;
  if (!isMainAppWindow()) return false;
  const bridge = (window as any).taioAPI;
  if (!bridge || typeof bridge.updateTimer !== 'function') return false;
  try {
    bridge.updateTimer(payload);
    return true;
  } catch (err) {
    console.warn('[desktopBridge] updateTimer failed', err);
    return false;
  }
}

/**
 * Opens the floating clock window (never pushes partial/secondary timer snapshots directly).
 * If called from a detached window, broadcasts a recompute request to the Main window.
 */
export function openClockWindowWithSync(_payload?: DesktopTimerPayload): void {
  if (typeof window === 'undefined') return;
  if (!isMainAppWindow()) {
    broadcastWindowBus('clockSyncRequest', {
      reason: 'open_clock',
      sourceWindow: getCurrentWindowRole(),
    });
  }
  const bridge = (window as any).taioAPI;
  if (!bridge) return;

  if (typeof bridge.openClockWindow === 'function') {
    try {
      bridge.openClockWindow();
    } catch (err) {
      console.warn('[desktopBridge] openClockWindow failed', err);
    }
  }
}
