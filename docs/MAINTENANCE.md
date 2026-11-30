# Magical 8 – Maintenance Guide

This guide explains how Magical 8 is built, where everything is, and how to fix or change it.
Live site: https://magical-8.crazy8.workers.dev

---

## 1. Everyday commands

Run these in the project folder (for example `D:\Magical 8`). You need Node.js 20 or newer.

| Task | Command |
| --- | --- |
| Install packages (first time, or after changing `package.json`) | `npm install` |
| Run it on your computer | `npm run dev` then open http://localhost:5173 |
| Let phones on the same Wi-Fi join | `npm run dev -- --host` |
| Run all tests | `npm run test -- --run` |
| Run one test file | `npm run test -- --run src/games/uno/game.test.ts` |
| Check code style | `npm run lint` |
| Type-check and build | `npm run build` |
| Publish to the internet | `npm run build` then `npx wrangler deploy` |
| Watch live server logs | `npx wrangler tail` |
| Undo a bad deploy | `npx wrangler rollback` (or Cloudflare dashboard → Workers → magical-8 → Deployments) |

Before every deploy, run **test, lint and build**. If all three pass, deploying is safe.

---

## 2. How it works

```
Browser (React app)
   │  HTTPS: create room / join room        WebSocket: every move
   ▼                                               ▼
Cloudflare Worker  (worker/index.ts)  ──►  one Durable Object per room PIN
                                               │  (RoomDurableObject, worker/index.ts)
                                               ▼
                                        Room logic (src/server/room.ts)
                                               ▼
                                        Game engine (src/games/<game>/)
```

- **The server decides everything.** The browser only sends requests such as "play this card". The server checks the request against the rules, changes the game state and then sends each player their own view.
- **Hidden cards stay hidden.** Every player gets a separate view that holds only their own hand. Other hands are sent as counts or face-down cards.
- **One Durable Object per room.** The six-digit PIN is the object's name. It keeps the room in its storage, so a room survives server restarts. Its alarm runs the turn timers and cleanup.
- **The app and the server deploy together.** `npm run build` builds both. `wrangler deploy` uploads both to Cloudflare.

---

## 3. Folder map

| Path | What it is |
| --- | --- |
| `worker/index.ts` | Cloudflare entry point. The HTTP API, rate limits, and the Durable Object (`RoomDurableObject`) that holds the WebSockets and storage. |
| `src/server/room.ts` | Room rules: create and join, seats, settings, kick, owner transfer, start game, turn timer, timeouts, away and back, reconnect, round end, play again, room expiry. |
| `src/shared/protocol.ts` | Every message between browser and server, room settings and their allowed values, and the input checks. |
| `src/shared/types.ts` | Shared card types (suits, ranks, playing cards). |
| `src/games/catalog.ts` | The list of games: id, name, tagline, category, player range, lobby options. |
| `src/games/rulesText.ts` | The rules shown on the **How to play** page. |
| `src/games/kit/` | The shared game runtime (`runtime.ts`), the game contract (`types.ts`), the registry (`registry.ts`), card helpers (`cards.ts`, `tricks.ts`), the bot test harness (`testing.ts`) and the tests. |
| `src/games/<name>/game.ts` | One game's rules (see section 5). |
| `src/games/color-cards/` | Crazy Eights, plus its Action mode in `action/`. Older dedicated engine. |
| `src/games/poker/` | Texas Hold'em engine and hand ranking. Older dedicated engine. |
| `src/games/pokerkit/` | Omaha and Five-Card Draw. |
| `src/net/api.ts` | Browser calls for create, join and room info. |
| `src/net/useRoom.ts` | Browser WebSocket connection with automatic reconnect. |
| `src/net/session.ts` | Saves your seat and name in the browser, so a refresh puts you back in your seat. |
| `src/lib/router.ts` | Pages: `/`, `/rules`, `/join/123456`, `/room/123456`. |
| `src/lib/seating.ts` | Places seats around the oval tables and fans the hand. |
| `src/lib/sound.ts` | Sounds (off by default). |
| `src/screens/Home.tsx` | Home: game library, category tabs, setup panel (player count, name, Create room), join by PIN. |
| `src/screens/Lobby.tsx` | Lobby: PIN, QR, copy and share, seats, host controls, table rules. |
| `src/screens/RoomScreen.tsx` | Chooses the lobby or the right table screen for the room. |
| `src/screens/KitTable.tsx` | The table screen for every kit game, including Uno and its colour picker. |
| `src/screens/ColorTable.tsx` | Crazy Eights table. |
| `src/screens/PokerTable.tsx` | Texas Hold'em table. |
| `src/screens/tableShared.tsx` | Shared table parts: seat order, activity text, match-end screen, countdowns. |
| `src/screens/Rules.tsx` | How to play page. |
| `src/components/` | Card faces (`Cards.tsx`), pop-up window (`Modal.tsx`), QR code, timer ring and avatars. |
| `src/index.css`, `src/App.css` | Colours, fonts, header, home screen. |
| `src/Table.css` | Lobby, tables, cards, Uno cards, hands. |
| `wrangler.jsonc` | Cloudflare settings (worker name, Durable Object binding). |

---

## 4. Rooms in detail

**Creating and joining**

- `POST /api/rooms` creates a room. The server picks a random six-digit PIN and retries if it's taken.
- `GET /api/rooms/<pin>` returns room info for the join page.
- `POST /api/rooms/<pin>` joins a room.
- `GET /api/rooms/<pin>/ws` opens the live connection.
- `GET /api/health` returns `{ ok: true }` and is useful for checking the site is up.

Your seat (player id and secret token) is saved in the browser. A refresh or a reopened tab reconnects you to the same seat. The connection retries by itself, waiting from 0.5 up to 8 seconds between tries.

**Timings** (constants at the top of `src/server/room.ts`)

| Constant | Value | Meaning |
| --- | --- | --- |
| `LOBBY_DISCONNECT_GRACE_MS` | 1 min | A player who drops in the lobby loses their seat after this. |
| `GAME_DISCONNECT_GRACE_MS` | 5 min | A player who drops during a game can rejoin within this time. |
| `OWNER_TRANSFER_GRACE_MS` | 30 s | If the host drops, the host role moves to the next player after this. |
| `MISSED_TURNS_BEFORE_AWAY` | 2 | After 2 timeouts in a row the player is marked away and played automatically. |
| `COLOR_NEXT_ROUND_MS` / `POKER_NEXT_HAND_MS` | 30 s / 9 s | Wait before the next round or hand starts by itself. |
| `EMPTY_ROOM_TTL_MS` | 5 min | An empty room is deleted. |
| `FINISHED_ROOM_TTL_MS` | 30 min | A finished room is deleted. |
| `IDLE_ROOM_TTL_MS` | 6 h | A room with no activity is deleted. |

**Limits** (in `worker/index.ts`): 12 rooms created, 30 joins and 60 PIN lookups per minute per visitor; 20 messages per second per connection.

**Settings**: `DEFAULT_SETTINGS` and `SETTING_CHOICES` in `src/shared/protocol.ts` hold the turn timer (default 45 s; choices 0 = off, 15, 30, 45, 60, 90), Crazy Eights options and Hold'em chip options. Each newer game's options (target score, rounds and so on) are in its entry in `src/games/catalog.ts`.

---

## 5. The games

| Game | id | Folder | Players |
| --- | --- | --- | --- |
| Texas Hold'em | `poker` | `poker/` (own engine) | 2–8 |
| Uno | `uno` | `uno/` | 2–8 |
| Crazy Eights (+ Action mode) | `colorCards` | `color-cards/` (own engine) | 2–8 |
| Call Bridge | `callBridge` | `callbridge/` | 4 |
| Twenty-Nine | `twentyNine` | `twentynine/` | 4 |
| Hearts | `hearts` | `hearts/` | 3–5 |
| Spades | `spades` | `spades/` | 4 |
| Rummy | `rummy` | `rummy/` | 2–6 |
| Teen Patti | `teenPatti` | `teenpatti/` | 2–8 |
| Blackjack | `blackjack` | `blackjack/` | 1–7 |
| Bluff | `bluff` | `bluff/` | 2–8 |
| Gin Rummy | `ginRummy` | `ginrummy/` | 2 |
| President | `president` | `president/` | 3–7 |
| Omaha Poker | `omaha` | `pokerkit/` | 2–8 |
| Five-Card Draw | `fiveCardDraw` | `pokerkit/` | 2–6 |
| Go Fish | `goFish` | `gofish/` | 2–6 |
| Old Maid | `oldMaid` | `oldmaid/` | 2–8 |
| War | `war` | `war/` | 2 |

Betting games use play chips only. Nothing can be bought, won or cashed out.

### 5.1 How a kit game works

Every game except Hold'em and Crazy Eights is a "kit" module (`src/games/kit/types.ts`):

| Function | Job |
| --- | --- |
| `create(seats, options, ctx)` | Shuffle, deal and return the starting state. |
| `view(state, playerId)` | What this one player may see: seats, piles (`zones`), their `hand`, which cards are `playable`, which `controls` (buttons, choices, amounts) are legal now, scores. **Never put another player's hidden cards here.** |
| `act(state, playerId, action, ctx)` | Apply a move. Return an error text to refuse it. The runtime works on a copy, so a refused move changes nothing. |
| `actors(state)` | Who may move now. The turn timer runs for these players. |
| `auto(state, playerId, ctx)` | The move made when a player times out or is away. It must always make progress, or the game can get stuck. |
| `leave(state, playerId, ctx)` | Optional. What happens when a player leaves mid-game. |
| `status(state)` | `playing`, `roundEnd` (with a delay) or `finished` (with winners). |
| `nextRound(state, ctx)` | Deal the next round. |

`ctx.rng()` is the only randomness allowed in a game (don't use `Math.random`). That keeps tests repeatable. `ctx.say(text)` writes the table's activity line. Never mention hidden cards in it.

`KitTable.tsx` draws every kit game from its view, so a new game needs no new screen.

### 5.2 Change a rule in a game

1. Open `src/games/<game>/game.ts` and change the logic in `act` (and in `auto` and `view` if they're affected).
2. Update that game's text in `src/games/rulesText.ts`.
3. Add or adjust a test (for example `src/games/uno/game.test.ts`).
4. Run the tests. The bot tests in `src/games/kit/kit.test.ts` play every game to the end with 3 seeds, at the smallest, middle and largest player counts. They check that the match finishes and that no player sees another's cards.

### 5.3 Add a new game

1. Create `src/games/<new>/game.ts` exporting a `KitModule`. Copy a similar game as a start (for example `war/game.ts` is the smallest).
2. Register it in `src/games/kit/registry.ts`.
3. Add an entry to `src/games/catalog.ts` (id, name, tagline, group, min, max, `engine: "kit"`, options).
4. Add its rules to `src/games/rulesText.ts`.
5. Optional: add a picture for its tile in `GAME_MARK` in `src/screens/Home.tsx`.
6. Run test, lint and build. The bot tests pick up the new game automatically.

### 5.4 Uno specifics

`src/games/uno/game.ts` has the 108-card deck (`buildUnoDeck`), matching (`canPlayUno`), scoring, Wild Draw Four challenges and the UNO call and catch. A playable Wild is listed in `view.wild`; the table then shows a colour picker and sends the colour as the move's `value`. Card faces are `UnoCardFace` in `src/components/Cards.tsx`, and their colours are the `.uno-card` rules in `src/Table.css`. The artwork is original, not Mattel's.

---

## 6. Changing the look

- Colours: the CSS variables in the `:root` blocks at the top of `src/index.css`, `src/App.css` and `src/Table.css` (the card colours `--red`, `--yellow`, `--green`, `--blue` are in `src/Table.css`).
- Home screen: `src/screens/Home.tsx` and `src/App.css` (`.home-layout`, `.library`, `.game-card`, `.setup-panel`, `.player-count-group`).
- Lobby: `src/screens/Lobby.tsx` and `.lobby-*` rules in `src/Table.css`.
- Tables: `.arena`, `.felt`, `.seat`, `.hand.is-fanned` in `src/Table.css`. Seat positions come from `arcSeat` and `evenlyAround` in `src/lib/seating.ts`. Hand fanning comes from `fanCard`.
- Phone layouts are in the `@media (max-width: …)` blocks at the end of each CSS file.

After visual changes, check the screen at phone width (about 390 px) in the browser's device mode, and make sure nothing scrolls sideways.

---

## 7. Troubleshooting

| Problem | Likely cause and fix |
| --- | --- |
| `npm` or `node` is not recognised | Install Node.js 20+ from nodejs.org and reopen the terminal. |
| `npm run dev` says port 5173 is in use | Another copy is running. Close it, or run `npm run dev -- --port 5174`. |
| Phones on the Wi-Fi can't open the site | Use `npm run dev -- --host`, open the "Network" address it prints, and allow Node through the Windows firewall. |
| Security/SSL error right after the first deploy | Cloudflare is still issuing the certificate. Wait a few minutes and reload. |
| The live site doesn't show my change | Run `npm run build` **before** `npx wrangler deploy`, then hard-refresh (Ctrl+F5). |
| "Room not found" | The PIN is wrong or the room expired (see the timings in section 4). Create a new room. |
| "Too many rooms created" / "Too many attempts" | The per-minute limit was hit. Wait a minute. |
| A player is played automatically | They missed 2 turns and are marked away. They tap "I'm back". |
| A game stops moving | That game's `auto()` or `actors()` isn't making progress. Reproduce it in a test using `KitTableSim` from `src/games/kit/testing.ts`. |
| Deploy error about Durable Objects or migrations | Don't edit or remove the `v1` migration in `wrangler.jsonc`. If you rename the `RoomDurableObject` class, add a new migration entry. The free plan needs `new_sqlite_classes`, which is already set. |
| A test times out on a slow PC | The bot tests allow 30 s each (`kit.test.ts`). Raise the number at the end of the `it(...)` call. |
| Something breaks only online | Run `npx wrangler tail` while reproducing to see server errors, or check the Observability page in the Cloudflare dashboard. |
| A new deploy is broken | `npx wrangler rollback` returns to the previous version. |

---

## 8. Rules for safe changes

- Keep game decisions on the server. Never trust the browser for whether a move is legal.
- A player's view must only contain their own hidden cards. The leak test in `kit.test.ts` checks this. Keep it passing.
- Use `ctx.rng()`, never `Math.random`, inside games.
- Keep chips as play chips: no purchases, prizes or cash-out.
- Don't commit secrets. `.dev.vars` and `.wrangler` are already ignored by git.

---

## 9. What was built

1. **Room server:** six-digit PINs, join links and QR codes, settings, kick, host transfer, turn timers with timeout moves, away and back, reconnect, rejoin, round and match end, room expiry, rate limits, and storage in Durable Objects.
2. **Client:** home, join, lobby, Crazy Eights and Hold'em tables, the generic kit table, rules page, reconnect banner, animations, sounds (off by default), reduced-motion support and privacy note.
3. **Games:** Crazy Eights with Action mode and Texas Hold'em. Then Call Bridge, Twenty-Nine, Hearts, Spades, Rummy, Teen Patti, Blackjack and Bluff. Then Gin Rummy, President, Omaha, Five-Card Draw, Go Fish, Old Maid and War. Then Uno. All follow normal table rules.
4. **Redesign:** a game library with category tabs, and a setup panel with the player count right under the chosen game. A lobby with the PIN and QR on top and seats around a table. Oval felt tables with seats around them, a fanned hand and a glow on the active turn.
5. **Tests:** 324 tests covering the rules of each game, room behaviour, reconnects, privacy leaks, and full bot matches of every game.
