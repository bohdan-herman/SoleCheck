import type { AiCardDefect, AiDefectSeverity } from '@solecheck/contracts';

const SEVERITY_LABELS: Readonly<Record<AiDefectSeverity, string>> = {
  minor: 'drobná',
  moderate: 'střední',
  major: 'výrazná',
};

export function severityLabel(defect: AiCardDefect): string {
  return SEVERITY_LABELS[defect.severity];
}

/** Rounded down: 99,9 % must not read as certainty (design.md § 11.1). */
export function authenticityPercent(pct: number): number {
  return Math.floor(pct);
}
