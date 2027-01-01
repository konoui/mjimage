import { OP, Type, Tile } from "../core";
import { MutableCounts } from "./counts";
import { Hand } from "./hand";
import { GroupingsMemo, shantenOf, standardShantenOf } from "./shanten";
import { forHand } from "./tile";

export interface SerializedTileAnalysis {
  tile: string;
  effectiveTiles: readonly string[];
  shanten: number;
}

/**
 * 打牌した場合の有効牌の情報を表す。
 */
export interface TileAnalysis {
  /**
   * 想定する打牌を表す。
   */
  tile: Tile;
  /**
   * 打牌した場合の有効牌を表す。
   */
  effectiveTiles: readonly Tile[];
  /**
   * 打牌し有効牌を引いた場合のシャンテン数を表す。
   * 多くの場合、現在のシャンテン数 -1 となる。
   */
  shanten: number;
}

/**
 * ツモ後の14枚の手配から、シャンテン数が最小になる打牌候補の配列を返す。
 * choices は、通常なら hand.hands を指定する。ただし、リーチしている場合は打牌が限られているので choices で制限する。
 */
export const calcEffectiveTiles = (
  hand: Hand,
  choices: readonly Tile[],
  options?: {
    arrangeRed?: boolean;
    standardTypeOnly?: boolean;
  },
): readonly TileAnalysis[] => {
  if (choices.length == 0) throw new Error(`no tiles available to discard`);
  const w = MutableCounts.of(hand);
  const map = new Map<string, TileAnalysis>();
  let minShanten = Number.POSITIVE_INFINITY;
  const shantenFn = shantenFnOf(options);
  const memo: GroupingsMemo = new Map();
  // 同じ牌はどれを切っても結果が同じなので、1 つに畳む。
  const uniqueChoices = new Map(choices.map((t) => [t.toString(), t]));
  for (const t of uniqueChoices.values()) {
    const c = w.without([t], () =>
      // 1 枚引いて減るシャンテン数は高々 1 なので、最小に届かない打牌は調べない。
      shantenFn(w, memo) - 1 > minShanten
        ? null
        : effectiveTilesOf(w, options, memo),
    );
    if (c == null || c.shanten > minShanten) continue;
    if (c.shanten < minShanten) {
      map.clear();
      minShanten = c.shanten;
    }
    // convert 0 and remove operators
    // arrangeRed の場合は赤も通常の牌として扱うため、赤の印を残さない。
    const keepRed = !options?.arrangeRed && t.has(OP.RED);
    const tile = t.clone({ removeAll: true, add: keepRed ? OP.RED : [] });
    map.set(tile.toString(), { ...c, tile });
  }
  return Array.from(map.values());
};

const shantenFnOf = (options?: { standardTypeOnly?: boolean }) =>
  options?.standardTypeOnly ? standardShantenOf : shantenOf;

/**
 * ツモ前の13枚の手配から、有効牌の一覧とシャンテン数を返す
 * シャンテン数は有効牌を引いた場合の値となる。多くの場合、現在のシャンテン数 -1 となる。
 */
export const getEffectiveTiles = (
  hand: Hand,
  options?: {
    standardTypeOnly?: boolean;
    typeFilter?: readonly Type[];
  },
) => effectiveTilesOf(MutableCounts.of(hand), options);

const effectiveTilesOf = (
  w: MutableCounts,
  options?: {
    standardTypeOnly?: boolean;
    typeFilter?: readonly Type[];
  },
  memo: GroupingsMemo = new Map(),
) => {
  const shantenFn = shantenFnOf(options);
  let r = Number.POSITIVE_INFINITY;
  let effectiveTiles: Tile[] = [];

  for (const [t, n] of forHand({
    skipBack: true,
    filterBy: options?.typeFilter,
  })) {
    if (w.get(t, n) >= 4) continue;
    const tile = new Tile(t, n);
    const s = w.with([tile], () => shantenFn(w, memo));

    if (s < r) {
      r = s;
      effectiveTiles = [tile];
    } else if (s == r) effectiveTiles.push(tile);
  }
  return {
    shanten: r,
    effectiveTiles: effectiveTiles,
  };
};
