import { Controller, ControllerParams } from "./controller";
import { createEventPipe, EventHandler } from "./events";
import { createSeededRand } from "./managers";
import { Player } from "./player";

type LocalGameParams = ControllerParams & {
  /** 席順と山を固定したいときに種を渡す。同じ種なら同じ対局になる。 */
  seed?: number;
  playerInjection?: {
    p1?: new (id: string, e: EventHandler) => Player;
    p2?: new (id: string, e: EventHandler) => Player;
    p3?: new (id: string, e: EventHandler) => Player;
    p4?: new (id: string, e: EventHandler) => Player;
  };
};

export const createLocalGame = (params?: LocalGameParams) => {
  // 1 人ぶんの組み立て。controller 側の口（session）と player 側の口で 1 本の管を分け合う。
  const join = (id: string, newPlayer = Player) => {
    const [handler, playerHandler] = createEventPipe();
    return { session: { id, handler }, player: new newPlayer(id, playerHandler) };
  };
  const pi = params?.playerInjection;
  const p1 = join("player-1", pi?.p1);
  const p2 = join("player-2", pi?.p2);
  const p3 = join("player-3", pi?.p3);
  const p4 = join("player-4", pi?.p4);

  const rand =
    params?.rand ??
    (params?.seed != null ? createSeededRand(params.seed) : undefined);

  return {
    c: new Controller([p1, p2, p3, p4].map((p) => p.session), {
      ...params,
      rand,
    }),
    p1: p1.player,
    p2: p2.player,
    p3: p3.player,
    p4: p4.player,
  };
};
