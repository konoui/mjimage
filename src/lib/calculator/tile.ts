import { TERMINAL_NUMBERS, TILE_NUMBERS, TYPE, Type, Tile } from "../core";

/** 牌種と数字の組。forHand が返す並びの要素。 */
type TileKey = readonly [Type, number];

const buildKeys = (types: readonly Type[]): readonly TileKey[] =>
  types.flatMap((t) =>
    TILE_NUMBERS[t]
      // 数牌の 0 は赤 5 の別名なので、数字としては回さない
      .filter((n) => n != 0 || t == TYPE.BACK)
      .map((n) => [t, n] as const),
  );

// 探索の内側から何度も呼ばれるため、呼び出しごとに作り直さず使い回す。
const ALL_KEYS = buildKeys(Object.values(TYPE));
const ALL_KEYS_NO_BACK = ALL_KEYS.filter(([t]) => t != TYPE.BACK);

/** 老頭牌（数牌の 1・9）なら true を返す。数字だけを見ると 1z（東）も含んでしまう。 */
export const isTerminal = (v: { readonly t: Type; readonly n: number }) =>
  v.t != TYPE.Z && TERMINAL_NUMBERS.includes(v.n);

/** 么九牌（老頭牌と字牌）なら true を返す。 */
export const isOrphan = (v: { readonly t: Type; readonly n: number }) =>
  v.t == TYPE.Z || isTerminal(v);

/** 么九牌の 13 種。 */
export const ORPHAN_KEYS: readonly TileKey[] = ALL_KEYS_NO_BACK.filter(
  ([t, n]) => isOrphan({ t, n }),
);

/**
 * 全ての牌を順番に返す。値域は TILE_NUMBERS から導く。
 * 返す配列は使い回すので、呼び出し側で書き換えてはならない。
 */
export const forHand = (options?: {
  skipBack?: boolean;
  filterBy?: readonly Type[];
}): readonly TileKey[] => {
  const keys = options?.skipBack ? ALL_KEYS_NO_BACK : ALL_KEYS;
  const filterBy = options?.filterBy ?? [];
  if (filterBy.length == 0) return keys;
  // 並びは指定した順に従う。牌種を絞るのは外からの指定だけで、探索の内側からは呼ばれない。
  return filterBy.flatMap((t) => keys.filter(([k]) => k == t));
};

/**
 * ドラ表示牌を入力としてドラの牌を返す
 */
export const toDora = (doraIndicator: Tile) => {
  const n = doraIndicator.n;
  const t = doraIndicator.t;
  if (t == TYPE.Z) {
    if (n == 4) return new Tile(t, 1);
    else if (n == 7) return new Tile(t, 5);
  }
  return new Tile(t, (n % 9) + 1);
};
