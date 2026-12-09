const n = (v: number) => v.toLocaleString("en-IN");
export const percentOf = (done: number, total: number) => (total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 0);

/** "Making 37 of 212 score sheets" */
export const exportStage = (done: number, total: number, noun: string) => `Making ${n(done)} of ${n(total)} ${noun}`;
export const withPercent = (stage: string, pct: number) => `${stage} · ${Math.round(pct)}%`;
