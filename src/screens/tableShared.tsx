import { useEffect, useState } from "react";
import { COLOR_NAME, describeActionCard, SUIT_NAME, SUIT_SYMBOL } from "../components/Cards";
import { Modal } from "../components/Modal";
import { secondsLeft } from "../components/Timer";
import type { ActionCard, ActionColor } from "../games/color-cards/action/types";
import type { RoomConnection } from "../net/useRoom";
import type { Presence, PublicEvent, PublicRoom } from "../shared/protocol";
import type { Suit } from "../shared/types";

export interface TableProps {
  room: PublicRoom;
  myId: string;
  connection: RoomConnection;
  /** Server-corrected clock, updated a few times a second. */
  now: number;
  onLeave: () => void;
}

export interface PlayerInfo {
  name: string;
  presence: Presence | "left";
  /** Position in the room, used for a stable avatar color. */
  index: number;
}

/** Looks up live room details for a player id, with a fallback for players who left. */
export function playerLookup(room: PublicRoom, fallbackNames: Record<string, string>) {
  return (id: string): PlayerInfo => {
    const index = room.players.findIndex((player) => player.id === id);
    if (index >= 0) {
      const player = room.players[index];
      return { name: player.name, presence: player.presence, index };
    }
    return { name: fallbackNames[id] ?? "A player", presence: "left", index: 7 };
  };
}

/** Puts the other players in turn order, starting with the one after you. */
export function seatOrder<Other extends { id: string }>(room: PublicRoom, myId: string, others: Other[]): Other[] {
  const position = (id: string) => room.players.findIndex((player) => player.id === id);
  const mine = position(myId);
  const after = others.filter((other) => position(other.id) > mine);
  const before = others.filter((other) => position(other.id) <= mine);
  return [...after, ...before];
}

function field<Value>(event: PublicEvent, key: string): Value | undefined {
  return event[key] as Value | undefined;
}

/** Turns the latest server events into one short line of plain text. */
export function describeEvents(events: PublicEvent[], nameOf: (id: string) => string, myId: string): string {
  const lines: string[] = [];
  const who = (event: PublicEvent) => {
    const id = field<string>(event, "playerId");
    if (!id) return "Someone";
    return id === myId ? "You" : nameOf(id);
  };
  const isMe = (event: PublicEvent) => field<string>(event, "playerId") === myId;
  const winners = (event: PublicEvent) => {
    const ids = field<string[]>(event, "winnerIds") ?? [];
    return ids.map((id) => (id === myId ? "You" : nameOf(id))).join(" and ");
  };

  for (const event of events) {
    switch (event.type) {
      case "playerJoined":
        lines.push(`${field<string>(event, "name") ?? "Someone"} joined.`);
        break;
      case "roundStarted":
        lines.push(`Round ${field<number>(event, "roundNumber") ?? ""} begins.`);
        break;
      case "cardPlayed": {
        const card = field<ActionCard>(event, "card");
        const cardId = field<string>(event, "cardId");
        const suit = field<Suit>(event, "declaredSuit");
        const color = field<ActionColor>(event, "declaredColor");
        let name = "a card";
        if (card) name = describeActionCard(card);
        else if (cardId) {
          const [, cardSuit, rank] = cardId.split("-");
          if (cardSuit in SUIT_SYMBOL) name = `${rank}${SUIT_SYMBOL[cardSuit as Suit]}`;
        }
        const choice = suit ? ` and chose ${SUIT_NAME[suit].toLowerCase()}` : color ? ` and chose ${COLOR_NAME[color].toLowerCase()}` : "";
        lines.push(`${who(event)} played ${name}${choice}.`);
        break;
      }
      case "cardDrawn":
        lines.push(`${who(event)} drew a card.`);
        break;
      case "cardsDrawn": {
        const count = field<number>(event, "count") ?? 0;
        if (count > 0) lines.push(`${who(event)} drew ${count} card${count === 1 ? "" : "s"}.`);
        break;
      }
      case "cardsSwept":
        lines.push(`${field<number>(event, "count") ?? 0} more swept away.`);
        break;
      case "playerSkipped":
        lines.push(`${who(event)} ${isMe(event) ? "were" : "was"} skipped.`);
        break;
      case "everyoneSkipped":
        lines.push(`${who(event)} froze the table and ${isMe(event) ? "play" : "plays"} again.`);
        break;
      case "directionChanged":
        lines.push("Play changed direction.");
        break;
      case "playerKnockedOut":
        lines.push(`${who(event)} ${isMe(event) ? "are" : "is"} out with too many cards.`);
        break;
      case "turnEnded":
        lines.push(`${who(event)} passed.`);
        break;
      case "playerTimedOut":
        lines.push(`${who(event)} ran out of time.`);
        break;
      case "playerAway":
        lines.push(`${who(event)} ${isMe(event) ? "are" : "is"} away.`);
        break;
      case "playerBack":
        lines.push(`${who(event)} ${isMe(event) ? "are" : "is"} back.`);
        break;
      case "playerLeftRoom":
        lines.push(`${field<string>(event, "name") ?? "A player"} left the table.`);
        break;
      case "ownerChanged":
        lines.push(`${who(event)} ${isMe(event) ? "are" : "is"} the host now.`);
        break;
      case "roundWon":
        lines.push(`${who(event)} won the round!`);
        break;
      case "handStarted":
        lines.push("New hand.");
        break;
      case "playerFolded":
        lines.push(`${who(event)} folded.`);
        break;
      case "playerChecked":
        lines.push(`${who(event)} checked.`);
        break;
      case "playerCalled":
        lines.push(`${who(event)} called ${field<number>(event, "amount") ?? ""}.`);
        break;
      case "playerRaised":
        lines.push(`${who(event)} raised to ${field<number>(event, "amount") ?? ""}.`);
        break;
      case "playerAllIn":
        lines.push(`${who(event)} went all-in.`);
        break;
      case "flopDealt":
        lines.push("The flop.");
        break;
      case "turnDealt":
        lines.push("The turn.");
        break;
      case "riverDealt":
        lines.push("The river.");
        break;
      case "note": {
        const text = field<string>(event, "text");
        if (text) lines.push(text);
        break;
      }
      case "potAwarded":
        lines.push(`${winners(event)} won the pot.`);
        break;
      default:
        break;
    }
  }

  return lines.slice(-2).join(" ");
}

/** Keeps the most recent activity line on screen between updates. */
export function useActivity(connection: RoomConnection, nameOf: (id: string) => string, myId: string): string {
  const [text, setText] = useState("");
  const { batch } = connection;

  useEffect(() => {
    const next = describeEvents(batch.events, nameOf, myId);
    if (next) setText(next);
    // Names only matter at the moment the events arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch]);

  return text;
}

/** True from the moment a move is sent until the server answers. */
export function usePending(stateId: number, error: string): [boolean, () => void] {
  const [sentAt, setSentAt] = useState<number | null>(null);

  useEffect(() => {
    if (error) setSentAt(null);
  }, [error]);

  useEffect(() => {
    if (sentAt === null) return;
    const timer = window.setTimeout(() => setSentAt(null), 3000);
    return () => window.clearTimeout(timer);
  }, [sentAt]);

  return [sentAt === stateId, () => setSentAt(stateId)];
}

export function PresenceTag({ presence }: { presence: PlayerInfo["presence"] }) {
  if (presence === "active") return null;
  const label = presence === "away" ? "Away" : presence === "left" ? "Left" : "Offline";
  return <span className={`presence-tag presence-${presence}`}>{label}</span>;
}

interface Standing {
  id: string;
  name: string;
  value: string;
}

interface MatchEndProps extends TableProps {
  standings: Standing[];
  note?: string;
}

/** The end-of-match sheet shared by every game. */
export function MatchEnd({ room, myId, connection, onLeave, standings, note }: MatchEndProps) {
  const [hidden, setHidden] = useState(false);
  const winners = room.matchWinnerIds ?? [];
  const iWon = winners.includes(myId);
  const names = standings.filter((entry) => winners.includes(entry.id)).map((entry) => entry.name);
  const isOwner = room.ownerId === myId;
  const title = iWon
    ? winners.length > 1 ? "You share the win!" : "You win the match!"
    : names.length > 0 ? `${names.join(" and ")} ${names.length > 1 ? "win" : "wins"} the match` : "The match is over";

  if (hidden) {
    return (
      <div className="results-bar">
        <span>{title}</span>
        <button className="primary-button" type="button" onClick={() => setHidden(false)}>Results</button>
      </div>
    );
  }

  return (
    <Modal title="Match results">
      <div className="result-sheet">
        <div className="result-burst" aria-hidden="true">{iWon ? "🏆" : "✦"}</div>
        <p className="eyebrow"><span className="eyebrow-dot" /> Match over</p>
        <h2 className="result-title">{title}</h2>
        {note ? <p className="result-wait">{note}</p> : null}
        <ol className="standings">
          {standings.map((entry, index) => (
            <li key={entry.id} className={winners.includes(entry.id) ? "is-winner" : ""}>
              <span className="standing-place">{index + 1}</span>
              <span className="standing-name">{entry.name}{entry.id === myId ? <small>YOU</small> : null}</span>
              <span className="standing-value">{entry.value}</span>
            </li>
          ))}
        </ol>
        {isOwner ? (
          <button className="primary-button is-large" type="button" data-autofocus onClick={() => connection.send({ type: "playAgain" })}>
            Back to the lobby for another
          </button>
        ) : (
          <p className="result-wait" role="status">Waiting for the host to open the lobby again…</p>
        )}
        <div className="result-links">
          <button className="ghost-button" type="button" onClick={() => setHidden(true)}>See the table</button>
          <button className="ghost-button" type="button" onClick={onLeave}>Leave room</button>
        </div>
      </div>
    </Modal>
  );
}

/** "Next round in 12s" text that counts down against the server clock. */
export function countdownText(at: number | undefined, now: number): string | null {
  const left = secondsLeft(at, now);
  return left === null ? null : `${left}s`;
}
