import type { PublicRoom, RoomPhase } from "../shared/protocol";
import type { GameId } from "../shared/types";
import type { Seat } from "./session";

export interface RoomInfo {
  pin: string;
  game: GameId;
  phase: RoomPhase;
  playerCount: number;
  maxPlayers: number;
}

interface SeatResponse {
  room: PublicRoom;
  playerId: string;
  token: string;
}

async function request<T>(path: string, init: RequestInit | undefined, fallback: string): Promise<T> {
  let response: Response;

  try {
    response = await fetch(path, init);
  } catch {
    throw new Error("Could not reach the room server. Check your connection and try again.");
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Handled below.
  }

  if (!response.ok || data === null) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : fallback;
    throw new Error(message);
  }

  return data as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

function toSeat(data: SeatResponse): { seat: Seat; room: PublicRoom } {
  return { seat: { pin: data.room.pin, playerId: data.playerId, token: data.token }, room: data.room };
}

export async function createRoom(game: GameId, maxPlayers: number, name: string) {
  return toSeat(await request<SeatResponse>("/api/rooms", json({ game, maxPlayers, name }), "Could not create the room."));
}

export async function joinRoom(pin: string, name: string) {
  return toSeat(await request<SeatResponse>(`/api/rooms/${pin}`, json({ name }), "Could not join the room."));
}

/** Returns null when no room has this PIN. */
export async function roomInfo(pin: string): Promise<RoomInfo | null> {
  try {
    return await request<RoomInfo>(`/api/rooms/${pin}`, undefined, "notFound");
  } catch (caught) {
    if (caught instanceof Error && (caught.message === "notFound" || caught.message === "Room not found.")) return null;
    throw caught;
  }
}
