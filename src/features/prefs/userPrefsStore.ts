// TAIO Time App — User Preferences Store (PRD v0.3.35 Part C)
'use client';

export interface HighlightPrefs {
  color: string | null; // null = default theme color
  bold: boolean;        // default false
}

const STORAGE_KEY = 'taio_highlight_prefs';

export const DEFAULT_HIGHLIGHT_PREFS: HighlightPrefs = {
  color: null,
  bold: false,
};

type PrefsListener = (prefs: HighlightPrefs) => void;
const listeners = new Set<PrefsListener>();

export function getHighlightPrefs(): HighlightPrefs {
  if (typeof window === 'undefined') return DEFAULT_HIGHLIGHT_PREFS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        color: typeof parsed.color === 'string' ? parsed.color : null,
        bold: Boolean(parsed.bold),
      };
    }
  } catch {}
  return DEFAULT_HIGHLIGHT_PREFS;
}

export function saveHighlightPrefs(prefs: Partial<HighlightPrefs>): HighlightPrefs {
  const current = getHighlightPrefs();
  const next: HighlightPrefs = {
    color: prefs.color !== undefined ? prefs.color : current.color,
    bold: prefs.bold !== undefined ? prefs.bold : current.bold,
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }

  listeners.forEach(fn => {
    try {
      fn(next);
    } catch {}
  });

  return next;
}

export function subscribeHighlightPrefs(listener: PrefsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// PRD v0.3.61 Part H2: Configurable default task duration for unestimated items (default 30m)
const DEFAULT_DURATION_KEY = 'taio_default_task_duration_mins';
export const DEFAULT_TASK_DURATION_MINS = 30;

export function getDefaultTaskDurationMins(): number {
  if (typeof window === 'undefined') return DEFAULT_TASK_DURATION_MINS;
  try {
    const raw = localStorage.getItem(DEFAULT_DURATION_KEY);
    if (raw) {
      const n = Number(raw);
      if (!Number.isNaN(n) && n >= 5 && n <= 240) return n;
    }
  } catch {}
  return DEFAULT_TASK_DURATION_MINS;
}

export function setDefaultTaskDurationMins(mins: number): number {
  const clamped = Math.max(5, Math.min(240, Math.round(mins || DEFAULT_TASK_DURATION_MINS)));
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(DEFAULT_DURATION_KEY, String(clamped));
    } catch {}
  }
  return clamped;
}
