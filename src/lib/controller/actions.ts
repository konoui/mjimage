import { assert } from "../assert";
import { BLOCK, OP, Wind, nextWind } from "../core/";
import {
  BlockAnKan,
  BlockChi,
  BlockDaiKan,
  BlockPon,
  BlockShoKan,
  Tile,
  is5Tile,
} from "../core";
import {
  BoardContext,
  Hand,
  ShantenCalculator,
  BlockCalculator,
  PointCalculator,
  calcEffectiveTiles,
  getEffectiveTiles,
  TileAnalysis,
  forHand,
} from "../calculator";
import { getCallBlockIndex } from "./call-index";

// 手牌と盤面から「その行動が取れるか、取れるなら鳴きブロックはどの形か」を返す。
// controller の進行からは独立していて、Controller への参照を持たない。

export function doWin(
  hand: Hand,
  env: BoardContext,
  t: Tile,
  riverDiscarded: readonly { t: Tile }[]
) {
  const isRon = env.winBy.type === "ron";
  const cloned = isRon ? hand.clone() : hand;
  // ロン牌を手牌に加える
  if (isRon) cloned.inc([t]);
  const tc = new BlockCalculator(cloned);
  const dc = new PointCalculator(cloned, env);
  const hands = tc.calc(t);
  const ret = dc.calc(...hands);
  if (!ret) return false;

  // 自分捨てた牌へのフリテン対応
  if (isRon) {
    const c = getEffectiveTiles(hand).effectiveTiles;
    if (riverDiscarded.some((v) => c.some((ct) => ct.equals(v.t))))
      return false;
  }
  return ret;
}
export function doChi(
  hand: Hand,
  iam: Wind,
  discardedBy: Wind,
  t: Tile
): false | readonly BlockChi[] {
  if (!t.isNum()) return false;
  if (nextWind(discardedBy) != iam) return false;
  if (hand.reached) return false;
  if (hand.hands.length < 3) return false;

  const called = t.clone({
    remove: OP.TSUMO,
    add: [OP.HORIZONTAL],
  });
  // 手の内から出す 2 枚を、鳴く牌からの距離で表す（両面・辺張の下側、上側、嵌張の順）。
  const has = (n: number) => 1 <= n && n <= 9 && hand.get(t.t, n) > 0;
  const blocks = [
    [-1, -2],
    [1, 2],
    [-1, 1],
  ]
    .map((ds) => ds.map((d) => t.n + d))
    .filter((ns) => ns.every(has))
    .map(([n1, n2]) => new BlockChi([called, new Tile(t.t, n1), new Tile(t.t, n2)]))
    // 鳴いた後の手配が全て食い替え対象だとチーできない。
    // 打6 で 333345666 はチーできない。
    // 手の内から出す 2 枚は食い替え対象にならないので、切れる牌がそれより多く要る。
    .filter((b) => discardableTiles(hand, b).length > 2);
  if (blocks.length == 0) return false;
  if (hand.get(t.t, 0) == 0) return blocks;

  // 赤を持っていれば、5 を使う形それぞれに赤を使う形を加える。
  // 手の内の 5 が赤 1 枚だけなら、赤を使わない形では鳴けない。
  const redBlocks = blocks.filter(uses5).map(withRed);
  const isOnlyRed = hand.get(t.t, 5) == 1;
  return [...(isOnlyRed ? blocks.filter((b) => !uses5(b)) : blocks), ...redBlocks];
}
export function doPon(
  hand: Hand,
  iam: Wind,
  discardedBy: Wind,
  t: Tile
): false | readonly BlockPon[] {
  if (iam == discardedBy) return false;
  if (hand.reached) return false;
  if (hand.hands.length < 3) return false;
  if (hand.get(t.t, t.n) < 2) return false;

  const sample = t.clone({ removeAll: true });
  const idx = getCallBlockIndex(iam, discardedBy, BLOCK.PON);

  const base = new BlockPon([sample, sample, sample]).clone({
    replace: { idx, tile: t.clone({ add: OP.HORIZONTAL }) },
  });

  // 赤を出すかどうかを選べるのは、5 を鳴くときに手の内に赤がある場合だけ。
  if (!is5Tile(t) || t.has(OP.RED) || hand.get(t.t, 0) == 0) return [base];
  const red = base.clone({
    replace: { idx: (idx % 2) + 1, tile: sample.clone({ add: OP.RED }) },
  });
  // 手の内に 5 が 3 枚あれば、赤を残して鳴くこともできる。
  return hand.get(t.t, 5) == 3 ? [red, base] : [red];
}
export function doReach(hand: Hand): false | readonly TileAnalysis[] {
  if (hand.reached) return false;
  if (!hand.menzen) return false;
  const s = new ShantenCalculator(hand).calc();
  if (s > 0) return false;
  const r = calcEffectiveTiles(hand, hand.hands);
  return r;
}
export function doDiscard(hand: Hand, called?: BlockChi | BlockPon): readonly Tile[] {
  if (hand.reached) return [hand.drawn!];
  const handTiles = hand.hands;
  if (called == null) return handTiles;
  if (called instanceof BlockPon) {
    return handTiles.filter((v) => !v.equals(called.tiles[0]));
  }
  const ret = discardableTiles(hand, called);
  assert(
    ret.length > 0,
    `[bug] no tiles to discard. hand: ${hand}, block-chi: ${called}`
  );
  return ret;
}
export function doDaiKan(
  hand: Hand,
  iam: Wind,
  discardedBy: Wind,
  t: Tile
): false | BlockDaiKan {
  if (hand.reached) return false;
  if (iam == discardedBy) return false;

  const sample = t.clone({ removeAll: true });
  if (hand.get(sample.t, sample.n) != 3) return false;

  const idx = getCallBlockIndex(iam, discardedBy, BLOCK.DAI_KAN);
  const block = new BlockDaiKan([sample, sample, sample, sample]).clone({
    replace: {
      idx,
      tile: sample.clone({
        add: t.has(OP.RED) ? [OP.HORIZONTAL, OP.RED] : OP.HORIZONTAL,
      }),
    },
  });
  if (!is5Tile(t) || t.has(OP.RED)) return block;

  // 5 は 4 枚すべてが揃うので、捨て牌が赤でなければ手の内の 3 枚に赤がある。
  assert(
    hand.get(t.t, 0) > 0,
    `[bug] hand does not have red tile to daikan: ${hand.toString()}`
  );
  return block.clone({
    replace: { idx: (idx % 3) + 1, tile: sample.clone({ add: OP.RED }) },
  });
}
export function doAnKan(hand: Hand): false | BlockAnKan[] {
  if (hand.reached) return false; // FIXME 待ち変更がなければできる
  const blocks: BlockAnKan[] = [];
  for (const [t, n] of forHand()) {
    if (hand.get(t, n) == 4) {
      const tile = new Tile(t, n);
      const tiles = [tile, tile, tile, tile];
      if (is5Tile(tile)) tiles[1] = tile.clone({ add: OP.RED });
      blocks.push(new BlockAnKan(tiles));
    }
  }
  return blocks.length == 0 ? false : blocks;
}
export function doShoKan(hand: Hand): false | BlockShoKan[] {
  if (hand.reached) return false;
  // TODO ハイテイ ではカンできない
  const called = hand.called.filter((b) => b instanceof BlockPon);
  if (called.length == 0) return false;
  const blocks: BlockShoKan[] = [];
  for (const cb of called) {
    const pick = cb.tiles[0].clone({
      removeAll: true,
      add: OP.HORIZONTAL,
    });
    if (hand.get(pick.t, pick.n) == 1) {
      const tile =
        is5Tile(pick) && hand.get(pick.t, 0) > 0
          ? pick.clone({ add: OP.RED })
          : pick;
      blocks.push(BlockShoKan.fromPon(cb, tile));
    }
  }
  if (blocks.length == 0) return false;
  for (const b of blocks)
    assert(
      b.tiles.filter((t) => t.has(OP.HORIZONTAL)).length == 2,
      `[bug] shokan has unexpected horizontal operators: ${b.toString()}`
    );
  return blocks;
}
/** 手の内から 5 を出すチーか。 */
const uses5 = (b: BlockChi) => is5Tile(b.tiles[1]) || is5Tile(b.tiles[2]);

/** 手の内から出す 5 を赤にしたチーブロックを返す。 */
const withRed = (b: BlockChi) => {
  const idx = is5Tile(b.tiles[1]) ? 1 : 2;
  return b.clone({ replace: { idx, tile: b.tiles[idx].clone({ add: OP.RED }) } });
};

/** 手の内の牌のうち、チーした後に切れる（食い替えにならない）ものを返す。 */
function discardableTiles(hand: Hand, b: BlockChi): readonly Tile[] {
  const forbidden = getForbiddenDiscardTiles(b);
  return hand.hands.filter((v) => !forbidden.some((t) => v.equals(t)));
}

/**
 * 食いかえ対象の牌を返す
 */
function getForbiddenDiscardTiles(b: BlockChi): readonly Tile[] {
  const called = b.tiles[0];
  const h1 = b.tiles[1].n;
  // -423 の 1 , -978　の 6
  if (h1 != 1 && called.n - 2 == h1)
    return [new Tile(called.t, called.n - 3), called];
  // -123 の 4,
  if (h1 != 8 && called.n + 1 == h1)
    return [new Tile(called.t, called.n + 3), called];
  // -324 -789 -312 のカンチャンは対応牌なし
  return [called];
}
