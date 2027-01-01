import {
  HONOR_NUMBERS,
  OP,
  TYPE,
  Type,
  Tile,
  BlockPair,
  Block,
  BlockIsolated,
  BlockThree,
  BlockRun,
  BlockHand,
  is5Tile,
} from "../core";
import { MutableCounts, tilesOf } from "./counts";
import { Hand } from "./hand";
import {
  buildBlockKey,
  findTilePositions,
  replaceTiles,
} from "./block-util";
import { ORPHAN_KEYS, forHand } from "./tile";

/**
 * あがりの形になりうる手牌の構成の配列を返す。あがり牌は考慮されない。
 * 探索は作業用の写しの上で行われるので、手牌には触れない。
 */
export const decompose = (
  w: MutableCounts,
  called: readonly Block[],
): readonly (readonly Block[])[] => [
  ...decomposeSevenPairs(w),
  ...decomposeThirteenOrphans(w),
  ...decomposeNineGates(w),
  ...decomposeStandard(w, called),
];

/**
 * 七対子のあがり形となりうる手牌の構成の配列を返す。最大で要素は 1 となる。
 */
export const decomposeSevenPairs = (
  w: MutableCounts,
): readonly (readonly Block[])[] => {
  if (w.called > 0) return [];
  const ret: Block[] = [];
  for (const [t, n] of forHand({ skipBack: true })) {
    const count = w.get(t, n);
    if (count == 0) continue;
    else if (count == 2) {
      // red に対応するため dec した tile を使用する
      w.without(new Array(2).fill(new Tile(t, n)), (tiles) => {
        ret.push(new BlockPair(tiles[0], tiles[1]));
      });
    } else return [];
  }

  return [ret];
};

/**
 * 国士無双のあがり形となりうる手牌の構成の配列を返す。
 */
export const decomposeThirteenOrphans = (
  w: MutableCounts,
): readonly (readonly Block[])[] => {
  const ret: Block[] = [];
  let foundPairs = false;
  for (const [t, n] of ORPHAN_KEYS) {
    if (w.get(t, n) == 1) ret.push(new BlockIsolated(new Tile(t, n)));
    else if (w.get(t, n) == 2 && !foundPairs) {
      ret.unshift(new BlockPair(new Tile(t, n), new Tile(t, n)));
      foundPairs = true;
    } else return [];
  }
  return [ret];
};

/**
 * 九蓮宝燈のあがり形となりうる手牌の構成の配列を返す。
 * 待ちの形を取り出せないため、手牌 14 枚を 1 ブロックのままにする。
 */
export const decomposeNineGates = (
  w: MutableCounts,
): readonly (readonly Block[])[] => {
  // 1112345678999 に同じ色の牌を 1 枚足した形。足す牌は 1〜9 のどれでもよい。
  const isNineGates = [TYPE.M, TYPE.P, TYPE.S].some(
    (t) =>
      w.sum(t) == 14 &&
      [3, 1, 1, 1, 1, 1, 1, 1, 3].every((min, i) => w.get(t, i + 1) >= min),
  );
  return isNineGates ? [[new BlockHand(tilesOf(w))]] : [];
};

/**
 * 標準形のあがり形となりうる手牌の構成の配列を返す。
 */
export const decomposeStandard = (
  w: MutableCounts,
  called: readonly Block[],
): readonly (readonly Block[])[] => {
  const ret: (readonly Block[])[] = [];
  for (const [t, n] of forHand()) {
    if (w.get(t, n) >= 2) {
      const tile = new Tile(t, n);
      // 赤を含む 5 が 3 枚以上あると、赤を頭に使う形と面子に使う形の両方があり、あがり牌が 5 や r5 のとき待ちの形が変わる。
      // e.g. 55r567s は、[5r5s, 567s] と [55s, r567s] になる。r5s であがれば前者は単騎、後者は両面になる。
      // 2 枚だけのときは、without が最後の 5 を赤に解決するので [5, 5] だけで足りる。
      const heads =
        n == 5 && w.get(t, 0) > 0 && w.get(t, n) >= 3
          ? [
              [tile, new Tile(t, n, [OP.RED])],
              [tile, tile],
            ]
          : [[tile, tile]];
      // 1. calc all cases without two pairs
      // 2. remove non five blocks
      // 3. add two pairs to the head
      const v = heads.flatMap((head) =>
        w.without(head, (tiles) =>
          allBlockCombinations(w, called)
            .filter((arr) => arr.length == 4)
            .map((arr) => [new BlockPair(tiles[0], tiles[1]), ...arr]),
        ),
      );
      ret.push(...v);
    }
  }

  return ret;
};

/**
 * 晒したブロックを含む、あがり形の面子の組み合わせを全て返す。頭は含まない。
 */
export const allBlockCombinations = (
  w: MutableCounts,
  called: readonly Block[],
): readonly (readonly Block[])[] => {
  // [["123m", "123m"], ["222m", "333m"]]
  // [["123s", "123s"]]
  // result: [["123m", "123m", "123s", "123s"], ["111m", "333m", "123s", "123s"]]
  //
  // 並べ替えは組み合わせの数には影響しない（積の順序が変わるだけ）。効くのは
  // 出来上がる構成のブロックの並び順で、それは WinResult.hand としてそのまま外へ出る。
  // TODO 何のための並び順なのかは不明。外してもテストは通るが、利用側が並び順に
  // 依存していないことを確かめられていないため、いまは残している。
  const groups = [
    addRedPatterns(w, TYPE.M, combinationsOfNumType(w, TYPE.M)),
    addRedPatterns(w, TYPE.P, combinationsOfNumType(w, TYPE.P)),
    addRedPatterns(w, TYPE.S, combinationsOfNumType(w, TYPE.S)),
    combinationsOfHonors(w),
    combinationsOfBacks(w),
    [called],
  ].sort((a, b) => b.length - a.length);
  // combine all patterns
  return groups.reduce<readonly (readonly Block[])[]>(
    (acc, group) =>
      group.length === 0
        ? acc // 空の配列があればそのまま acc を返す
        : acc.flatMap((p) => group.map((choice) => [...p, ...choice])),
    [[]],
  );
};

/**
 * 裏牌から作れる面子の組み合わせを返す。
 * 裏牌は「種類の分からない同じ牌」として扱う（万能牌ではない）。
 */
const combinationsOfBacks = (
  w: MutableCounts,
): readonly (readonly Block[])[] => {
  if (w.back < 3) return [];
  const p = new Tile(TYPE.BACK, 0);
  return [Array(Math.floor(w.back / 3)).fill(new BlockThree([p, p, p]))];
};

/**
 * 字牌から作れる面子の組み合わせを返す。字牌は順子にならないので刻子だけ。
 */
const combinationsOfHonors = (
  w: MutableCounts,
): readonly (readonly Block[])[] => {
  const z: Block[] = [];
  for (const n of HONOR_NUMBERS) {
    if (w.get(TYPE.Z, n) == 0) continue;
    else if (w.get(TYPE.Z, n) != 3) return [];
    const p = new Tile(TYPE.Z, n);
    z.push(new BlockThree([p, p, p]));
  }
  return z.length == 0 ? [] : [z];
};

/**
 * 一つの手牌の構成において、赤牌ごとの手牌（晒したブロックを含まない）の構成を生成する。
 */
const addRedPattern = (
  t: Type,
  hand: readonly Block[],
): readonly (readonly Block[])[] => {
  const nonRed = new Tile(t, 5);
  const red = new Tile(t, 5, [OP.RED]);
  const isRed = (v: Tile) => is5Tile(v) && v.has(OP.RED);

  // red は 1 枚しかないので位置は 1 つに定まる。
  const redPosition = findTilePositions(hand, isRed).at(0);
  // 赤が面子に入らず余った組み合わせ。4 面子に届かないので後で捨てられる。
  if (redPosition == null) return [hand];
  const redBlock = hand[redPosition[0]];

  // 一つのブロックに red と non red がある場合（BlockThree）は入れ替えても同じ形になる。
  const nonRedPositions = findTilePositions(
    hand,
    (v, b) => is5Tile(v) && !v.has(OP.RED) && !b.tiles.some(isRed),
  );

  // 5 と r5 に入れ替えたパータンを生成する
  const newHands: (readonly Block[])[] = [hand];
  for (const position of nonRedPositions) {
    // 345 と 34r5 は入れ変えても同じ
    if (buildBlockKey(hand[position[0]]) == buildBlockKey(redBlock)) continue;
    newHands.push(
      replaceTiles(hand, [
        [position, () => red],
        [redPosition, () => nonRed],
      ]),
    );
  }
  return newHands;
};

/**
 * 全ての手牌の構成において、赤牌ごとの手牌（晒したブロックを含まない）の構成を生成する。
 */
const addRedPatterns = (
  w: MutableCounts,
  t: Type,
  hands: readonly (readonly Block[])[],
) => {
  if (!(w.get(t, 0) > 0 && w.get(t, 5) >= 2)) return hands;
  return hands.flatMap((hand) => addRedPattern(t, hand));
};

/**
 * 数牌の一つの種類について、面子の組み合わせを全て返す。
 */
export const combinationsOfNumType = (
  w: MutableCounts,
  t: typeof TYPE.M | typeof TYPE.S | typeof TYPE.P,
  n: number = 1,
): readonly (readonly Block[])[] => {
  if (n > 9) return [];

  if (w.get(t, n) == 0) {
    return combinationsOfNumType(w, t, n + 1);
  }

  // tiles を 1 つの面子として抜き、残りの組み合わせそれぞれの先頭に置く。
  // 先頭に置くのは再帰で内側から組み上がるため（111333m では先に 333m ができる）。
  const take = (
    tiles: readonly Tile[],
    newBlock: new (tiles: readonly [Tile, Tile, Tile]) => Block,
  ) =>
    w.without(tiles, ([t1, t2, t3]) => {
      const block = new newBlock([t1, t2, t3]);
      const nested = combinationsOfNumType(w, t, n);
      return nested.length == 0
        ? [[block]]
        : nested.map((arr) => [block, ...arr]);
    });

  const ret: (readonly Block[])[] = [];
  const tile = new Tile(t, n);
  if (n <= 7 && w.get(t, n + 1) > 0 && w.get(t, n + 2) > 0)
    ret.push(...take([tile, new Tile(t, n + 1), new Tile(t, n + 2)], BlockRun));
  if (w.get(t, n) == 3) ret.push(...take([tile, tile, tile], BlockThree));
  return ret;
};

/**
 * 手牌をあがりの形に分解する。
 * 計算のたびに手牌から枚数表の写しを取るので、手牌には触れない。
 */
export class BlockCalculator {
  hand: Hand;
  constructor(hand: Hand) {
    this.hand = hand;
  }

  /**
   * あがりの形になりうる手牌の構成の配列を返す。
   * 最後のあがり牌によっては、標準形でもカンチャン、リャンメンなど複数の構成になりうるのでその全てを返す。
   */
  calc(lastTile: Tile): readonly (readonly Block[])[] {
    return this.markedHands(
      decompose(MutableCounts.of(this.hand), this.hand.called),
      lastTile,
    );
  }

  /**
   * あがりの形になりうる手牌の構成の配列に対して、最後のあがり牌を考慮したあがりの形になりうる手牌の構成の配列を返す。
   */
  markedHands(
    hands: readonly (readonly Block[])[],
    lastTile: Tile,
  ): readonly (readonly Block[])[] {
    return hands.flatMap((hand) => this.markedHand(hand, lastTile));
  }

  /**
   * あがりの形になりうる手牌の構成に対して、最後のあがり牌を考慮したあがりの形になりうる手牌の構成の配列を返す。
   */
  markedHand(
    hand: readonly Block[],
    lastTile: Tile,
  ): readonly (readonly Block[])[] {
    if (hand.length == 0) return [];
    const op = lastTile.has(OP.RON)
      ? OP.RON
      : lastTile.has(OP.TSUMO) || this.hand.drawn != null
        ? OP.TSUMO
        : OP.RON;

    // 晒したブロックにあがり牌の印は付かない。
    const positions = findTilePositions(
      hand,
      (t, b) =>
        !b.isCalled() &&
        t.equals(lastTile) &&
        lastTile.has(OP.RED) == t.has(OP.RED),
    );

    if (positions.length == 0)
      throw new Error(
        `tile ${lastTile.toString()} not found in hand: ${hand.toString()}`,
      );

    // あがり牌がどのブロックに属するかで待ちの形が変わるので、位置ごとに 1 つ返す。
    return positions.map((position) =>
      replaceTiles(hand, [[position, (t) => t.clone({ add: op })]]),
    );
  }

  /**
   * 現在の手牌において、七対子のあがり形となりうる手牌の構成の配列を返す。
   * あがり牌は考慮されない。最大で要素は 1 となる。
   */
  sevenPairs(): readonly (readonly Block[])[] {
    return decomposeSevenPairs(MutableCounts.of(this.hand));
  }

  /**
   * 現在の手牌において、国士無双のあがり形となりうる手牌の構成の配列を返す。
   * あがり牌は考慮されない。
   */
  thirteenOrphans(): readonly (readonly Block[])[] {
    return decomposeThirteenOrphans(MutableCounts.of(this.hand));
  }

  /**
   * 現在の手牌において、九蓮宝燈のあがり形となりうる手牌の構成の配列を返す。
   * あがり牌は考慮されない。
   */
  nineGates(): readonly (readonly Block[])[] {
    return decomposeNineGates(MutableCounts.of(this.hand));
  }

  /**
   * 現在の手牌において、標準形のあがり形となりうる手牌の構成の配列を返す。
   * あがり牌は考慮されない。
   */
  standardType(): readonly (readonly Block[])[] {
    return decomposeStandard(MutableCounts.of(this.hand), this.hand.called);
  }
}
