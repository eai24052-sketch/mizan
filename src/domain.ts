export const CREDITS = 100;
export type Votes = Record<string, number>;

/** Quadratic voting: n votes for one sector cost n x n points, so strong support is possible but expensive */
export const cost = (votes: Votes) => Object.values(votes).reduce((sum, n) => sum + n * n, 0);

export function checkBallot(votes: Votes, sectors: string[]) {
  if (Object.keys(votes).some(id => !sectors.includes(id))) return 'قطاع غير معروف';
  if (Object.values(votes).some(n => !Number.isInteger(n) || n < 0)) return 'عدد أصوات غير صحيح';
  if (cost(votes) === 0) return 'أعطِ صوتاً واحداً على الأقل';
  if (cost(votes) > CREDITS) return `رصيدك ${CREDITS} نقطة فقط`;
  return null;
}
export function tally(ballots: Votes[], sectors: string[]) {
  const totals = sectors.map(id => ballots.reduce((sum, b) => sum + (b[id] ?? 0), 0));
  const all = totals.reduce((a, b) => a + b, 0);
  return sectors.map((id, i) => ({ id, votes: totals[i]!, share: all ? totals[i]! / all : 0 }));
}
/** Money running ahead of work is the signal an auditor looks for */
export function risk(p: { cost: number; spent: number; progress: number }): 'fine' | 'watch' | 'high' {
  const gap = (p.spent / p.cost) * 100 - p.progress;
  return gap > 20 ? 'high' : gap > 8 ? 'watch' : 'fine';
}
