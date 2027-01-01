import { BLOCK, OP, Block, Tile, compareTiles } from "../core";
import { assert } from "../assert";
import { WINNING_TILE_BLOCK_TYPE } from "./types";

/**
 * オペレータを無視したブロックの文字列を返す
 */
export const buildBlockKey = (b: Block) => {
  return b.tiles.reduce((a: string, b: Tile) => `${a}${b.n}${b.t}`, "");
};

/**
 * 同じ順子が 2 つ以上ある組の数を返す。一盃口・二盃口の判定に使う。
 */
export const countSameBlocks = (h: readonly Block[]) => {
  const counts = new Map<string, number>();
  for (const b of h) {
    if (!b.is(BLOCK.RUN)) continue;
    const key = buildBlockKey(b);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return [...counts.values()].filter((v) => v >= 2).length;
};

/**
 * ブロックの中で最も小さい牌を返す。
 */
export const minTile = (b: Block) => {
  return [...b.tiles].sort(compareTiles)[0];
};

/**
 * 鳴いたブロックのうち、鳴いた人が手の内から出した牌を返す。
 * 横向きの牌は他家の捨て牌だが、加槓だけは先頭の横向きの牌が足した 1 枚になる。
 */
export const tilesFromHand = (b: Block): readonly Tile[] =>
  b.is(BLOCK.SHO_KAN)
    ? b.tiles.filter((t) => t.has(OP.HORIZONTAL)).slice(0, 1)
    : b.tiles.filter((t) => !t.has(OP.HORIZONTAL));

/** ツモあがりか。あがり牌に付いた印で判定する。 */
export const isTsumo = (h: readonly Block[]) =>
  h.some((b) => b.tiles.some((t) => t.has(OP.TSUMO)));

/** あがり牌（ツモ・ロンの印が付いた牌）なら true を返す。 */
export const isWinningTile = (t: Tile) => t.has(OP.TSUMO) || t.has(OP.RON);

/** あがり牌がどの形のブロックを埋めたかを返す。 */
export const getWinningTileBlockType = (hand: readonly Block[]) => {
  const lastBlocks = hand.filter((b) => b.tiles.some(isWinningTile));
  assert(
    lastBlocks.length == 1,
    `last block must be 1: ${lastBlocks}, ${hand.join("")}`,
  );
  const lastBlock = lastBlocks[0];
  if (lastBlock.is(BLOCK.RUN)) {
    const idx = lastBlock.tiles.findIndex(isWinningTile);
    if (idx == 1) return WINNING_TILE_BLOCK_TYPE.KANCHAN;
    // 12v3p / v789p
    const isPenchan =
      (idx == 2 && lastBlock.tiles[0].n == 1) ||
      (idx == 0 && lastBlock.tiles[2].n == 9);
    if (isPenchan) return WINNING_TILE_BLOCK_TYPE.PENCHAN;
    return WINNING_TILE_BLOCK_TYPE.RYANMEN;
  }
  if (lastBlock.is(BLOCK.PAIR)) return WINNING_TILE_BLOCK_TYPE.TANKI;
  if (lastBlock.is(BLOCK.THREE)) return WINNING_TILE_BLOCK_TYPE.SHANPON;
  // 国士無双。13 面待ちも含め、あがり牌はブロック 1 つを単独で埋める。
  if (lastBlock.is(BLOCK.ISOLATED)) return WINNING_TILE_BLOCK_TYPE.TANKI;
  // 九蓮宝燈。手牌 14 枚が 1 ブロックのまま（分解しない）なので、待ちの形を取り出せない。
  if (lastBlock.is(BLOCK.HAND)) return WINNING_TILE_BLOCK_TYPE.NINE_GATES;
  throw new Error(`unexpected agari type ${lastBlock}, ${hand.join("")}`);
};

/**
 * 手牌の中の牌 1 枚の位置。[ブロックの位置, ブロック内の牌の位置]。
 */
export type TilePosition = readonly [bIdx: number, tIdx: number];

/**
 * 条件に合う牌の位置を、ブロックごとに 1 つずつ集める。
 * 同じ形のブロック（"123m" が 2 つあるなど）はどちらを選んでも結果が同じなので、
 * オペレータを無視した形が一致するものは最初の 1 つに畳む。
 */
export const findTilePositions = (
  hand: readonly Block[],
  find: (t: Tile, b: Block) => boolean,
): readonly TilePosition[] => {
  const positions: TilePosition[] = [];
  const seen = new Set<string>();
  for (let bIdx = 0; bIdx < hand.length; bIdx++) {
    const block = hand[bIdx];
    const tIdx = block.tiles.findIndex((t) => find(t, block));
    if (tIdx < 0) continue;
    const key = buildBlockKey(block);
    if (seen.has(key)) continue;
    seen.add(key);
    positions.push([bIdx, tIdx]);
  }
  return positions;
};

/**
 * 指定した位置の牌を差し替えた手牌を作る。元の手牌は変えない。
 * 差し替えは前から順に適用するので、同じブロックを 2 度指しても積み重なる。
 */
export const replaceTiles = (
  hand: readonly Block[],
  replacements: readonly (readonly [TilePosition, (t: Tile) => Tile])[],
): readonly Block[] => {
  const newHand = [...hand];
  for (const [[bIdx, tIdx], make] of replacements) {
    const block = newHand[bIdx];
    newHand[bIdx] = block.clone({
      replace: { idx: tIdx, tile: make(block.tiles[tIdx]) },
    });
  }
  return newHand;
};
