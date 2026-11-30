import { blackjack } from "../blackjack/game";
import { bluff } from "../bluff/game";
import { callBridge } from "../callbridge/game";
import { ginRummy } from "../ginrummy/game";
import { goFish } from "../gofish/game";
import { hearts } from "../hearts/game";
import { oldMaid } from "../oldmaid/game";
import { fiveCardDraw, omaha } from "../pokerkit/game";
import { president } from "../president/game";
import { rummy } from "../rummy/game";
import { spades } from "../spades/game";
import { teenPatti } from "../teenpatti/game";
import { twentyNine } from "../twentynine/game";
import { uno } from "../uno/game";
import { war } from "../war/game";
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
  ginRummy,
  president,
  omaha,
  fiveCardDraw,
  goFish,
  oldMaid,
  war,
  uno,
};

export function kitModule(id: string): KitModule | undefined {
  return KIT_MODULES[id] as KitModule | undefined;
}
