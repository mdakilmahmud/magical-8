import { blackjack } from "../blackjack/game";
import { bluff } from "../bluff/game";
import { callBridge } from "../callbridge/game";
import { hearts } from "../hearts/game";
import { rummy } from "../rummy/game";
import { spades } from "../spades/game";
import { teenPatti } from "../teenpatti/game";
import { twentyNine } from "../twentynine/game";
import type { KitModule } from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const KIT_MODULES: Record<string, KitModule<any>> = {
  callBridge,
  twentyNine,
  hearts,
  spades,
  rummy,
  teenPatti,
  blackjack,
  bluff,
};

export function kitModule(id: string): KitModule | undefined {
  return KIT_MODULES[id] as KitModule | undefined;
}
