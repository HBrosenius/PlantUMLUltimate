import type { DocumentSnapshot } from "../workspace-storage";

type Forecast = DocumentSnapshot["progressForecast"];

interface ForecastTabs {
  activeId: string;
  getDocument: (id: string) => DocumentSnapshot | undefined;
  updateDocumentFormat: (id: string, patch: Partial<DocumentSnapshot>, flushRecovery?: boolean) => void;
}

/** Applies the per-task remaining-days difference between two forecast settings to the active document. */
export function applyForecastHistoryChange(tabs: ForecastTabs, value: Forecast, previous: Forecast) {
  const current = tabs.getDocument(tabs.activeId)?.progressForecast ?? value;
  if (!current) return;
  const remainingDays = { ...current.remainingDays };
  for (const id of new Set([
    ...Object.keys(value?.remainingDays ?? {}),
    ...Object.keys(previous?.remainingDays ?? {}),
  ])) {
    if (value?.remainingDays[id] === previous?.remainingDays[id]) continue;
    const days = value?.remainingDays[id];
    if (days === undefined) delete remainingDays[id];
    else remainingDays[id] = days;
  }
  tabs.updateDocumentFormat(tabs.activeId, { progressForecast: { ...current, remainingDays }, dirty: true });
}
