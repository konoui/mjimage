import { HONOR_NUMBERS, TYPE, Type, Tile } from "../core";
import { MutableCounts } from "./counts";
import { Hand } from "./hand";
import { ORPHAN_KEYS, forHand } from "./tile";

/**
 * シャンテン数を返す。作業用の写しを受け取る版。
 * 探索は写しを書き換えながら進むが、呼び出しの前後で内容は変わらない。
 */
export const shantenOf = (w: MutableCounts, memo?: GroupingsMemo) =>
  Math.min(sevenPairsOf(w), thirteenOrphansOf(w), standardShantenOf(w, memo));

const sevenPairsOf = (w: MutableCounts) => {
  if (w.called > 0) return Number.POSITIVE_INFINITY;
  let nPairs = 0;
  let nIsolated = 0;
  for (const [t, n] of forHand({ skipBack: true })) {
    if (w.get(t, n) >= 2) nPairs++;
    if (w.get(t, n) == 1) nIsolated++;
  }

  if (nPairs > 7) nPairs = 7;
  if (nPairs + nIsolated >= 7) nIsolated = 7 - nPairs;
  return 13 - 2 * nPairs - nIsolated;
};

const thirteenOrphansOf = (w: MutableCounts) => {
  if (w.called > 0) return Number.POSITIVE_INFINITY;
  let nOrphans = 0;
  let nPairs = 0;
  for (const [t, n] of ORPHAN_KEYS) {
    if (w.get(t, n) >= 1) nOrphans++;
    if (w.get(t, n) >= 2) nPairs++;
  }
  return nPairs >= 1 ? 12 - nOrphans : 13 - nOrphans;
};

/**
 * 手牌を「面子・ブロック候補・浮き牌」の数に均した形。
 * 標準形のシャンテン数はこれだけから決まる。
 *
 * - sets:     完成した面子（順子・刻子）の数
 * - partials: あと 1 枚で面子になる組（搭子・対子）の数
 * - isolated: どちらにもならない浮き牌の数
 * - hasPair:  雀頭を別に取ってあるか（雀頭の 2 枚は上の 3 つに数えない）
 */
interface Grouping {
  readonly sets: number;
  readonly partials: number;
  readonly isolated: number;
  readonly hasPair: boolean;
}

/**
 * 数牌の一つの種類から取れる、意味の違う 2 通りの分け方。
 *
 * 面子を最大に取る分け方が常に最善とは限らない（面子を 1 つ諦めて
 * ブロック候補を 2 つ残す方が近いことがある）ため、両方を残して
 * 最後にシャンテン数が小さい方を採る。
 */
interface Groupings {
  /** 浮き牌が最も少ない分け方 */
  readonly fewestIsolated: Grouping;
  /** 面子が最も多い分け方 */
  readonly mostSets: Grouping;
}

const EMPTY: Grouping = {
  sets: 0,
  partials: 0,
  isolated: 0,
  hasPair: false,
};

const addGroupings = (a: Grouping, b: Grouping): Grouping => ({
  sets: a.sets + b.sets,
  partials: a.partials + b.partials,
  isolated: a.isolated + b.isolated,
  hasPair: a.hasPair || b.hasPair,
});

const withSet = (g: Grouping): Grouping => ({ ...g, sets: g.sets + 1 });

/** 浮き牌が少ない方を良しとする。同じなら組が少ない方（面子に寄っている方）。 */
const hasFewerIsolated = (a: Grouping, b: Grouping) =>
  a.isolated < b.isolated ||
  (a.isolated == b.isolated && a.partials < b.partials);

/** 面子が多い方を良しとする。同じなら組が多い方。 */
const hasMoreSets = (a: Grouping, b: Grouping) =>
  a.sets > b.sets || (a.sets == b.sets && a.partials > b.partials);

/** 面子を 1 つ取った候補を、それぞれの観点で今の best と比べて残す。 */
const pickBetter = (best: Groupings, taken: Groupings): Groupings => {
  const fewestIsolated = withSet(taken.fewestIsolated);
  const mostSets = withSet(taken.mostSets);
  return {
    fewestIsolated: hasFewerIsolated(fewestIsolated, best.fewestIsolated)
      ? fewestIsolated
      : best.fewestIsolated,
    mostSets: hasMoreSets(mostSets, best.mostSets)
      ? mostSets
      : best.mostSets,
  };
};

/**
 * 一つの種類の枚数の並びごとに、求めた分け方を控えたもの。
 * 1 枚ずつ差し替えながら何度も計算する側が渡すと、枚数の変わらない種類を探索し直さずに済む。
 * 並びだけで答えが決まるので古くならない。一連の計算が終われば捨てる。
 */
export type GroupingsMemo = Map<string, readonly Grouping[]>;

/**
 * 標準形のシャンテン数を返す。作業用の写しを受け取る版。
 * 牌種ごとの分け方は互いに影響しないので、別々に求めてから組み合わせる。
 */
export const standardShantenOf = (w: MutableCounts, memo?: GroupingsMemo) => {
  let totals: readonly Grouping[] = [{ ...EMPTY, sets: w.called }];
  // 候補が複数になるのは主に数牌なので、途中の組み合わせを増やさないよう後に回す。
  for (const t of [TYPE.Z, TYPE.BACK, TYPE.M, TYPE.P, TYPE.S])
    totals = combineGroupings(totals, groupingsOf(w, t, memo));
  return Math.min(...totals.map(shantenOfGrouping));
};

/** 候補を 1 つずつ選んで足し合わせた、全ての組み合わせを返す。雀頭は 1 つまで。 */
const combineGroupings = (as: readonly Grouping[], bs: readonly Grouping[]) => {
  const ret: Grouping[] = [];
  for (const a of as)
    for (const b of bs)
      if (!(a.hasPair && b.hasPair)) ret.push(addGroupings(a, b));
  return ret;
};

/**
 * 一つの種類から取れる分け方の候補を返す。
 * 雀頭を取らない場合と、対子になる牌それぞれを雀頭に取った場合を並べる。
 */
const groupingsOf = (
  w: MutableCounts,
  t: Type,
  memo?: GroupingsMemo,
): readonly Grouping[] => {
  const key = `${t}${t == TYPE.BACK ? w.back : w.tiles[t].join("")}`;
  const found = memo?.get(key);
  if (found != null) return found;

  const ret = [...groupingsWithoutPair(w, t)];
  for (const [, n] of forHand({ filterBy: [t] })) {
    if (w.get(t, n) < 2) continue;
    const rest = w.without(new Array(2).fill(new Tile(t, n)), () =>
      groupingsWithoutPair(w, t),
    );
    ret.push(...rest.map((g) => ({ ...g, hasPair: true })));
  }
  memo?.set(key, ret);
  return ret;
};

/** 一つの種類の、雀頭を取らない分け方の候補を返す。 */
const groupingsWithoutPair = (
  w: MutableCounts,
  t: Type,
): readonly Grouping[] => {
  if (t == TYPE.Z) return [honorGrouping(w)];
  if (t == TYPE.BACK) return [backGrouping(w)];
  const { fewestIsolated, mostSets } = numberTilePatterns(w, t);
  return fewestIsolated == mostSets ? [mostSets] : [fewestIsolated, mostSets];
};

/** 字牌は順子にならないので、枚数だけで分け方が決まる。 */
const honorGrouping = (w: MutableCounts): Grouping => {
  let sets = 0;
  let partials = 0;
  let isolated = 0;
  for (const n of HONOR_NUMBERS) {
    const count = w.get(TYPE.Z, n);
    if (count >= 3) sets++;
    else if (count == 2) partials++;
    else if (count == 1) isolated++;
  }
  return { ...EMPTY, sets, partials, isolated };
};

/** 裏牌は「種類の分からない同じ牌」として 3 枚ずつ面子にする。 */
const backGrouping = (w: MutableCounts): Grouping => {
  const count = w.back;
  const rest = count % 3;
  return {
    ...EMPTY,
    sets: Math.floor(count / 3),
    partials: rest == 2 ? 1 : 0,
    isolated: rest == 1 ? 1 : 0,
  };
};

/**
 * 数牌の一つの種類について、n 以降の牌の分け方を返す。
 * 面子を取る場合と取らない場合を両方試し、観点ごとに良い方を残す。
 */
const numberTilePatterns = (
  w: MutableCounts,
  t: typeof TYPE.M | typeof TYPE.S | typeof TYPE.P,
  n = 1,
): Groupings => {
  if (n > 9) return groupRemainingTiles(w, t);

  // 面子を取らずに次の数字へ進んだ場合
  let best = numberTilePatterns(w, t, n + 1);

  // 順子を取る場合
  if (n <= 7 && w.get(t, n) > 0 && w.get(t, n + 1) > 0 && w.get(t, n + 2) > 0) {
    const taken = w.without(
      [new Tile(t, n), new Tile(t, n + 1), new Tile(t, n + 2)],
      () => numberTilePatterns(w, t, n),
    );
    best = pickBetter(best, taken);
  }

  // 刻子を取る場合
  if (w.get(t, n) >= 3) {
    const taken = w.without(new Array(3).fill(new Tile(t, n)), () =>
      numberTilePatterns(w, t, n),
    );
    best = pickBetter(best, taken);
  }
  return best;
};

/**
 * 面子を取り終えた後に残った牌を、隣り合う塊ごとに組と浮き牌へ均す。
 * 面子は残っていないので、2 つの観点で違いは出ない。
 */
const groupRemainingTiles = (w: MutableCounts, t: Type): Groupings => {
  let partials = 0;
  let isolated = 0;
  let nTiles = 0;

  for (let n = 1; n <= 9; n++) {
    nTiles += w.get(t, n);
    if (n <= 7 && w.get(t, n + 1) == 0 && w.get(t, n + 2) == 0) {
      partials += nTiles >> 1;
      isolated += nTiles % 2;
      nTiles = 0;
    }
  }

  partials += nTiles >> 1;
  isolated += nTiles % 2;

  const g: Grouping = { ...EMPTY, partials, isolated };
  return { fewestIsolated: g, mostSets: g };
};

/**
 * 分け方からシャンテン数を出す。
 * 手牌に置けるのは雀頭 1 つと 4 ブロックまでなので、溢れた分は下の種類へ落とす。
 */
const shantenOfGrouping = (g: Grouping) => {
  // 雀頭を別に確保しているなら残りは 4 ブロック、していないなら雀頭候補の分だけ 1 つ多く数える。
  const maxBlocks = g.hasPair ? 4 : 5;

  let { sets, partials, isolated } = g;

  if (sets > 4) {
    partials += sets - 4;
    sets = 4;
  }
  if (sets + partials > 4) {
    isolated += sets + partials - 4;
    partials = 4 - sets;
  }
  if (sets + partials + isolated > maxBlocks) {
    isolated = maxBlocks - sets - partials;
  }
  if (g.hasPair) partials++;

  return 13 - sets * 3 - partials * 2 - isolated;
};

/**
 * 手牌のシャンテン数を計算する。
 * 計算のたびに手牌から枚数表の写しを取るので、手牌には触れない。
 */
export class ShantenCalculator {
  private readonly hand: Hand;
  constructor(hand: Hand) {
    this.hand = hand;
  }
  /**
   * シャンテン数を返す。
   */
  calc() {
    return shantenOf(MutableCounts.of(this.hand));
  }
  /**
   * 七対子のシャンテン数を返す。
   */
  sevenPairs() {
    return sevenPairsOf(MutableCounts.of(this.hand));
  }
  /**
   * 国士無双のシャンテン数を返す。
   */
  thirteenOrphans() {
    return thirteenOrphansOf(MutableCounts.of(this.hand));
  }
  /**
   * 標準形のシャンテン数を返す。
   */
  standardType() {
    return standardShantenOf(MutableCounts.of(this.hand));
  }
}
