export const pct = (n: number, dp = 0): string => `${(n * 100).toFixed(dp)}%`;
export const ms = (n: number): string => (n >= 10_000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n).toLocaleString('en-US')} ms`);
export const usd = (n: number): string => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
export const int = (n: number): string => Math.round(n).toLocaleString('en-US');

/** Categorical palettes: assigned by position, checked for contrast on white. */
export const MODEL_COLORS = ['#4f46e5', '#c2410c', '#0f766e'];
export const MODE_COLORS = ['#be123c', '#d97706', '#7c3aed', '#0369a1', '#64748b'];
