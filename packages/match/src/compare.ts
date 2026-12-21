import { areNicknameForms } from './nicknames.ts';
import { isInitial } from './normalize.ts';
import { phoneticKey } from './phonetic.ts';
import { jaroWinkler } from './similarity.ts';

/** How two tokens were found to agree, strongest first. */
export type Agreement = 'exact' | 'nickname' | 'phonetic' | 'initial' | 'fuzzy' | 'none';

export interface TokenComparison {
  readonly score: number;
  readonly how: Agreement;
}

export type TokenKind = 'given' | 'surname';

const NONE: TokenComparison = { score: 0, how: 'none' };

/**
 * Compares two folded tokens. Scores are fixed per level so that results stay explainable:
 * exact 1, nickname 0.95 (given names only), phonetic 0.92, initial 0.8, a near spelling up to 0.9.
 * A near spelling must start with the same sound: "Fernández" is not a slip of "Hernández".
 */
export function compareTokens(a: string, b: string, kind: TokenKind): TokenComparison {
  if (a === b) return { score: 1, how: 'exact' };
  if (isInitial(a) || isInitial(b)) {
    return b.startsWith(a.charAt(0)) ? { score: 0.8, how: 'initial' } : NONE;
  }
  if (kind === 'given' && areNicknameForms(a, b)) return { score: 0.95, how: 'nickname' };

  const aKey = phoneticKey(a);
  const bKey = phoneticKey(b);
  if (aKey === bKey) return { score: 0.92, how: 'phonetic' };

  const similarity = jaroWinkler(aKey, bKey);
  if (bKey.startsWith(aKey.charAt(0)) && similarity >= 0.88)
    return { score: round(similarity * 0.9), how: 'fuzzy' };
  return { score: round(similarity * 0.6), how: 'none' };
}

/**
 * Compares two multi-token phrases ("María Guadalupe" and "Lupe") by pairing tokens one to one,
 * best pairs first, and averaging over the shorter phrase: a name with more parts on one side is
 * not penalised, a part that disagrees with its pair is. The agreement reported is the weakest of
 * the pairs that count.
 */
export function comparePhrases(a: readonly string[], b: readonly string[], kind: TokenKind): TokenComparison {
  if (a.length === 0 || b.length === 0) return NONE;

  const pairs: { i: number; j: number; comparison: TokenComparison }[] = [];
  a.forEach((tokenA, i) => {
    b.forEach((tokenB, j) => pairs.push({ i, j, comparison: compareTokens(tokenA, tokenB, kind) }));
  });
  pairs.sort((x, y) => y.comparison.score - x.comparison.score);

  const usedA = new Set<number>();
  const usedB = new Set<number>();
  const chosen: TokenComparison[] = [];
  const wanted = Math.min(a.length, b.length);
  for (const pair of pairs) {
    if (chosen.length === wanted) break;
    if (usedA.has(pair.i) || usedB.has(pair.j)) continue;
    usedA.add(pair.i);
    usedB.add(pair.j);
    chosen.push(pair.comparison);
  }

  const score = round(chosen.reduce((sum, c) => sum + c.score, 0) / chosen.length);
  const weakest = chosen.reduce((w, c) => (c.score < w.score ? c : w));
  return { score, how: weakest.how };
}

export function round(value: number): number {
  return Math.round(value * 100) / 100;
}
