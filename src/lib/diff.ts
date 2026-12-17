export interface DiffToken {
  text: string;
  changed: boolean;
}

/** Token-level LCS diff of two texts; tokens outside the common subsequence are marked changed. */
export function diffTokens(a: string, b: string): [DiffToken[], DiffToken[]] {
  const ta = a.split(/(\s+)/).filter(Boolean);
  const tb = b.split(/(\s+)/).filter(Boolean);
  const n = ta.length;
  const m = tb.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = ta[i] === tb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const outA: DiffToken[] = [];
  const outB: DiffToken[] = [];
  let i = 0;
  let j = 0;
  const ws = (s: string): boolean => /^\s+$/.test(s);
  while (i < n && j < m) {
    if (ta[i] === tb[j]) {
      outA.push({ text: ta[i++], changed: false });
      outB.push({ text: tb[j++], changed: false });
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      outA.push({ text: ta[i], changed: !ws(ta[i++]) });
    } else {
      outB.push({ text: tb[j], changed: !ws(tb[j++]) });
    }
  }
  while (i < n) outA.push({ text: ta[i], changed: !ws(ta[i++]) });
  while (j < m) outB.push({ text: tb[j], changed: !ws(tb[j++]) });
  return [outA, outB];
}
