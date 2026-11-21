import { DurableObject } from "cloudflare:workers";
import { gameInfo, isGameId } from "../src/games/catalog";
import {
  authenticate,
  createRoom,
  handleMessage,
  joinRoom,
  nextAlarm,
  playerConnected,
  playerDisconnected,
  publicRoom,
  tick,
  viewForPlayer,
  type IdSource,
  type Outcome,
  type RoomData,
  type RoomDeps,
} from "../src/server/room";
import {
  cleanPlayerName,
  parseClientMessage,
  type ServerMessage,
} from "../src/shared/protocol";

interface SocketAttachment {
  playerId: string;
}

interface Env {
  ROOMS: DurableObjectNamespace<RoomDurableObject>;
}

const ROOM_KEY = "room";
const MAX_MESSAGES_PER_SECOND = 20;

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

/** Random numbers for shuffles come from the platform's secure source. */
function secureRandom(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

const ids: IdSource = {
  newId: () => crypto.randomUUID(),
  newToken: () => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  },
};

function deps(): RoomDeps {
  return { now: Date.now(), rng: secureRandom };
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Keeps the room size inside what the chosen game allows. */
function seatLimit(game: string, wanted: number): number {
  const info = gameInfo(game);
  return info ? Math.min(info.max, Math.max(info.min, wanted)) : wanted;
}

function validMaxPlayers(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 2 && value <= 8;
}

export class RoomDurableObject extends DurableObject<Env> {
  /** Message counts per socket for the current second. Lost on hibernation, which is fine. */
  private readonly messageCounts = new WeakMap<WebSocket, { second: number; count: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alive pings are answered without waking the room.
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'),
    );
  }

  private loadRoom(): Promise<RoomData | undefined> {
    return this.ctx.storage.get<RoomData>(ROOM_KEY);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname.endsWith("/ws")) {
      return this.openWebSocket(request);
    }

    if (request.method === "GET" && url.pathname === "/internal/info") {
      const room = await this.loadRoom();
      if (!room) return jsonError("Room not found.", 404);
      return Response.json({
        pin: room.pin,
        game: room.game,
        phase: room.phase,
        playerCount: room.players.length,
        maxPlayers: room.maxPlayers,
      });
    }

    if (request.method !== "POST") return jsonError("Method not allowed.", 405);
    if (url.pathname === "/internal/create") return this.createRoom(request);
    if (url.pathname === "/internal/join") return this.joinRoom(request);

    return jsonError("Not found.", 404);
  }

  private async createRoom(request: Request): Promise<Response> {
    const body = await readJson(request);
    if (!body) return jsonError("Invalid room details.", 400);

    if (typeof body.pin !== "string" || !/^\d{6}$/.test(body.pin)) {
      return jsonError("PIN must contain exactly six digits.", 400);
    }
    if (!isGameId(body.game)) {
      return jsonError("Choose a valid game.", 400);
    }
    if (!validMaxPlayers(body.maxPlayers)) {
      return jsonError("Room limit must be from 2 to 8 players.", 400);
    }

    const cleaned = cleanPlayerName(body.name);
    if ("error" in cleaned) return jsonError(cleaned.error, 400);

    if (await this.loadRoom()) return jsonError("PIN collision. Generate another PIN.", 409);

    const now = Date.now();
    const { room, player } = createRoom(
      { pin: body.pin, game: body.game, maxPlayers: seatLimit(body.game, body.maxPlayers), name: cleaned.name },
      ids,
      now,
    );

    await this.save(room);
    return Response.json({ room: publicRoom(room, now), playerId: player.id, token: player.token });
  }

  private async joinRoom(request: Request): Promise<Response> {
    const room = await this.loadRoom();
    if (!room) return jsonError("Room not found.", 404);

    const body = await readJson(request);
    if (!body) return jsonError("Invalid join details.", 400);

    const now = Date.now();
    const result = joinRoom(room, body.name, ids, now);
    if ("error" in result) return jsonError(result.error, result.status);

    await this.save(room);
    this.broadcast(room, [{ type: "playerJoined", playerId: result.player.id, name: result.player.name }]);

    return Response.json({
      room: publicRoom(room, now),
      playerId: result.player.id,
      token: result.player.token,
    });
  }

  private async openWebSocket(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return jsonError("This endpoint requires a WebSocket connection.", 426);
    }
    if (!(await this.loadRoom())) return jsonError("Room not found.", 404);

    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (this.isFlooding(socket)) {
      this.send(socket, { type: "error", code: "rateLimited", message: "Slow down a little." });
      return;
    }

    const message = typeof raw === "string" ? parseClientMessage(raw) : null;
    if (!message) {
      this.send(socket, { type: "error", code: "badMessage", message: "That message was not understood." });
      return;
    }

    const attachment = socket.deserializeAttachment() as SocketAttachment | null;
    const room = await this.loadRoom();

    if (!room) {
      this.send(socket, { type: "removed", reason: "closed" });
      socket.close(1000, "Room closed");
      return;
    }

    if (!attachment) {
      if (message.type !== "authenticate") {
        this.send(socket, { type: "error", code: "auth", message: "Join the room first." });
        socket.close(1008, "Authentication required");
        return;
      }

      const player = authenticate(room, message.playerId, message.token);
      if (!player) {
        this.send(socket, { type: "removed", reason: "closed" });
        socket.close(1008, "Invalid room credentials");
        return;
      }

      // One live connection per seat: a newer tab replaces the older one.
      for (const other of this.socketsFor(player.id)) {
        this.send(other, { type: "removed", reason: "replaced" });
        other.serializeAttachment(null);
        other.close(1000, "Opened somewhere else");
      }

      socket.serializeAttachment({ playerId: player.id } satisfies SocketAttachment);
      await this.apply(room, playerConnected(room, player.id, deps()), socket);
      return;
    }

    if (message.type === "ping") {
      this.send(socket, { type: "pong" });
      return;
    }

    await this.apply(room, handleMessage(room, attachment.playerId, message, deps()), socket);
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    await this.socketGone(socket);
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    await this.socketGone(socket);
  }

  private async socketGone(socket: WebSocket): Promise<void> {
    const attachment = socket.deserializeAttachment() as SocketAttachment | null;
    if (!attachment) return;

    // Another live socket for the same seat means the player is still here.
    if (this.socketsFor(attachment.playerId).some((other) => other !== socket)) return;

    const room = await this.loadRoom();
    if (!room) return;
    await this.apply(room, playerDisconnected(room, attachment.playerId, deps()));
  }

  async alarm(): Promise<void> {
    const room = await this.loadRoom();
    if (!room) return;
    await this.apply(room, tick(room, deps()), undefined, true);
  }

  /** Saves, broadcasts and re-arms the alarm after any room change. */
  private async apply(
    room: RoomData,
    outcome: Outcome,
    sender?: WebSocket,
    fromAlarm = false,
  ): Promise<void> {
    if (outcome.error && sender) {
      this.send(sender, { type: "error", ...outcome.error });
    }

    for (const removed of outcome.removed) {
      for (const socket of this.socketsFor(removed.playerId)) {
        this.send(socket, { type: "removed", reason: removed.reason });
        socket.serializeAttachment(null);
        socket.close(1000, "Removed from room");
      }
    }

    if (outcome.closed) {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      for (const socket of this.ctx.getWebSockets()) {
        this.send(socket, { type: "removed", reason: "closed" });
        socket.close(1000, "Room closed");
      }
      return;
    }

    if (outcome.changed) {
      // Save before telling anyone, so a restart never loses a move players saw.
      await this.save(room);
      this.broadcast(room, outcome.events);
    } else if (fromAlarm) {
      await this.armAlarm(room);
    }
  }

  private async save(room: RoomData): Promise<void> {
    room.seq += 1;
    await this.ctx.storage.put(ROOM_KEY, room);
    await this.armAlarm(room);
  }

  private async armAlarm(room: RoomData): Promise<void> {
    const at = nextAlarm(room);
    if (at === undefined) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(at, Date.now() + 50));
  }

  /** Each player gets the shared room info plus only their own view of the game. */
  private broadcast(room: RoomData, events: Outcome["events"]): void {
    const now = Date.now();
    const shared = publicRoom(room, now);

    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (!attachment) continue;

      this.send(socket, {
        type: "sync",
        seq: room.seq,
        room: shared,
        view: viewForPlayer(room, attachment.playerId),
        events,
      });
    }
  }

  private socketsFor(playerId: string): WebSocket[] {
    return this.ctx.getWebSockets().filter((socket) => {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      return attachment?.playerId === playerId;
    });
  }

  private isFlooding(socket: WebSocket): boolean {
    const second = Math.floor(Date.now() / 1000);
    const entry = this.messageCounts.get(socket);

    if (!entry || entry.second !== second) {
      this.messageCounts.set(socket, { second, count: 1 });
      return false;
    }

    entry.count += 1;
    return entry.count > MAX_MESSAGES_PER_SECOND;
  }

  private send(socket: WebSocket, message: ServerMessage): void {
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // The socket is already gone; the close handler cleans up.
    }
  }
}

// Best-effort limits per Worker instance. They slow down scripts that create
// or probe rooms; they are not a hard guarantee across instances.
const limits = new Map<string, { windowStart: number; count: number }>();

function rateLimited(request: Request, bucket: string, perMinute: number): boolean {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const entry = limits.get(key);

  if (limits.size > 5000) limits.clear();

  if (!entry || now - entry.windowStart >= 60_000) {
    limits.set(key, { windowStart: now, count: 1 });
    return false;
  }

  entry.count += 1;
  return entry.count > perMinute;
}

function forward(env: Env, pin: string, path: string, init?: RequestInit): Promise<Response> {
  return env.ROOMS.getByName(pin).fetch(new Request(`https://room.internal${path}`, init));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      return Response.json({ ok: true, service: "magical-8" });
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      if (rateLimited(request, "create", 12)) {
        return jsonError("Too many rooms created. Wait a minute and try again.", 429);
      }

      const body = await readJson(request);
      if (!body) return jsonError("Invalid room details.", 400);
      if (!isGameId(body.game)) return jsonError("Choose a valid game.", 400);
      if (!validMaxPlayers(body.maxPlayers)) return jsonError("Room limit must be from 2 to 8 players.", 400);

      const cleaned = cleanPlayerName(body.name);
      if ("error" in cleaned) return jsonError(cleaned.error, 400);

      for (let attempt = 0; attempt < 10; attempt += 1) {
        const random = crypto.getRandomValues(new Uint32Array(1))[0];
        const pin = String(random % 1_000_000).padStart(6, "0");
        const response = await forward(env, pin, "/internal/create", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ pin, game: body.game, maxPlayers: body.maxPlayers, name: cleaned.name }),
        });
        if (response.status !== 409) return response;
      }

      return jsonError("Server busy. Please try again in a moment.", 503);
    }

    const wsMatch = url.pathname.match(/^\/api\/rooms\/(\d{6})\/ws$/);
    if (wsMatch && request.method === "GET") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return jsonError("This endpoint requires a WebSocket connection.", 426);
      }
      return env.ROOMS.getByName(wsMatch[1]).fetch(request);
    }

    const roomMatch = url.pathname.match(/^\/api\/rooms\/(\d{6})$/);
    if (roomMatch && request.method === "GET") {
      if (rateLimited(request, "info", 60)) {
        return jsonError("Too many attempts. Wait a minute and try again.", 429);
      }
      return forward(env, roomMatch[1], "/internal/info");
    }

    if (roomMatch && request.method === "POST") {
      if (rateLimited(request, "join", 30)) {
        return jsonError("Too many attempts. Wait a minute and try again.", 429);
      }
      return forward(env, roomMatch[1], "/internal/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      });
    }

    if (url.pathname.startsWith("/api/")) return jsonError("Not found.", 404);
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
