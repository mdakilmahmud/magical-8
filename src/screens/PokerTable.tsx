import { useState } from "react";
import { arcSeat } from "../lib/seating";
import { CardBack, CardSlot, FaceCard } from "../components/Cards";
import { Avatar, TimerRing } from "../components/Timer";
import type { PokerLegalActions, PokerPlayerView } from "../games/poker/types";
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

const STREET_LABEL = { preflop: "Before the flop", flop: "Flop", turn: "Turn", river: "River", showdown: "Showdown" } as const;
const STATUS_LABEL = { active: "", folded: "Folded", allIn: "All-in", eliminated: "Out" } as const;

const chips = (amount: number) => amount.toLocaleString();

interface RaiseProps {
  view: PokerPlayerView;
  legal: PokerLegalActions;
  disabled: boolean;
  onRaise: (amount: number) => void;
  onCancel: () => void;
}

/** Pick a bet size with presets, a slider, or one big blind at a time. */
function RaisePanel({ view, legal, disabled, onRaise, onCancel }: RaiseProps) {
  const [amount, setAmount] = useState(legal.minRaiseTo);
  const clamp = (value: number) => Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.round(value)));
  const value = clamp(amount);
  const potAfterCall = view.pot + view.toCall;
  const verb = view.currentBet === 0 ? "Bet" : "Raise to";
  const allIn = value >= legal.maxRaiseTo;
  const presets: Array<[label: string, to: number]> = [
    ["Min", legal.minRaiseTo],
    ["½ pot", view.currentBet + potAfterCall / 2],
    ["Pot", view.currentBet + potAfterCall],
    ["Max", legal.maxRaiseTo],
  ];

  return (
    <div className="raise-panel" role="group" aria-label="Choose your bet">
      <div className="raise-presets">
        {presets.map(([label, to]) => (
          <button key={label} type="button" className={clamp(to) === value ? "is-selected" : ""} onClick={() => setAmount(clamp(to))}>{label}</button>
        ))}
      </div>
      <div className="raise-slider">
        <button type="button" aria-label="Lower the bet" onClick={() => setAmount(clamp(value - view.bigBlind))} disabled={value <= legal.minRaiseTo}>−</button>
        <input
          type="range"
          aria-label={`${verb} amount`}
          min={legal.minRaiseTo}
          max={legal.maxRaiseTo}
          step={1}
          value={value}
          onChange={(event) => setAmount(Number(event.target.value))}
        />
        <button type="button" aria-label="Raise the bet" onClick={() => setAmount(clamp(value + view.bigBlind))} disabled={value >= legal.maxRaiseTo}>+</button>
      </div>
      <div className="raise-confirm">
        <button className="ghost-button" type="button" onClick={onCancel}>Back</button>
        <button className="primary-button is-large" type="button" disabled={disabled} onClick={() => onRaise(value)}>
          {allIn ? `All-in ${chips(value)}` : `${verb} ${chips(value)}`}
        </button>
      </div>
    </div>
  );
}

export function PokerTable(props: TableProps & { view: PokerPlayerView }) {
  const { room, myId, connection, now, view } = props;
  const [raising, setRaising] = useState<number | null>(null);
  const [pending, markPending] = usePending(view.gameStateId, connection.error);

  const names: Record<string, string> = { [view.you.id]: view.you.name };
  for (const other of view.others) names[other.id] = other.name;
  const info = playerLookup(room, names);
  const activity = useActivity(connection, (id) => info(id).name, myId);

  const playing = room.phase === "playing";
  const handOver = !playing;
  const myTurn = playing && !room.paused && view.currentPlayerId === myId;
  const legal = myTurn ? view.legal : undefined;
  const others = seatOrder(room, myId, view.others);
  const me = info(myId);
  const winnings = view.winnings ?? {};
  const showRaise = raising === view.gameStateId && legal?.canRaise;
  const countdown = countdownText(room.nextRoundAt, now);

  function act(action: "fold" | "check" | "call" | "allIn" | "raise", amount?: number) {
    const sent = connection.send(
      action === "raise"
        ? { type: "poker", action, amount: amount ?? 0, gameStateId: view.gameStateId }
        : { type: "poker", action, gameStateId: view.gameStateId },
    );
    if (sent) markPending();
    setRaising(null);
  }

  let headline: string;
  if (room.paused) headline = "Game paused · everyone is away";
  else if (handOver) {
    const winners = view.winnerIds.map((id) => (id === myId ? "You" : info(id).name));
    const amount = view.winnerIds.length === 1 ? winnings[view.winnerIds[0]] : undefined;
    headline = winners.length > 0
      ? `${winners.join(" and ")} ${winners.length > 1 || winners[0] === "You" ? "win" : "wins"}${amount ? ` ${chips(amount)}` : " the pot"}`
      : "Hand over";
  } else if (myTurn) headline = "Your turn";
  else if (view.currentPlayerId) headline = `${info(view.currentPlayerId).name}’s turn`;
  else headline = "Dealing…";

  let waitNote = "";
  if (view.you.status === "eliminated") waitNote = "You are out of chips. You can keep watching.";
  else if (handOver && room.phase === "roundEnd") waitNote = `Next hand ${countdown ? `in ${countdown}` : "soon"}…`;
  else if (view.you.status === "folded") waitNote = "You folded. You are back in next hand.";
  else if (view.you.status === "allIn") waitNote = "You are all-in. Good luck.";
  else if (!myTurn && view.currentPlayerId) waitNote = `Waiting for ${info(view.currentPlayerId).name}…`;

  return (
    <div className={`table poker-table ${myTurn ? "is-my-turn" : ""}`}>
      <div className="arena">
      <ul className="seats poker-seats" aria-label="Other players">
        {others.map((other, seatIndex) => {
          const details = info(other.id);
          const active = playing && !room.paused && view.currentPlayerId === other.id;
          const won = handOver && view.winnerIds.includes(other.id);
          return (
            <li
              key={other.id}
              style={arcSeat(seatIndex, others.length)}
              className={`seat poker-seat status-${other.status} ${active ? "is-turn" : ""} ${won ? "is-winner" : ""}`}
              aria-current={active ? "true" : undefined}
            >
              <TimerRing active={active} deadline={room.turn?.deadline} seconds={room.turn?.seconds} now={now}>
                <Avatar name={other.name} index={details.index} />
              </TimerRing>
              <span className="seat-name">
                {other.name}
                {view.buttonPlayerId === other.id ? <abbr className="dealer-chip" title="Dealer">D</abbr> : null}
              </span>
              <span className="seat-chips">{chips(other.chips)}</span>
              <span className="seat-cards">
                {other.holeCards
                  ? other.holeCards.map((card) => <FaceCard key={card.id} card={card} size="sm" />)
                  : other.status === "folded" || other.status === "eliminated"
                    ? <span className="seat-status">{STATUS_LABEL[other.status]}</span>
                    : Array.from({ length: other.cardCount }, (_, index) => <CardBack key={index} size="sm" />)}
              </span>
              {other.handName ? <span className="seat-hand">{other.handName}</span> : null}
              {other.status === "allIn" ? <span className="seat-status is-allin">All-in</span> : null}
              {winnings[other.id] ? <span className="seat-win">+{chips(winnings[other.id])}</span> : other.betThisStreet > 0 ? <span className="seat-bet">Bet {chips(other.betThisStreet)}</span> : null}
              <PresenceTag presence={details.presence} />
            </li>
          );
        })}
      </ul>

      <div className="felt poker-felt">
        <p className="felt-headline" role="status"><strong>{headline}</strong></p>
        <div className="board" role="group" aria-label="Cards on the table">
          {view.board.map((card) => <FaceCard key={card.id} card={card} size="md" />)}
          {Array.from({ length: 5 - view.board.length }, (_, index) => <CardSlot key={index} size="md" />)}
        </div>
        <div className="pot">
          <span className="pot-chip" aria-hidden="true" />
          <strong>Pot {chips(view.pot)}</strong>
        </div>
        <div className="felt-notes">
          <span className="direction">{STREET_LABEL[view.street]}</span>
          <span className="direction">Blinds {view.smallBlind}/{view.bigBlind}</span>
          <span className="direction">Hand {view.handsCompleted + (handOver ? 0 : 1)}{room.settings.pokerFormat === "handLimit" ? ` of ${room.settings.handLimit}` : ""}</span>
        </div>
        <p className="activity" aria-live="polite">{activity}</p>
      </div>
      </div>

      <div className="my-area">
        <div className="my-bar">
          <TimerRing active={myTurn} deadline={room.turn?.deadline} seconds={room.turn?.seconds} now={now}>
            <Avatar name={view.you.name} index={me.index} />
          </TimerRing>
          <div className="my-info">
            <strong>
              {view.you.name}
              {view.buttonPlayerId === myId ? <abbr className="dealer-chip" title="Dealer">D</abbr> : null}
            </strong>
            <span>
              {chips(view.you.chips)} chips
              {winnings[myId] ? <b className="seat-win"> +{chips(winnings[myId])}</b> : view.you.betThisStreet > 0 ? ` · bet ${chips(view.you.betThisStreet)}` : ""}
            </span>
          </div>
          <div className="my-cards">
            {view.you.holeCards.map((card) => <FaceCard key={card.id} card={card} size="md" />)}
            {view.yourHandName && view.you.holeCards.length > 0 ? <span className="seat-hand">{view.yourHandName}</span> : null}
          </div>
        </div>

        {legal ? (
          showRaise ? (
            <RaisePanel view={view} legal={legal} disabled={pending} onRaise={(amount) => act(amount >= legal.maxRaiseTo ? "allIn" : "raise", amount)} onCancel={() => setRaising(null)} />
          ) : (
            <div className="action-bar" role="group" aria-label="Your move">
              <button className="action-button is-fold" type="button" disabled={pending || !legal.canFold} onClick={() => act("fold")}>Fold</button>
              {legal.canCheck ? (
                <button className="action-button is-call" type="button" disabled={pending} onClick={() => act("check")}>Check</button>
              ) : (
                <button className="action-button is-call" type="button" disabled={pending} onClick={() => act("call")}>
                  Call {chips(legal.callAmount)}
                </button>
              )}
              {legal.canRaise ? (
                <button className="action-button is-raise" type="button" disabled={pending} onClick={() => setRaising(view.gameStateId)}>
                  {view.currentBet === 0 ? "Bet" : "Raise"}
                </button>
              ) : legal.canAllIn ? (
                <button className="action-button is-raise" type="button" disabled={pending} onClick={() => act("allIn")}>
                  All-in {chips(view.you.chips)}
                </button>
              ) : null}
            </div>
          )
        ) : (
          <p className="out-note" role="status">{waitNote}</p>
        )}
      </div>

      {room.phase === "finished" ? (
        <MatchEnd
          {...props}
          standings={[view.you, ...view.others]
            .map((player) => ({ id: player.id, name: player.name, amount: player.chips, value: `${chips(player.chips)} chips` }))
            .sort((a, b) => b.amount - a.amount)}
        />
      ) : null}
    </div>
  );
}
