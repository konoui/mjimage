import {
  WIND,
  createWindMap,
  roundWind,
  Tile,
  Block,
} from "../core";
import { assert } from "../assert";
import { getWinningTileBlockType, isTsumo } from "./block-util";
import { Hand } from "./hand";
import { calcFu } from "./fu";
import {
  HAN_SCORING_TABLE,
  SCORING,
  getPointDescription,
  myCeil,
  ronPoints,
  tsumoPoints,
} from "./score";
import { toDora } from "./tile";
import { YakuContext, detectDora, detectYaku, detectYakuman } from "./yaku";
import {
  BoardContext,
  WinResult,
  WinningHand,
  Yaku,
} from "./types";

export class PointCalculator {
  private readonly hand: Hand;
  private readonly params: BoardContext;
  /** 役の判定に渡す盤面の情報。手牌の状態に左右される項目は yakuContext で足す。 */
  private readonly board: Omit<YakuContext, "isCalled" | "isHandReached">;
  constructor(hand: Hand, params: BoardContext) {
    this.hand = hand;
    this.params = params;
    this.board = {
      reached: params.doubleReached ? 2 : hand.reached ? 1 : 0,
      myWind: Tile.from(params.myWind),
      roundWind: Tile.from(roundWind(params.round)),
      doras: params.doraIndicators.map(toDora), // convert to dora
      hiddenDoras: params.hiddenDoraIndicators?.map(toDora) ?? [],
      oneShotWin: params.oneShotWin ?? false,
      replacementWin: params.replacementWin ?? false,
      quadWin: params.quadWin ?? false,
      finalWallWin: params.finalWallWin ?? false,
      finalDiscardWin: params.finalDiscardWin ?? false,
      disableDoubleYakuman: params.disableDoubleYakuman ?? false,
    };
  }

  /**
   * 現在の手牌の構成の配列の中から、点数が最大になるあがりを返す。
   */
  calc(...hands: readonly (readonly Block[])[]): WinResult | false {
    const patterns = this.getWinningHands(hands);
    if (patterns.length === 0) return false;

    const bestHand = this.selectBestHand(patterns);
    const score = this.calculateScore(bestHand);
    this.assertWinByMatchesHand(score.isTsumo);

    // 手牌のあがり点と供託・積み棒を別々に出して足す。
    // 一つの表を書き換えていくと、どの時点で読んだ値かで意味が変わってしまう。
    const { myWind } = this.params;
    const winDeltas = this.winDeltas(score.baseScore, score.isParent);
    const stickDeltas = this.stickDeltas();
    const deltas = createWindMap(() => 0);
    for (const w of Object.values(WIND)) deltas[w] = winDeltas[w] + stickDeltas[w];

    return {
      ...bestHand,
      fu: score.fu, // ceiled value
      deltas,
      points: deltas[myWind],
      pointsWithoutSticks: winDeltas[myWind],
      boardContext: this.params,
      description: getPointDescription(score),
    };
  }

  /** あがり方の指定が、手牌のあがり牌に付いた印と食い違っていないか確かめる。 */
  private assertWinByMatchesHand(isTsumo: boolean) {
    const declared = this.params.winBy.type;
    const actual = isTsumo ? "tsumo" : "ron";
    assert(
      declared === actual,
      `win type mismatch: boardContext says ${declared} but the winning tile is marked as ${actual}`,
    );
  }

  /**
   * 現在の手牌の構成の配列の中から、あがりになる構成の配列を返す。
   */
  getWinningHands(hands: readonly (readonly Block[])[]): WinningHand[] {
    const ctx = this.yakuContext();
    const yakuman = hands.flatMap((hand) => {
      const yakus = detectYakuman(hand, ctx);
      if (yakus.length == 0) return [];
      return [{ ...winningHand(hand, yakus, 30), isYakuman: true }];
    });
    if (yakuman.length > 0) return yakuman;

    return hands.flatMap((hand) => {
      const fu = calcFu(hand, ctx);
      const yakus = detectYaku(hand, ctx);
      if (yakus.length == 0) return [];
      // doras are evaluated when other yaku exists
      return [winningHand(hand, [...yakus, ...detectDora(hand, ctx)], fu)];
    });
  }

  private selectBestHand(winningHands: readonly WinningHand[]) {
    return winningHands.reduce((best, current) => {
      const { han, fu } = current;
      const { han: bestHan, fu: bestFu } = best;
      return han > bestHan || (han === bestHan && fu > bestFu) ? current : best;
    });
  }

  private calculateScore(bestHand: WinningHand) {
    const { han, isYakuman = false } = bestHand;
    const fu = bestHand.fu !== 25 ? myCeil(bestHand.fu, 10) : 25;
    const { disableCountableYakuman, enableRoundUpMangan, myWind } = this.params;

    // 役満のない手は、13 翻以上ならいくら多くても数え役満（認めない場合は三倍満）で止まる。
    // 翻数の表で引くと、26 翻以上がダブル役満になってしまう。
    const isCountable = !isYakuman && han >= 13;
    const isCountableYakuman = isCountable && !disableCountableYakuman;
    let baseScore = this.baseScoreOf(han, fu);
    if (isCountable)
      baseScore = isCountableYakuman ? SCORING.YAKUMAN : SCORING.TRIPLE;

    // 切り上げ満貫
    if (enableRoundUpMangan && this.isRoundUpMangan(fu, han)) {
      baseScore = SCORING.MANGAN;
    }

    return {
      baseScore,
      fu,
      han,
      isYakuman,
      isCountableYakuman,
      isTsumo: isTsumo(bestHand.hand),
      isParent: myWind === WIND.E,
    };
  }

  private isRoundUpMangan(fu: number, han: number): boolean {
    return (fu === 30 && han === 4) || (fu === 60 && han === 3);
  }

  /**
   * 手牌のあがり点による点数移動を Wind ごとに返す。供託・積み棒は含まない。
   */
  private winDeltas(baseScore: number, isParent: boolean) {
    const deltas = createWindMap(() => 0);
    const { winBy, myWind } = this.params;

    if (winBy.type === "ron") {
      const points = ronPoints(baseScore, isParent);
      deltas[myWind] += points;
      deltas[winBy.from] -= points;
      return deltas;
    }

    const { fromParent, fromChild } = tsumoPoints(baseScore, isParent);
    for (const w of Object.values(WIND)) {
      if (w == myWind) continue;
      const payment = w == WIND.E ? fromParent : fromChild;
      deltas[w] -= payment;
      deltas[myWind] += payment;
    }
    return deltas;
  }

  /**
   * 供託（立直棒）と積み棒による点数移動を Wind ごとに返す。
   * 立直棒はあがった人がまとめて取り、積み棒はロンなら放銃者、ツモなら他家 3 人が払う。
   */
  private stickDeltas() {
    const { winBy, myWind, sticks = { reach: 0, dead: 0 } } = this.params;
    const deltas = createWindMap(() => 0);
    deltas[myWind] += SCORING.REACH_STICK * sticks.reach;

    const deadPoint = SCORING.DEAD_STICK * sticks.dead;
    if (winBy.type === "ron") {
      deltas[myWind] += deadPoint;
      deltas[winBy.from] -= deadPoint;
      return deltas;
    }
    for (const key of Object.values(WIND)) {
      if (key == myWind) deltas[key] += deadPoint;
      else deltas[key] -= deadPoint / 3;
    }
    return deltas;
  }

  /**
   * 翻数と符から基礎点を返す。ロン・ツモの係数を掛ける前の値。
   */
  private baseScoreOf(han: number, fu: number): number {
    for (const { minHan, baseScore } of HAN_SCORING_TABLE) {
      if (han >= minHan) return baseScore;
    }
    // 40符以上の4飜は満貫の2000にする。
    return Math.min(fu * 2 ** (han + 2), SCORING.MANGAN);
  }

  /**
   * 役の判定に必要な情報を組み立てる。
   */
  private yakuContext(): YakuContext {
    return {
      ...this.board,
      isCalled: !this.hand.menzen,
      isHandReached: this.hand.reached,
    };
  }

  /**
   * 手牌の構成から符を計算する
   */
  calcFu(h: readonly Block[]) {
    return calcFu(h, this.yakuContext());
  }
}

/** 構成と役から、あがりの情報を組み立てる。 */
const winningHand = (
  hand: readonly Block[],
  yakus: readonly Yaku[],
  fu: number,
): WinningHand => ({
  yakus,
  han: yakus.reduce((sum, yaku) => sum + yaku.han, 0),
  fu,
  hand,
  metadata: { winningTileBlockType: getWinningTileBlockType(hand) },
});
