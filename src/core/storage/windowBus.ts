// TAIO Time App — Cross-Window Synchronization Bus (PRD v0.3.50 Part A1)
'use client';

export interface WindowBusMessage {
  dataset: 'sticky' | 'dailyCardItems' | 'blocks' | 'goals' | 'dayReviews' | 'closedDays' | 'focusTaskId' | 'taskFocusSync' | 'clockSyncRequest' | 'inbox' | 'lists' | 'listItems' | (string & {});
  timestamp: number;
  senderId: string;
  msgId?: string;
  payload?: any;
}

type WindowBusListener = (msg: WindowBusMessage) => void;

const SENDER_ID = typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : `win-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const CHANNEL_NAME = 'taio_window_bus';
const STORAGE_SYNC_KEY = 'taio_window_bus_storage_event';

let channel: BroadcastChannel | null = null;
const listeners = new Set<WindowBusListener>();
const seenMsgIds: string[] = [];
const seenMsgIdSet = new Set<string>();

function isDuplicateMessage(msg: WindowBusMessage): boolean {
  const key = msg.msgId || `${msg.senderId}:${msg.timestamp}:${msg.dataset}`;
  if (seenMsgIdSet.has(key)) return true;
  seenMsgIdSet.add(key);
  seenMsgIds.push(key);
  if (seenMsgIds.length > 100) {
    const oldest = seenMsgIds.shift();
    if (oldest) seenMsgIdSet.delete(oldest);
  }
  return false;
}

function dispatchToListeners(msg: WindowBusMessage): void {
  if (!msg || typeof msg !== 'object' || !msg.senderId || msg.senderId === SENDER_ID) return;
  if (isDuplicateMessage(msg)) return;
  listeners.forEach((fn) => {
    try {
      fn(msg);
    } catch {}
  });
}

// A4: Track currently focused/active editing item id to prevent cursor jumping
const activeEditingMap = new Map<string, string>();

export function setActiveEditingId(dataset: string, id: string | null): void {
  if (id) {
    activeEditingMap.set(dataset, id);
  } else {
    activeEditingMap.delete(dataset);
  }
}

export function getActiveEditingId(dataset: string): string | null {
  return activeEditingMap.get(dataset) || null;
}

export function getWindowSenderId(): string {
  return SENDER_ID;
}

// Initialize channel and fallback listeners
if (typeof window !== 'undefined') {
  try {
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event) => {
        try {
          dispatchToListeners(event.data as WindowBusMessage);
        } catch {}
      };
    }
  } catch {
    channel = null;
  }

  // Fallback: window 'storage' event across tabs/windows
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key === STORAGE_SYNC_KEY && e.newValue) {
      try {
        dispatchToListeners(JSON.parse(e.newValue) as WindowBusMessage);
      } catch {}
    }
  });
}

/**
 * Broadcasts a dataset change to all other windows/tabs.
 */
export function broadcastWindowBus(
  dataset: WindowBusMessage['dataset'],
  payload?: any
): void {
  const nowTs = Date.now();
  const msg: WindowBusMessage = {
    dataset,
    timestamp: nowTs,
    senderId: SENDER_ID,
    msgId: `${SENDER_ID}-${nowTs}-${Math.random().toString(36).slice(2, 7)}`,
    payload,
  };

  // 1. BroadcastChannel
  if (channel) {
    try {
      channel.postMessage(msg);
    } catch {}
  }

  // 2. Storage fallback trigger
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(msg));
    } catch {}
  }
}

/**
 * Subscribes to window bus messages from other windows.
 */
export function subscribeWindowBus(listener: WindowBusListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
