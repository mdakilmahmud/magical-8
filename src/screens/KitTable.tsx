import { useEffect, useMemo, useState } from "react";
import { CardBack, FaceCard, UnoCardFace } from "../components/Cards";
import { arcSeat, fanCard } from "../lib/seating";
import { Modal } from "../components/Modal";
import { Avatar, TimerRing } from "../components/Timer";
import type { KitCardNeed, KitCardView, KitControl, KitSeatView, KitView } from "../games/kit/types";
import type { PlayingCard } from "../shared/types";
import { countdownText, MatchEnd, playerLookup, PresenceTag, seatOrder, useActivity, usePending, type TableProps } from "./tableShared";

type Size = "sm" | "md" | "lg";

function KitCardFace({ card, size = "md", ...props }: { card: KitCardView; size?: Size; onClick?: () => void; playable?: boolean; dimmed?: boolean; selected?: boolean; style?: React.CSSProperties }) {
  if (card.kind) return <UnoCardFace card={card} size={size} {...props} />;
  if (!card.rank || !card.suit) return <CardBack size={size} label="Face-down card" />;
  return <FaceCard card={card as PlayingCard} size={size} {...props} />;
}

function fits(need: KitCardNeed | undefined, selected: string[]): boolean {
  if (!need) return true;
  if (selected.length < need.min || selected.length > need.max) return false;
  if (!need.sets) return true;
  const key = [...selected].sort().join(",");
  return need.sets.some((set) => [...set].sort().join(",") === key);
}

function SeatCards({ seat, size }: { seat: KitSeatView; size: Size }) {
  if (!seat.cards?.length && !seat.groups?.length) return null;
  return (
    <span className="kit-seat-cards">
      {seat.cards?.length ? (
        <span className="kit-group">{seat.cards.map((card) => <KitCardFace key={card.id} card={card} size={size} />)}</span>
      ) : null}
      {seat.groups?.map((group, index) => (
        <span className="kit-group" key={index}>{group.map((card) => <KitCardFace key={card.id} card={card} size={size} />)}</span>
      ))}
    </span>
  );
}

function AmountControl({ control, disabled, onSend }: { control: Extract<KitControl, { kind: "amount" }>; disabled: boolean; onSend: (value: number) => void }) {
  const [amount, setAmount] = useState(control.min);
  const value = Math.min(control.max, Math.max(control.min, amount));

  return (
    <div className="kit-amount">
      <label>
        <span>{control.label} <b>{value.toLocaleString()}</b></span>
        <input
          type="range"
          min={control.min}
          max={control.max}
          step={control.step}
          value={value}
          aria-label={control.label}
          onChange={(event) => setAmount(Number(event.target.value))}
        />
      </label>
      <button className="action-button is-raise" type="button" disabled={disabled} onClick={() => onSend(value)}>
        {control.label} {value.toLocaleString()}
      </button>
    </div>
  );
}

/** One table for every kit game, drawn from the view the game module describes. */
export function KitTable(props: TableProps & { view: KitView }) {
  const { room, myId, connection, now, view } = props;
  const names = useMemo(() => Object.fromEntries(view.seats.map((seat) => [seat.id, seat.name])), [view.seats]);
  const lookup = playerLookup(room, names);
  const activity = useActivity(connection, (id) => lookup(id).name, myId);
  const [pending, markPending] = usePending(view.gameStateId, connection.error);
  const [selected, setSelected] = useState<string[]>([]);
  const [picking, setPicking] = useState<string | null>(null);
  const mySeat = view.seats.find((seat) => seat.id === myId);
  const others = seatOrder(room, myId, view.seats.filter((seat) => seat.id !== myId));
  const playing = room.phase === "playing";
  const live = connection.connection === "connected";
  const myTurn = playing && (view.controls.length > 0 || view.playable.length > 0);
  const canAct = myTurn && live && !pending;
  const selecting = view.controls.some((control) => control.kind !== "amount" && control.cards);
  const playable = new Set(view.playable);
  const handIds = view.hand.map((card) => card.id).join(",");
  const most = Math.max(0, ...view.controls.map((control) => (control.kind !== "amount" && control.cards ? control.cards.max : 0)));

  // Cards that left the hand, or a new stage, drop out of the selection.
  useEffect(() => {
    setSelected((current) => {
      const kept = selecting ? current.filter((id) => handIds.split(",").includes(id)) : [];
      return kept.length === current.length ? current : kept;
    });
  }, [handIds, selecting]);

  function send(action: string, cards?: string[], value?: string | number) {
    if (!canAct) return;
    const sent = connection.send({ type: "kit", action, cards, value, gameStateId: view.gameStateId });
    if (sent !== false) markPending();
    setSelected([]);
  }

  function tap(id: string) {
    if (!myTurn) return;
    if (selecting) {
      setSelected((current) => {
        if (current.includes(id)) return current.filter((other) => other !== id);
        if (most === 1) return [id];
        return current.length >= most ? current : [...current, id];
      });
    } else if (playable.has(id) && view.wild?.cards.includes(id)) {
      setPicking(id);
    } else if (playable.has(id)) {
      send("play", [id]);
    }
  }

  const countdown = countdownText(room.nextRoundAt, now);
  const isOwner = room.ownerId === myId;

  return (
    <div className={`table kit-table game-${view.game} ${myTurn ? "is-my-turn" : ""}`}>
      <div className="arena">
      <ul className="seats" aria-label="Other players">
        {others.map((seat, seatIndex) => {
          const details = lookup(seat.id);
          return (
            <li key={seat.id} style={arcSeat(seatIndex, others.length)} className={`seat kit-seat ${seat.acting && playing ? "is-turn" : ""} ${seat.out ? "is-out" : ""}`}>
              <TimerRing active={Boolean(seat.acting) && playing} deadline={room.turn?.deadline} seconds={room.turn?.seconds} now={now}>
                <Avatar name={seat.name} index={details.index} />
              </TimerRing>
              <span className="seat-name">{seat.name}{seat.team !== undefined ? <i className={`team-dot team-${seat.team}`} aria-label={`Team ${seat.team + 1}`} /> : null}</span>
              <span className="seat-meta">
                {seat.count !== undefined ? <><CardBack size="xs" /><b className={seat.count === 1 ? "is-last" : ""}>{seat.count}</b></> : null}
                {seat.chips !== undefined ? <span className="seat-chips">{seat.chips.toLocaleString()}</span> : null}
                {seat.score ? <span className="seat-score">{seat.score}</span> : null}
              </span>
              {seat.line ? <span className="seat-bet">{seat.line}</span> : null}
              <SeatCards seat={seat} size="sm" />
              {seat.tags?.map((tag) => <span className="seat-status" key={tag}>{tag}</span>)}
              <PresenceTag presence={details.presence} />
            </li>
          );
        })}
      </ul>

      <div className="felt kit-felt">
        <p className="felt-headline" role="status">
          <strong>{view.headline}</strong>
          {view.hint ? <span>{view.hint}</span> : null}
        </p>

        <div className="kit-zones">
          {view.zones.map((zone) => (
            <div className={`kit-zone zone-${zone.id}`} key={zone.id}>
              <div className="kit-zone-cards">
                {zone.cards.length === 0 && zone.count === undefined ? <span className="card card-slot card-md" aria-hidden="true" /> : null}
                {zone.count !== undefined && zone.cards.length === 0 ? (
                  zone.count > 0 ? <span className="pile draw-pile"><CardBack size="md" label={`${zone.count} cards`} /></span> : <span className="card card-slot card-md" aria-hidden="true" />
                ) : null}
                {zone.cards.map((card, index) => (
                  <span className="kit-played" key={card.id}>
                    <KitCardFace card={card} size="md" />
                    {zone.owners?.[index] ? <small>{zone.owners[index]}</small> : null}
                  </span>
                ))}
              </div>
              {zone.label || zone.count !== undefined ? (
                <span className="pile-label">{[zone.label, zone.count !== undefined ? `${zone.count}` : ""].filter(Boolean).join(" · ")}</span>
              ) : null}
            </div>
          ))}
        </div>

        <div className="felt-notes">
          {view.info.map((line) => <span className="direction" key={line}>{line}</span>)}
        </div>
        <p className="activity" aria-live="polite">{activity}</p>
      </div>
      </div>

      <div className="my-area">
        <div className="my-bar">
          <TimerRing active={Boolean(mySeat?.acting) && playing} deadline={room.turn?.deadline} seconds={room.turn?.seconds} now={now}>
            <Avatar name={mySeat?.name ?? "You"} index={lookup(myId).index} />
          </TimerRing>
          <div className="my-info">
            <strong>
              {mySeat?.name ?? "You"}
              {mySeat?.team !== undefined ? <i className={`team-dot team-${mySeat.team}`} aria-label={`Team ${mySeat.team + 1}`} /> : null}
              {mySeat?.tags?.map((tag) => <span className="seat-status" key={tag}>{tag}</span>)}
            </strong>
            <span>
              {[mySeat?.chips !== undefined ? `${mySeat.chips.toLocaleString()} chips` : "", view.hand.length === 0 && mySeat?.count !== undefined ? `${mySeat.count} ${mySeat.count === 1 ? "card" : "cards"}` : "", mySeat?.score, mySeat?.line].filter(Boolean).join(" · ")}
            </span>
          </div>
        </div>

        {mySeat ? <SeatCards seat={mySeat} size="md" /> : null}

        {view.controls.length > 0 && playing ? (
          <div className="kit-controls" role="group" aria-label="Your move">
            {view.controls.map((control) => {
              if (control.kind === "amount") {
                return <AmountControl key={control.action} control={control} disabled={!canAct} onSend={(value) => send(control.action, undefined, value)} />;
              }

              const ready = canAct && fits(control.cards, selected);
              const cards = control.cards ? selected : undefined;

              if (control.kind === "choice") {
                return (
                  <fieldset className="kit-choice" key={control.action}>
                    <legend>{control.label}</legend>
                    <div className="kit-choice-options">
                      {control.options.map((option) => (
                        <button className="ghost-button" type="button" key={String(option.value)} disabled={!ready} onClick={() => send(control.action, cards, option.value)}>
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                );
              }

              return (
                <button
                  key={control.action}
                  type="button"
                  className={`action-button ${control.tone === "primary" ? "is-raise" : control.tone === "danger" ? "is-fold" : "is-call"}`}
                  disabled={!ready}
                  onClick={() => send(control.action, cards)}
                >
                  {control.label}
                </button>
              );
            })}
          </div>
        ) : null}

        {view.hand.length > 0 ? (
          <div className="hand kit-hand is-fanned" role="group" aria-label="Your hand" style={{ "--n": view.hand.length } as React.CSSProperties}>
            {view.hand.map((card, index) => (
              <KitCardFace
                key={card.id}
                card={card}
                style={fanCard(index, view.hand.length)}
                playable={selecting ? selected.includes(card.id) : playable.has(card.id)}
                selected={selected.includes(card.id)}
                dimmed={myTurn && !selecting && view.playable.length > 0 && !playable.has(card.id)}
                onClick={myTurn && (selecting || playable.has(card.id)) ? () => tap(card.id) : undefined}
              />
            ))}
          </div>
        ) : mySeat?.out ? (
          <p className="out-note" role="status">You are out. You can keep watching.</p>
        ) : null}
      </div>

      {picking && view.wild ? (
        <Modal title="Choose a color" onClose={() => setPicking(null)}>
          <div className="picker">
            <h2>Choose the next color</h2>
            <div className="picker-grid">
              {view.wild.colors.map((color) => (
                <button key={color} type="button" className={`picker-choice color-${color}`} onClick={() => { send("play", [picking], color); setPicking(null); }}>
                  {color[0].toUpperCase() + color.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </Modal>
      ) : null}

      {room.phase === "roundEnd" && view.summary ? (
        <Modal title="Round results">
          <div className="result-sheet">
            <p className="eyebrow"><span className="eyebrow-dot" /> Round over</p>
            <SummaryBody view={view} myId={myId} />
            {isOwner ? (
              <button className="primary-button is-large" type="button" data-autofocus onClick={() => connection.send({ type: "nextRound" })}>
                Deal the next round{countdown ? ` (${countdown})` : ""}
              </button>
            ) : (
              <p className="result-wait" role="status">Next round starts {countdown ? `in ${countdown}` : "soon"}…</p>
            )}
          </div>
        </Modal>
      ) : null}

      {room.phase === "finished" ? (
        <MatchEnd {...props} standings={view.standings} note={view.summary?.lines.join(" ")} />
      ) : null}
    </div>
  );
}

function SummaryBody({ view, myId }: { view: KitView; myId: string }) {
  const summary = view.summary!;
  const mine = view.seats.find((seat) => seat.id === myId)?.name;

  return (
    <>
      <h2 className="result-title">{summary.title}</h2>
      {summary.lines.map((line) => <p className="result-wait" key={line}>{line}</p>)}
      {summary.rows?.length ? (
        <table className="kit-summary">
          {summary.columns ? (
            <thead><tr><th scope="col">Player</th>{summary.columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
          ) : null}
          <tbody>
            {summary.rows.map((row) => (
              <tr key={row.name} className={row.name === mine ? "is-me" : ""}>
                <th scope="row">{row.name}</th>
                {row.cells.map((cell, index) => <td key={index}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </>
  );
}
