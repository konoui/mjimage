import { BLOCK, DRAGON_NUMBERS, TYPE, Block, Tile } from "../core";
import { assert } from "../assert";
import { getWinningTileBlockType, isTsumo } from "./block-util";
import { isOrphan } from "./tile";
import { WINNING_TILE_BLOCK_TYPE } from "./types";

/**
 * 手牌の構成から符を計算する。
 *
 * あがり牌を含むブロックと雀頭がある構成（七対子・標準形）を前提とする。
 * 国士無双と九蓮宝燈はここへ来ない（役満が成立した時点で通常役を評価しないため）。
 */
export const calcFu = (
  h: readonly Block[],
  ctx: { myWind: Tile; roundWind: Tile; isCalled: boolean },
) => {
  if (h.length == 7) return 25;

  const base = 20;
  let fu = base;

  const myWind = ctx.myWind.n;
  const round = ctx.roundWind.n;

  const isCalled = ctx.isCalled;
  const tsumo = isTsumo(h);

  // 刻子・槓子。明刻の 2 符を基準に、槓子は 4 倍、暗刻と么九牌はそれぞれ 2 倍になる。
  for (const b of h) {
    if (!b.isTriplet()) continue;
    fu +=
      2 *
      (b.isQuad() ? 4 : 1) *
      (b.isConcealedTriplet() ? 2 : 1) *
      (isOrphan(b.tiles[0]) ? 2 : 1);
  }

  // 待ち。単騎・嵌張・辺張に 2 符が付く。
  const wait = getWinningTileBlockType(h);
  if (
    wait != WINNING_TILE_BLOCK_TYPE.RYANMEN &&
    wait != WINNING_TILE_BLOCK_TYPE.SHANPON
  )
    fu += 2;

  // Pair
  const pair = h.find((b) => b.is(BLOCK.PAIR));
  assert(pair != null, `hand does not have a pair: ${h.join("")}`);
  const tile = pair.tiles[0];
  if (tile.t == TYPE.Z) {
    if (DRAGON_NUMBERS.includes(tile.n)) fu += 2;
    if (tile.n == round) fu += 2;
    // 連風対子は無効
    else if (tile.n == myWind) fu += 2;
  }

  // 平和は面前で符の付く要素が一つもない形。ここまでで基本符のままなら該当する。
  // 役としての判定は yaku.ts が符の値（ツモ 20 符 / ロン 30 符）から行う。
  const isPinfu = !isCalled && fu == base;
  if (tsumo && !isPinfu) fu += 2; // 平和以外のツモは2
  if (!tsumo && !isCalled) fu += 10; // 面前ロン
  if (isCalled && fu == base) fu = 30; // 鳴きの 20 は 30 になる

  return fu;
};
