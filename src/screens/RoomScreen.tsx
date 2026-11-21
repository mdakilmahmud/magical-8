import { useEffect, useRef, useState } from "react";
import { Modal } from "../components/Modal";
import { useNow } from "../components/Timer";
import { navigate } from "../lib/router";
import { playSound } from "../lib/sound";
import { clearSeat, loadSeat, type Seat } from "../net/session";
import { useRoom, type RemovedReason } from "../net/useRoom";
import type { GameView, PublicEvent } from "../shared/protocol";
import { ColorTable } from "./ColorTable";
import { KitTable } from "./KitTable";
import { gameTitle, Lobby } from "./Lobby";
import { PokerTable } from "./PokerTable";
import type { RulesTopic } from "./Rules";

const REMOVED_TEXT: Record<RemovedReason, { title: string; body: string }> = {
  kicked: { title: "You were removed", body: "The host removed you from this room." },
  left: { title: "You left the room", body: "Thanks for playing." },
  disconnected: { title: "Your seat was given up", body: "You were disconnected for too long, so the game went on without you." },
  closed: { title: "This room has closed", body: "The room no longer exists. Start a new one to keep playing." },
  replaced: { title: "Opened somewhere else", body: "This seat is now being played from another tab or device." },
};

function currentTurn(view: GameView | null, myId: string): string | undefined {
  if (!view) return undefined;
  if ("kit" in view) {
    if (view.controls.length > 0 || view.playable.length > 0) return myId;
    return view.seats.find((seat) => seat.acting)?.id;
  }
  return view.game === "poker" ? view.currentPlayerId : view.currentTurnPlayerId;
}

function soundFor(events: PublicEvent[]): Parameters<typeof playSound>[0] | null {
  const types = new Set(events.map((event) => event.type));
  if (types.has("matchEnded") || types.has("roundWon") || types.has("potAwarded")) return "win";
  if (types.has("cardPlayed")) return "play";
  if (types.has("playerCalled") || types.has("playerRaised") || types.has("playerAllIn")) return "chips";
  if (types.has("cardDrawn") || types.has("cardsDrawn") || types.has("handStarted")) return "draw";
  if (types.has("playerTimedOut")) return "alert";
  const noted = events.map((event) => event.sound).filter((sound) => typeof sound === "string").pop();
  if (noted === "play" || noted === "draw" || noted === "chips" || noted === "win" || noted === "alert") return noted;
  if (types.has("note")) return "play";
  return null;
}

export function RoomScreen({ pin, onRulesTopic }: { pin: string; onRulesTopic: (topic: RulesTopic | undefined) => void }) {
  const [seat] = useState(() => loadSeat(pin));

  useEffect(() => {
    if (!seat) navigate(`/join/${pin}`, true);
  }, [seat, pin]);

  return seat ? <LiveRoom seat={seat} onRulesTopic={onRulesTopic} /> : null;
}

function LiveRoom({ seat, onRulesTopic }: { seat: Seat; onRulesTopic: (topic: RulesTopic | undefined) => void }) {
  const connection = useRoom(seat, null);
  const { room, view, removed, batch } = connection;
  const [confirmLeave, setConfirmLeave] = useState(false);
  const myId = seat.playerId;
  const ticking = room?.turn?.deadline !== undefined || room?.nextRoundAt !== undefined;
  const now = useNow(ticking, connection.clockOffset);
  const lastTurn = useRef<string | undefined>(undefined);
  const topic: RulesTopic | undefined = !room
    ? undefined
    : room.game === "colorCards"
      ? room.settings.colorMode === "action" ? "colorAction" : "colorCards"
      : room.game;

  useEffect(() => {
    onRulesTopic(topic);
    return () => onRulesTopic(undefined);
  }, [topic, onRulesTopic]);

  useEffect(() => {
    const sound = soundFor(batch.events);
    if (sound) playSound(sound);
  }, [batch]);

  const turn = room?.phase === "playing" ? currentTurn(view, myId) : undefined;
  useEffect(() => {
    if (turn === myId && lastTurn.current !== myId) {
      playSound("turn");
      if (document.hidden && "vibrate" in navigator) navigator.vibrate?.(120);
    }
    lastTurn.current = turn;
  }, [turn, myId]);

  useEffect(() => {
    if (removed && removed !== "replaced") clearSeat(seat.pin);
  }, [removed, seat.pin]);

  useEffect(() => {
    document.title = room ? `${turn === myId ? "Your turn · " : ""}${gameTitle(room)} · Crazy Eight` : "Crazy Eight";
    return () => {
      document.title = "Crazy Eight";
    };
  }, [room, turn, myId]);

  function leave() {
    setConfirmLeave(false);
    // If the message cannot be sent the server drops the seat by itself later.
    connection.send({ type: "leave" });
    clearSeat(seat.pin);
    navigate("/");
  }

  if (removed) {
    const text = REMOVED_TEXT[removed];
    return (
      <section className="notice-card" role="alert">
        <h1 className="notice-title">{text.title}</h1>
        <p>{text.body}</p>
        {removed === "replaced" ? (
          <button className="primary-button is-large" type="button" onClick={() => window.location.reload()}>Play here instead</button>
        ) : null}
        <button className={removed === "replaced" ? "ghost-button" : "primary-button is-large"} type="button" onClick={() => navigate("/")}>Back to home</button>
      </section>
    );
  }

  if (!room) {
    return (
      <section className="notice-card" role="status">
        <span className="status-pulse" />
        <p>Connecting to room {seat.pin}…</p>
      </section>
    );
  }

  const me = room.players.find((player) => player.id === myId);
  const tableProps = { room, myId, connection, now, onLeave: () => setConfirmLeave(true) };

  return (
    <div className={`room ${room.phase === "lobby" ? "" : "is-table"}`}>
      {room.phase === "lobby" ? null : (
        <div className="room-bar">
          <span className="room-chip">PIN <strong>{room.pin}</strong></span>
          <span className="room-game">{gameTitle(room)}</span>
          <button className="ghost-button" type="button" onClick={() => setConfirmLeave(true)}>Leave</button>
        </div>
      )}

      {connection.connection !== "connected" ? (
        <div className="banner is-warning" role="status">
          <span className="status-pulse" /> Connection lost. Reconnecting… your seat is safe.
        </div>
      ) : null}

      {room.phase !== "lobby" && me?.presence === "away" ? (
        <div className="banner is-away" role="alert">
          <span>You missed two turns, so you are marked away and skipped.</span>
          <button className="primary-button" type="button" onClick={() => connection.send({ type: "imBack" })}>I’m back</button>
        </div>
      ) : null}

      {room.phase !== "lobby" && connection.error ? <div className="banner is-error" role="alert">{connection.error}</div> : null}

      {room.phase === "lobby" || !view ? (
        <>
          <Lobby room={room} myId={myId} connection={connection} />
          <p className="lobby-leave"><button className="ghost-button" type="button" onClick={() => setConfirmLeave(true)}>Leave room</button></p>
        </>
      ) : "kit" in view ? (
        <KitTable {...tableProps} view={view} />
      ) : view.game === "poker" ? (
        <PokerTable {...tableProps} view={view} />
      ) : (
        <ColorTable {...tableProps} view={view} />
      )}

      {confirmLeave ? (
        <Modal title="Leave the room?" onClose={() => setConfirmLeave(false)}>
          <div className="result-sheet">
            <h2 className="result-title">Leave this room?</h2>
            <p className="result-wait">
              {room.phase === "lobby" ? "You can join again with the PIN." : "You give up your seat and cannot come back to this game."}
            </p>
            <div className="result-links">
              <button className="ghost-button" type="button" data-autofocus onClick={() => setConfirmLeave(false)}>Stay</button>
              <button className="primary-button is-danger" type="button" onClick={leave}>Leave</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
