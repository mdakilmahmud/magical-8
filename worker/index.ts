import { DurableObject } from "cloudflare:workers";

type Game = "poker" | "colorCards";

interface RoomPlayer {
  id: string;
  name: string;
  token: string;
  joinedAt: number;
}

interface RoomData {
  pin: string;
  game: Game;
  maxPlayers: number;
  ownerId: string;
  players: RoomPlayer[];
  createdAt: number;
  gameStarted: boolean;
}

interface SocketAttachment {
  playerId: string;
  authenticated: true;
}

interface Env {
  ROOMS: DurableObjectNamespace<RoomDurableObject>;
}

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

function createRandomId(): string {
  return crypto.randomUUID();
}

function createPlayerToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function publicRoom(room: RoomData) {
  return {
    pin: room.pin,
    game: room.game,
    maxPlayers: room.maxPlayers,
    ownerId: room.ownerId,
    players: room.players.map(({ token: _token, ...player }) => player),
    createdAt: room.createdAt,
    gameStarted: room.gameStarted,
  };
}

function parseJsonMessage(message: string | ArrayBuffer): unknown {
  if (typeof message !== "string") return null;
  try {
    return JSON.parse(message) as unknown;
  } catch {
    return null;
  }
}

export class RoomDurableObject extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname.endsWith("/ws")) {
      return this.openWebSocket(request);
    }

    if (request.method !== "POST") {
      return jsonError("Method not allowed.", 405);
    }

    if (url.pathname === "/internal/create") {
      return this.createRoom(request);
    }

    if (url.pathname === "/internal/join") {
      return this.joinRoom(request);
    }

    return jsonError("Not found.", 404);
  }

  private async openWebSocket(request: Request): Promise<Response> {
    const room = await this.ctx.storage.get<RoomData>("room");
    if (!room) return jsonError("Room not found.", 404);

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return jsonError("This endpoint requires a WebSocket connection.", 426);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const parsed = parseJsonMessage(message);
    if (typeof parsed !== "object" || parsed === null) {
      this.sendError(socket, "Send a valid JSON message.");
      return;
    }

    const data = parsed as { type?: unknown; playerId?: unknown; token?: unknown };
    const attachment = socket.deserializeAttachment() as SocketAttachment | null;

    if (!attachment?.authenticated) {
      if (data.type !== "authenticate" || typeof data.playerId !== "string" || typeof data.token !== "string") {
        this.sendError(socket, "Authenticate with your player ID and room token first.");
        socket.close(1008, "Authentication required");
        return;
      }

      const room = await this.ctx.storage.get<RoomData>("room");
      const player = room?.players.find((candidate) => candidate.id === data.playerId);
      if (!room || !player || player.token !== data.token) {
        this.sendError(socket, "This room session is not valid. Rejoin the room.");
        socket.close(1008, "Invalid room credentials");
        return;
      }

      socket.serializeAttachment({ playerId: player.id, authenticated: true } satisfies SocketAttachment);
      socket.send(JSON.stringify({ type: "lobby", room: publicRoom(room) }));
      return;
    }

    if (data.type === "ping") {
      socket.send(JSON.stringify({ type: "pong" }));
      return;
    }

    if (data.type === "startGame") {
      await this.startGame(socket, attachment);
      return;
    }

    this.sendError(socket, "Unknown room action.");
  }

  private async startGame(socket: WebSocket, attachment: SocketAttachment): Promise<void> {
    const room = await this.ctx.storage.get<RoomData>("room");
    if (!room) {
      this.sendError(socket, "Room not found.");
      return;
    }

    if (attachment.playerId !== room.ownerId) {
      this.sendError(socket, "Only the room host can start the game.");
      return;
    }

    if (room.gameStarted) {
      this.sendError(socket, "This room has already been started.");
      return;
    }

    if (room.players.length < 2) {
      this.sendError(socket, "At least two players are needed to start.");
      return;
    }

    room.gameStarted = true;
    await this.ctx.storage.put("room", room);
    this.broadcastLobby(room);
  }

  private async createRoom(request: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("Request body must be valid JSON.", 400);
    }

    if (typeof body !== "object" || body === null) {
      return jsonError("Invalid room details.", 400);
    }

    const details = body as { pin?: unknown; game?: unknown; maxPlayers?: unknown; name?: unknown };
    if (typeof details.pin !== "string" || !/^\d{6}$/.test(details.pin)) {
      return jsonError("PIN must contain exactly six digits.", 400);
    }
    if (details.game !== "poker" && details.game !== "colorCards") {
      return jsonError("Choose a valid game.", 400);
    }
    if (typeof details.maxPlayers !== "number" || !Number.isInteger(details.maxPlayers) || details.maxPlayers < 2 || details.maxPlayers > 8) {
      return jsonError("Room limit must be from 2 to 8 players.", 400);
    }
    if (typeof details.name !== "string") {
      return jsonError("Enter your name.", 400);
    }

    const name = details.name.trim();
    if (name.length < 1 || name.length > 20) {
      return jsonError("Name must be between 1 and 20 characters.", 400);
    }

    const existing = await this.ctx.storage.get<RoomData>("room");
    if (existing) return jsonError("PIN collision. Generate another PIN.", 409);

    const owner: RoomPlayer = {
      id: createRandomId(),
      name,
      token: createPlayerToken(),
      joinedAt: Date.now(),
    };

    const room: RoomData = {
      pin: details.pin,
      game: details.game,
      maxPlayers: details.maxPlayers,
      ownerId: owner.id,
      players: [owner],
      createdAt: Date.now(),
      gameStarted: false,
    };

    await this.ctx.storage.put("room", room);
    return Response.json({ room: publicRoom(room), playerId: owner.id, token: owner.token });
  }

  private async joinRoom(request: Request): Promise<Response> {
    const room = await this.ctx.storage.get<RoomData>("room");
    if (!room) return jsonError("Room not found.", 404);
    if (room.gameStarted) return jsonError("This room has already started.", 409);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("Request body must be valid JSON.", 400);
    }

    if (typeof body !== "object" || body === null) {
      return jsonError("Invalid join details.", 400);
    }

    const details = body as { name?: unknown };
    if (typeof details.name !== "string") return jsonError("Enter your name.", 400);

    const name = details.name.trim();
    if (name.length < 1 || name.length > 20) {
      return jsonError("Name must be between 1 and 20 characters.", 400);
    }
    if (room.players.some((player) => player.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      return jsonError("That name is already being used in this room.", 409);
    }
    if (room.players.length >= room.maxPlayers) return jsonError("This room is full.", 409);

    const player: RoomPlayer = {
      id: createRandomId(),
      name,
      token: createPlayerToken(),
      joinedAt: Date.now(),
    };

    room.players.push(player);
    await this.ctx.storage.put("room", room);
    this.broadcastLobby(room);

    return Response.json({ room: publicRoom(room), playerId: player.id, token: player.token });
  }

  private broadcastLobby(room: RoomData): void {
    const payload = JSON.stringify({ type: "lobby", room: publicRoom(room) });
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (!attachment?.authenticated) continue;
      try {
        socket.send(payload);
      } catch {
        socket.close(1011, "Could not send room update");
      }
    }
  }

  private sendError(socket: WebSocket, message: string): void {
    try {
      socket.send(JSON.stringify({ type: "error", message }));
    } catch {
      socket.close(1011, "Could not send error");
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      return Response.json({ ok: true, service: "magical-8" });
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return jsonError("Request body must be valid JSON.", 400);
      }

      if (typeof body !== "object" || body === null) return jsonError("Invalid room details.", 400);
      const details = body as { game?: unknown; maxPlayers?: unknown; name?: unknown };
      if (details.game !== "poker" && details.game !== "colorCards") return jsonError("Choose a valid game.", 400);
      if (typeof details.maxPlayers !== "number" || !Number.isInteger(details.maxPlayers) || details.maxPlayers < 2 || details.maxPlayers > 8) {
        return jsonError("Room limit must be from 2 to 8 players.", 400);
      }
      if (typeof details.name !== "string") return jsonError("Enter your name.", 400);
      const name = details.name.trim();
      if (name.length < 1 || name.length > 20) return jsonError("Name must be between 1 and 20 characters.", 400);

      for (let attempt = 0; attempt < 10; attempt += 1) {
        const random = crypto.getRandomValues(new Uint32Array(1))[0];
        const pin = String(random % 1_000_000).padStart(6, "0");
        const roomStub = env.ROOMS.getByName(pin);
        const response = await roomStub.fetch(new Request("https://room.internal/internal/create", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ pin, game: details.game, maxPlayers: details.maxPlayers, name }),
        }));
        if (response.status !== 409) return response;
      }

      return jsonError("Could not create a unique PIN. Please try again.", 503);
    }

    const wsMatch = url.pathname.match(/^\/api\/rooms\/(\d{6})\/ws$/);
    if (wsMatch && request.method === "GET") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return jsonError("This endpoint requires a WebSocket connection.", 426);
      }
      return env.ROOMS.getByName(wsMatch[1]).fetch(request);
    }

    const joinMatch = url.pathname.match(/^\/api\/rooms\/(\d{6})$/);
    if (joinMatch && request.method === "POST") {
      const roomStub = env.ROOMS.getByName(joinMatch[1]);
      return roomStub.fetch(new Request("https://room.internal/internal/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      }));
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
