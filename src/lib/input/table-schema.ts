import {
  string,
  number,
  optional,
  maxValue,
  minValue,
  pipe,
  picklist,
  safeParse,
  summarize,
  InferOutput,
  strictObject,
  InferInput,
} from "valibot";
import { WIND, ROUND } from "../core/constants";
import { createWindMap } from "../core/wind-util";

// 省いた節は {} とみなし、中の既定値だけで埋める。
const windInputSchema = optional(
  strictObject({
    discard: optional(string(), ""),
    hand: optional(string(), ""),
    score: optional(number(), 25000),
  }),
  {},
);

// メッセージは valibot の既定（"Invalid value: Expected <=9 but received 99"）に任せる。
// 空文字を渡すと、範囲外のときに何も表示されない。
const stickSchema = optional(pipe(number(), minValue(0), maxValue(9)), 0);

const boardInputSchema = optional(
  strictObject({
    round: optional(picklist(Object.values(ROUND)), ROUND.E1),
    sticks: optional(
      strictObject({ reach: stickSchema, dead: stickSchema }),
      {},
    ),
    doraIndicators: optional(string(), WIND.S),
    front: optional(picklist(Object.values(WIND)), WIND.E),
  }),
  {},
);

const tableInputSchema = strictObject({
  ...createWindMap(() => windInputSchema),
  board: boardInputSchema,
});

// 型定義
export type RawWindInput = InferInput<typeof windInputSchema>;
export type RawBoardInput = InferInput<typeof boardInputSchema>;
export type RawTableInput = InferInput<typeof tableInputSchema>;

export type ValidatedTableInput = InferOutput<typeof tableInputSchema>;

/**
 * Raw 形式の入力を ValidatedTableInput に変換する
 */
export function parseRawTableInput(
  rawInput: RawTableInput,
): ValidatedTableInput {
  const ret = safeParse(tableInputSchema, rawInput);
  if (!ret.success) {
    // issue の配列をそのまま投げると Error でない値が飛び、message も stack も残らない。
    // 卓の入力は利用者が手で書くものなので、ここが誤りを伝える唯一の場所になる。
    // 元の issue は cause に残し、プログラムから詳細を辿れるようにする。
    throw new Error(`invalid table input:\n${summarize(ret.issues)}`, {
      cause: ret.issues,
    });
  }
  return ret.output;
}
