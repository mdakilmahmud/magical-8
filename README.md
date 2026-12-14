# Magical 8

Online card-game rooms in the browser. One player creates a room, friends join with the six-digit PIN or the QR code, and the server deals and checks every move. Nobody can see another player's hand.

**Play now:** [https://magical-8.crazy8.workers.dev/](https://magical-8.crazy8.workers.dev/)

## Games

| Group | Games |
| --- | --- |
| Shedding | Color Cards, Crazy Eights (with an Action mode), President, Bluff |
| Trick-taking | Call Bridge, Twenty-Nine, Hearts, Spades |
| Rummy | Rummy, Gin Rummy |
| Betting (play chips only) | Texas Hold'em, Omaha, Five-Card Draw, Teen Patti, Blackjack |
| Family | Go Fish, Old Maid, War |

Every game uses the normal table rules. The full rules are in the app under **How to play**.
Chips have no cash value. Nothing can be bought, won or cashed out.

## Run it on your computer (Windows, macOS or Linux)

1. Install Node.js 20 or newer from https://nodejs.org.
2. Open a terminal in this folder (for example `D:\Magical 8`).
3. Run:

   ```
   npm install
   npm run dev
   ```

4. Open http://localhost:5173. To play with others on the same Wi-Fi, run `npm run dev -- --host` and share the address it prints.

## Put it online

The server runs on Cloudflare Workers with Durable Objects (the free plan is enough).

```
npx wrangler login
npm run build
npx wrangler deploy
```

Wrangler prints the public address. Share it, create a room and send the PIN.

## Checks

```
npm run test -- --run   # rules and room tests
npm run lint
npm run build
```

## Where things are

- `src/games/` – one folder per game; `catalog.ts` lists them, `rulesText.ts` holds the rules shown in the app.
- `src/games/kit/` – the shared game runtime and tests.
- `src/server/room.ts` – rooms, PINs, seats, timers, reconnects.
- `worker/index.ts` – the Cloudflare Worker and Durable Object.
- `src/screens/` – the screens: home, lobby, tables, rules.


### Adding a game

Write a module that implements `KitModule` (see `src/games/kit/types.ts`), add it to `src/games/kit/registry.ts`, add an entry to `src/games/catalog.ts` and its rules to `src/games/rulesText.ts`. The generic table screen draws it, and the tests in `src/games/kit/kit.test.ts` play it through with bots automatically.

## Copyright

Copyright (c) 2026 MD. Akil Mahmud. All rights reserved. See [LICENSE](LICENSE).
