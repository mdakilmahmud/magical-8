import { useState } from "react";
import {
  ACTION_COLORS,
  ActionCardFace,
  CardBack,
  COLOR_NAME,
  SuitCard,
  SUIT_NAME,
  SUIT_SYMBOL,
  SUITS,
} from "../components/Cards";
import { arcSeat, fanCard } from "../lib/seating";
import { Modal } from "../components/Modal";
import { Avatar, TimerRing } from "../components/Timer";
import type { ActionCard, ActionColor, ActionModePlayerView } from "../games/color-cards/action/types";
import type { ColorCardsPlayerView } from "../games/color-cards/types";
import type { PlayingCard, Suit } from "../shared/types";
import {
  countdownText,
  MatchEnd,
  playerLookup,
  PresenceTag,
  seatOrder,
  useActivity,
  usePending,
  type TableProps,
} from "./tableShared";

type ColorView = ColorCardsPlayerView | ActionModePlayerView;

const RANK_ORDER = ["A", "2", "3", "4", "5", "6", "7", "9", "10", "J", "Q", "K", "8"];
const KIND_ORDER = ["number", "block", "flip", "plus2", "freeze", "sweep", "wild", "wildPlus4", "wildPlus6", "wildSpin"];

function sortClassic(hand: PlayingCard[]): PlayingCard[] {
  return [...hand].sort(
    (a, b) =>
      SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || RANK_ORDER.indexOf(a.rank) - RANK_ORDER.indexOf(b.rank),
  );
}

function sortAction(hand: ActionCard[]): ActionCard[] {
  const colorIndex = (card: ActionCard) => (card.color === "wild" ? 9 : ACTION_COLORS.indexOf(card.color));
  return [...hand].sort(
    (a, b) =>
      colorIndex(a) - colorIndex(b) ||
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      (a.value ?? 0) - (b.value ?? 0),
  );
}

/** The table for both Color Cards rule sets. */
export function ColorTable(props: TableProps & { view: ColorView }) {
  const { room, myId, connection, now, view } = props;
  const classic = view.game === "colorCards";
  const [picking, setPicking] = useState<string | null>(null);
  const [hint, setHint] = useState("");
  const [pending, markPending] = usePending(view.gameStateId, connection.error);

  const names: Record<string, string> = { [view.you.id]: view.you.name };
  for (const other of view.others) names[other.id] = other.name;
  const info = playerLookup(room, names);
  const activity = useActivity(connection, (id) => info(id).name, myId);

  const playing = room.phase === "playing";
  const myTurn = playing && !room.paused && view.currentTurnPlayerId === myId;
  const canAct = myTurn && !pending;
  const playable = new Set(canAct ? view.playableCardIds : []);
  const turnName = info(view.currentTurnPlayerId).name;
  const pendingDraw = classic ? 0 : view.pendingDraw;
  const seated: Array<{ id: string; name: string; cardCount: number; status: string }> = view.others;
  const others = seatOrder(room, myId, seated).filter((other) => other.status !== "left");
  const me = info(myId);

  function send(message: Parameters<typeof connection.send>[0]) {
    setHint("");
    if (connection.send(message)) markPending();
  }

  function tapCard(cardId: string, wild: boolean) {
    if (!canAct) return;
    if (!playable.has(cardId)) {
      setHint(view.canDraw ? "That card does not match. Draw a card instead." : "That card does not match. Pick a glowing card.");
      return;
    }
    if (wild) setPicking(cardId);
    else send({ type: "playCard", cardId, gameStateId: view.gameStateId });
  }

  function choose(choice: Suit | ActionColor) {
    if (!picking) return;
    send(
      classic
        ? { type: "playCard", cardId: picking, declaredSuit: choice as Suit, gameStateId: view.gameStateId }
        : { type: "playCard", cardId: picking, declaredColor: choice as ActionColor, gameStateId: view.gameStateId },
    );
    setPicking(null);
  }

  let headline = `${turnName}’s turn`;
  let detail = "";
  if (room.paused) {
    headline = "Game paused";
    detail = "Everyone is away. Tap I’m back to carry on.";
  } else if (!playing) {
    headline = room.phase === "finished" ? "Match over" : "Round over";
  } else if (myTurn) {
    headline = "Your turn";
    if (view.drawnCardId) detail = "Play the card you drew, or keep it and pass.";
    else if (pendingDraw > 0) detail = view.playableCardIds.length > 0 ? `Stack a draw card, or draw ${pendingDraw}.` : `Draw ${pendingDraw} cards.`;
    else if (view.playableCardIds.length > 0) detail = "Play a glowing card.";
    else detail = classic ? "Nothing matches. Draw a card." : "Nothing matches. Draw until one does.";
  }

  const drawLabel = pendingDraw > 0 ? `Draw ${pendingDraw}` : "Draw";
  const scoreOf = (id: string) => (classic ? (id === myId ? view.you.score : view.others.find((other) => other.id === id)?.score ?? 0) : 0);

  return (
    <div className={`table color-table ${myTurn ? "is-my-turn" : ""}`}>
      <div className="arena">
      <ul className="seats" aria-label="Other players">
        {others.map((other, seatIndex) => {
          const details = info(other.id);
          const active = playing && !room.paused && view.currentTurnPlayerId === other.id;
          const out = other.status === "eliminated";
          return (
            <li key={other.id} style={arcSeat(seatIndex, others.length)} className={`seat ${active ? "is-turn" : ""} ${out ? "is-out" : ""}`} aria-current={active ? "true" : undefined}>
              <TimerRing active={active} deadline={room.turn?.deadline} seconds={room.turn?.seconds} now={now}>
                <Avatar name={other.name} index={details.index} />
              </TimerRing>
              <span className="seat-name">{other.name}</span>
              <span className="seat-meta">
                {out ? "Out" : (
                  <>
                    <CardBack size="xs" />
                    <b className={other.cardCount === 1 ? "is-last" : ""}>{other.cardCount}</b>
                    <span className="sr-only">{other.cardCount === 1 ? "card" : "cards"}</span>
                  </>
                )}
                {classic ? <span className="seat-score">{scoreOf(other.id)} pts</span> : null}
              </span>
              <PresenceTag presence={details.presence} />
            </li>
          );
        })}
      </ul>

      <div className="felt">
        <p className="felt-headline" role="status">
          <strong>{headline}</strong>
          {detail ? <span>{detail}</span> : null}
        </p>

        <div className="piles">
          <button
            type="button"
            className={`pile draw-pile ${canAct && view.canDraw ? "is-ready" : ""}`}
            disabled={!canAct || !view.canDraw}
            onClick={() => send({ type: "drawCard", gameStateId: view.gameStateId })}
            aria-label={`${drawLabel} from the pile. ${view.drawPileCount} cards left.`}
          >
            <CardBack size="lg" />
            <span className="pile-label">{canAct && view.canDraw ? drawLabel : `${view.drawPileCount} left`}</span>
          </button>

          <div className="pile discard-pile" key={view.topDiscard.id}>
            {classic ? <SuitCard card={view.topDiscard} size="lg" /> : <ActionCardFace card={view.topDiscard} size="lg" />}
            {classic ? (
              <span className={`active-badge suit-${view.activeSuit}`}>
                <i aria-hidden="true">{SUIT_SYMBOL[view.activeSuit]}</i> {SUIT_NAME[view.activeSuit]}
              </span>
            ) : (
              <span className={`active-badge color-${view.activeColor}`}>
                <i className="color-dot" aria-hidden="true" /> {COLOR_NAME[view.activeColor]}
              </span>
            )}
          </div>
        </div>

        <div className="felt-notes">
          {pendingDraw > 0 ? <span className="pending-draw">+{pendingDraw} waiting</span> : null}
          {!classic && others.length > 1 ? (
            <span className="direction" aria-label={view.direction === 1 ? "Play goes forward" : "Play is reversed"}>
              {view.direction === 1 ? "↻ Forward" : "↺ Reversed"}
            </span>
          ) : null}
          {classic ? <span className="direction">Round {view.roundNumber} · to {view.targetScore}</span> : null}
        </div>

        <p className="activity" aria-live="polite">{hint || activity}</p>
      </div>
      </div>

      <div className="my-area">
        <div className="my-bar">
          <TimerRing active={myTurn} deadline={room.turn?.deadline} seconds={room.turn?.seconds} now={now}>
            <Avatar name={view.you.name} index={me.index} />
          </TimerRing>
          <div className="my-info">
            <strong>{view.you.name}</strong>
            <span>
              {view.you.hand.length} {view.you.hand.length === 1 ? "card" : "cards"}
              {classic ? ` · ${view.you.score} pts` : ` · out at ${view.cardLimit}`}
            </span>
          </div>
          {view.canEndTurn && myTurn ? (
            <button className="primary-button" type="button" disabled={!canAct} onClick={() => send({ type: "endTurn", gameStateId: view.gameStateId })}>
              Keep it &amp; pass
            </button>
          ) : null}
        </div>

        {view.you.status === "eliminated" ? (
          <p className="out-note" role="status">You are out this game. You can keep watching.</p>
        ) : (
          <div className="hand is-fanned" role="group" aria-label="Your hand" style={{ "--n": view.you.hand.length } as React.CSSProperties}>
            {classic
              ? sortClassic(view.you.hand).map((card, index) => (
                  <SuitCard
                    key={card.id}
                    style={fanCard(index, view.you.hand.length)}
                    card={card}
                    playable={playable.has(card.id)}
                    dimmed={myTurn && !playable.has(card.id)}
                    fresh={card.id === view.drawnCardId}
                    onClick={myTurn ? () => tapCard(card.id, card.rank === "8") : undefined}
                  />
                ))
              : sortAction(view.you.hand).map((card, index) => (
                  <ActionCardFace
                    key={card.id}
                    style={fanCard(index, view.you.hand.length)}
                    card={card}
                    playable={playable.has(card.id)}
                    dimmed={myTurn && !playable.has(card.id)}
                    fresh={card.id === view.drawnCardId}
                    onClick={myTurn ? () => tapCard(card.id, card.color === "wild") : undefined}
                  />
                ))}
          </div>
        )}
      </div>

      {picking ? (
        <Modal title={classic ? "Choose a suit" : "Choose a color"} onClose={() => setPicking(null)}>
          <div className="picker">
            <h2>{classic ? "Choose the next suit" : "Choose the next color"}</h2>
            <div className="picker-grid">
              {classic
                ? SUITS.map((suit) => (
                    <button key={suit} type="button" className={`picker-choice suit-${suit}`} onClick={() => choose(suit)}>
                      <i aria-hidden="true">{SUIT_SYMBOL[suit]}</i>{SUIT_NAME[suit]}
                    </button>
                  ))
                : ACTION_COLORS.map((color) => (
                    <button key={color} type="button" className={`picker-choice color-${color}`} onClick={() => choose(color)}>
                      {COLOR_NAME[color]}
                    </button>
                  ))}
            </div>
          </div>
        </Modal>
      ) : null}

      {classic && room.phase === "roundEnd" ? <RoundEnd {...props} view={view} /> : null}

      {room.phase === "finished" ? (
        <MatchEnd
          {...props}
          standings={[view.you, ...view.others]
            .filter((player) => player.status !== "left")
            .map((player) => ({
              id: player.id,
              name: player.name,
              sort: classic ? scoreOf(player.id) : (room.matchWinnerIds ?? []).includes(player.id) ? 1 : 0,
              value: classic ? `${scoreOf(player.id)} pts` : (room.matchWinnerIds ?? []).includes(player.id) ? "Winner" : "",
            }))
            .sort((a, b) => b.sort - a.sort)}
        />
      ) : null}
    </div>
  );
}

/** Classic Eights: who won the round, what everyone was left holding, and the scores. */
function RoundEnd({ room, myId, connection, now, view }: TableProps & { view: ColorCardsPlayerView }) {
  const winnerId = view.roundWinnerId;
  const players = [view.you, ...view.others].filter((player) => player.status !== "left");
  const winner = players.find((player) => player.id === winnerId);
  const summary = view.roundSummary ?? [];
  const gained = summary.reduce((sum, entry) => sum + entry.points, 0);
  const isOwner = room.ownerId === myId;
  const countdown = countdownText(room.nextRoundAt, now);

  return (
    <Modal title="Round results">
      <div className="result-sheet">
        <p className="eyebrow"><span className="eyebrow-dot" /> Round {view.roundNumber} over</p>
        <h2 className="result-title">{winnerId === myId ? "You win the round!" : `${winner?.name ?? "A player"} wins the round`}</h2>
        <p className="result-gain">+{gained} points</p>

        <ul className="round-hands">
          {players.map((player) => {
            const left = summary.find((entry) => entry.playerId === player.id);
            return (
              <li key={player.id} className={player.id === winnerId ? "is-winner" : ""}>
                <div className="round-hand-top">
                  <span className="standing-name">{player.name}{player.id === myId ? <small>YOU</small> : null}</span>
                  <span className="standing-value">{player.score} / {view.targetScore}</span>
                </div>
                <div className="score-track" aria-hidden="true"><span style={{ width: `${Math.min(100, (player.score / view.targetScore) * 100)}%` }} /></div>
                {left && left.hand.length > 0 ? (
                  <div className="round-hand-cards">
                    {left.hand.map((card) => <SuitCard key={card.id} card={card} size="sm" />)}
                    <span className="round-hand-points">{left.points} pts</span>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>

        {isOwner ? (
          <button className="primary-button is-large" type="button" data-autofocus onClick={() => connection.send({ type: "nextRound" })}>
            Deal the next round{countdown ? ` (${countdown})` : ""}
          </button>
        ) : (
          <p className="result-wait" role="status">Next round starts {countdown ? `in ${countdown}` : "soon"}…</p>
        )}
      </div>
    </Modal>
  );
}
