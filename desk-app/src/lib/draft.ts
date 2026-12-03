// Autosaved bias drafts, one per instrument. A v2-only key: v1's browser keys are never touched. localStorage
// (not sessionStorage) so a draft survives the tab or the iPad app being closed.

const key = (instrument: string) => `desk.v2.draft.${instrument}`;

/** The stored draft, or null when there is none or it is unreadable. */
export function loadDraft(instrument: string): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem(key(instrument));
    const d: unknown = raw ? JSON.parse(raw) : null;
    return d && typeof d === 'object' && !Array.isArray(d) ? (d as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function saveDraft(instrument: string, values: unknown): void {
  try {
    localStorage.setItem(key(instrument), JSON.stringify(values));
  } catch {
    /* storage blocked */
  }
}

export function clearDraft(instrument: string): void {
  try {
    localStorage.removeItem(key(instrument));
  } catch {
    /* storage blocked */
  }
}

export const hasDraft = (instrument: string): boolean => loadDraft(instrument) !== null;
