import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, GameView, PublicEvent, PublicRoom, ServerMessage } from "../shared/protocol";
import { roomInfo } from "./api";
import type { Seat } from "./session";

export type ConnectionState = "connecting" | "connected" | "reconnecting";
export type RemovedReason = Extract<ServerMessage, { type: "removed" }>["reason"];

export interface EventBatch {
  seq: number;
  events: PublicEvent[];
}

export interface RoomConnection {
  room: PublicRoom | null;
  view: GameView | null;
  connection: ConnectionState;
  /** The last thing the server refused, shown briefly. */
  error: string;
  removed: RemovedReason | null;
  /** Server clock minus this device's clock, in milliseconds. */
  clockOffset: number;
  /** What happened in the latest update, for sounds and the activity line. */
  batch: EventBatch;
  /** Returns false when the message could not be sent. */
  send: (message: ClientMessage) => boolean;
}

const PING_MS = 25_000;
const ERROR_MS = 4_000;

/** Keeps one live connection to a room and exposes the latest server state. */
export function useRoom(seat: Seat, initialRoom: PublicRoom | null): RoomConnection {
  const [room, setRoom] = useState<PublicRoom | null>(initialRoom);
  const [view, setView] = useState<GameView | null>(null);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState<RemovedReason | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [batch, setBatch] = useState<EventBatch>({ seq: 0, events: [] });
  const socketRef = useRef<WebSocket | null>(null);
  const errorTimer = useRef<number | undefined>(undefined);

  const showError = useCallback((message: string) => {
    setError(message);
    window.clearTimeout(errorTimer.current);
    errorTimer.current = window.setTimeout(() => setError(""), ERROR_MS);
  }, []);

  useEffect(() => {
    let stopped = false;
    let retryTimer: number | undefined;
    let pingTimer: number | undefined;
    let retryDelay = 500;
    let everSynced = false;
    let lastSeq = -1;
    let socket: WebSocket | null = null;

    const stop = (reason: RemovedReason) => {
      stopped = true;
      setRemoved(reason);
      window.clearTimeout(retryTimer);
      window.clearInterval(pingTimer);
    };

    const connect = () => {
      if (stopped) return;
      const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
      const current = new WebSocket(`${scheme}//${window.location.host}/api/rooms/${seat.pin}/ws`);
      socket = current;
      socketRef.current = current;
      let opened = false;

      current.addEventListener("open", () => {
        opened = true;
        current.send(JSON.stringify({ type: "authenticate", playerId: seat.playerId, token: seat.token }));
        pingTimer = window.setInterval(() => {
          if (current.readyState === WebSocket.OPEN) current.send('{"type":"ping"}');
        }, PING_MS);
      });

      current.addEventListener("message", (event) => {
        let message: ServerMessage;
        try {
          message = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        if (message.type === "sync") {
          // A reconnect can replay an older snapshot; never go backwards.
          if (message.seq < lastSeq) return;
          lastSeq = message.seq;
          everSynced = true;
          retryDelay = 500;
          setRoom(message.room);
          setView(message.view);
          setClockOffset(message.room.serverNow - Date.now());
          setConnection("connected");
          if (message.events.length > 0) setBatch({ seq: message.seq, events: message.events });
        } else if (message.type === "error") {
          showError(message.message);
        } else if (message.type === "removed") {
          stop(message.reason);
        }
      });

      current.addEventListener("close", () => {
        window.clearInterval(pingTimer);
        if (socketRef.current === current) socketRef.current = null;
        if (stopped) return;

        setConnection(everSynced ? "reconnecting" : "connecting");
        retryTimer = window.setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 8000);

        // A socket that never opened may mean the room is gone for good.
        if (!opened) {
          roomInfo(seat.pin)
            .then((info) => {
              if (info === null && !stopped) stop("closed");
            })
            .catch(() => undefined);
        }
      });

      current.addEventListener("error", () => current.close());
    };

    connect();

    // Phones suspend sockets in the background; reconnect as soon as we return.
    const wake = () => {
      if (stopped || document.visibilityState !== "visible") return;
      if (!socket || socket.readyState === WebSocket.CLOSED) {
        window.clearTimeout(retryTimer);
        retryDelay = 500;
        connect();
      }
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);

    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(pingTimer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      socket?.close(1000, "Leaving room view");
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [seat.pin, seat.playerId, seat.token, showError]);

  useEffect(() => () => window.clearTimeout(errorTimer.current), []);

  const send = useCallback(
    (message: ClientMessage) => {
      const socket = socketRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        showError("Not connected right now. Trying to reconnect…");
        return false;
      }
      socket.send(JSON.stringify(message));
      return true;
    },
    [showError],
  );

  return { room, view, connection, error, removed, clockOffset, batch, send };
}
