import { useEffect, useRef, useState } from "react";
import "./App.css";

type Game = "poker" | "colorCards";
type FormMode = "create" | "join";

interface PublicPlayer {
  id: string;
  name: string;
  joinedAt: number;
}

interface PublicRoom {
  pin: string;
  game: Game;
  maxPlayers: number;
  ownerId: string;
  players: PublicPlayer[];
  createdAt: number;
  gameStarted: boolean;
}

interface RoomResponse {
  room: PublicRoom;
  playerId: string;
  token: string;
}

function App() {
  const [selectedGame, setSelectedGame] = useState<Game | null>(null);
  const [playerCount, setPlayerCount] = useState(4);
  const [playerName, setPlayerName] = useState("");
  const [formMode, setFormMode] = useState<FormMode>("create");
  const [pinInput, setPinInput] = useState("");
  const [room, setRoom] = useState<PublicRoom | null>(null);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
  const [playerToken, setPlayerToken] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<"connecting" | "connected" | "disconnected">("connecting");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);

  function changePlayerCount(amount: number) {
    setPlayerCount((current) => Math.min(8, Math.max(2, current + amount)));
  }

  function enterRoom(data: RoomResponse) {
    setRoom(data.room);
    setMyPlayerId(data.playerId);
    setPlayerToken(data.token);
    localStorage.setItem(`magical8:${data.room.pin}:playerId`, data.playerId);
    localStorage.setItem(`magical8:${data.room.pin}:token`, data.token);
    localStorage.setItem("magical8:activeRoomPin", data.room.pin);
    setError("");
  }

  useEffect(() => {
    if (!room || !myPlayerId || !playerToken) return;

    let stopped = false;
    let retryTimer: number | undefined;
    let retryDelay = 1000;
    let socket: WebSocket | null = null;

    const connect = () => {
      if (stopped) return;
      setConnectionState("connecting");
      const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(`${scheme}//${window.location.host}/api/rooms/${room.pin}/ws`);
      socketRef.current = socket;

      socket.addEventListener("open", () => {
        socket?.send(JSON.stringify({ type: "authenticate", playerId: myPlayerId, token: playerToken }));
      });

      socket.addEventListener("message", (event) => {
        let message: { type?: string; room?: PublicRoom; message?: string };
        try {
          message = JSON.parse(String(event.data)) as { type?: string; room?: PublicRoom; message?: string };
        } catch {
          setError("The room server sent an unreadable update.");
          return;
        }

        if (message.type === "lobby" && message.room) {
          setRoom(message.room);
          setConnectionState("connected");
          setError("");
          retryDelay = 1000;
        } else if (message.type === "error") {
          setError(message.message ?? "The room action could not be completed.");
        }
      });

      socket.addEventListener("close", () => {
        if (socketRef.current === socket) socketRef.current = null;
        if (stopped) return;
        setConnectionState("disconnected");
        retryTimer = window.setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 10000);
      });

      socket.addEventListener("error", () => socket?.close());
    };

    connect();
    return () => {
      stopped = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      socket?.close(1000, "Leaving room view");
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [room?.pin, myPlayerId, playerToken]);

  async function createRoom() {
    if (!selectedGame) {
      setError("Choose a game before creating your room.");
      return;
    }

    const name = playerName.trim();
    if (!name) {
      setError("Enter your name to create a room.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/rooms", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ game: selectedGame, maxPlayers: playerCount, name }),
      });
      const data = (await response.json()) as RoomResponse | { error?: string };
      if (!response.ok) {
        throw new Error("error" in data && data.error ? data.error : "Could not create the room.");
      }
      enterRoom(data as RoomResponse);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not connect to the room server.");
    } finally {
      setBusy(false);
    }
  }

  async function joinRoom() {
    const name = playerName.trim();
    const pin = pinInput.trim();
    if (!name) {
      setError("Enter your name to join the room.");
      return;
    }
    if (!/^\d{6}$/.test(pin)) {
      setError("Enter the six-digit room PIN.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/rooms/${pin}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = (await response.json()) as RoomResponse | { error?: string };
      if (!response.ok) {
        throw new Error("error" in data && data.error ? data.error : "Could not join the room.");
      }
      enterRoom(data as RoomResponse);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not connect to the room server.");
    } finally {
      setBusy(false);
    }
  }

  async function copyPin() {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.pin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Could not copy the PIN. You can select and copy it instead.");
    }
  }

  function returnHome() {
    setRoom(null);
    setMyPlayerId(null);
    setPlayerToken(null);
    localStorage.removeItem("magical8:activeRoomPin");
    setError("");
    setCopied(false);
  }

  function startGame() {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN || connectionState !== "connected") {
      setError("Not connected to the room server yet. Please wait a moment and try again.");
      return;
    }
    socket.send(JSON.stringify({ type: "startGame" }));
    setError("");
  }

  if (room) {
    const isOwner = room.ownerId === myPlayerId;
    return (
      <main className="app-shell">
        <div className="ambient ambient-one" aria-hidden="true" />
        <div className="ambient ambient-two" aria-hidden="true" />
        <header className="top-bar">
          <a className="brand" href="/" aria-label="Crazy Eight home" onClick={(event) => { event.preventDefault(); returnHome(); }}>
            <span className="brand-mark" aria-hidden="true"><span>8</span></span>
            <span className="brand-name">crazy<span>eight</span></span>
          </a>
          <button className="nav-link" type="button" onClick={returnHome}>← Home</button>
        </header>

        <section className="lobby-wrap">
          <div className="lobby-card">
            <div className="lobby-confetti" aria-hidden="true"><span>✦</span><span>✳</span><span>✧</span></div>
            <p className="eyebrow"><span className="eyebrow-dot" /> {room.gameStarted ? "Game night is on" : "Room is ready"}</p>
            <h1 className="lobby-title">{room.gameStarted ? <>Let’s<br /><span>play.</span></> : <>Bring your<br /><span>people in.</span></>}</h1>
            <p className="lobby-subtitle">{room.gameStarted ? "The room has started. The playable game table is the next development step." : "Share this PIN with your friends so they can join the table."}</p>

            <div className="pin-panel">
              <span className="pin-caption">ROOM PIN</span>
              <strong className="room-pin" aria-label={`Room PIN ${room.pin}`}>{room.pin}</strong>
              <button className="copy-pin-button" type="button" onClick={copyPin}>{copied ? "Copied!" : "Copy PIN"}</button>
            </div>

            <div className="lobby-meta">
              <div><span className="meta-label">GAME</span><strong>{room.game === "poker" ? "Texas Hold’em" : "Color Cards"}</strong></div>
              <div><span className="meta-label">PLAYERS</span><strong>{room.players.length} / {room.maxPlayers}</strong></div>
            </div>

            <div className="players-heading"><h2>At the table</h2><span>{room.players.length} seated</span></div>
            <ul className="player-list">
              {room.players.map((player, index) => (
                <li className="player-row" key={player.id}>
                  <span className={`player-avatar avatar-${index % 4}`} aria-hidden="true">{player.name.charAt(0).toUpperCase()}</span>
                  <span className="player-name">{player.name}{player.id === myPlayerId ? <small>YOU</small> : null}</span>
                  {player.id === room.ownerId ? <span className="host-badge">HOST</span> : null}
                </li>
              ))}
            </ul>
            <div className={`lobby-status ${connectionState}`}><span className="status-pulse" />{connectionState === "connected" ? (room.gameStarted ? "Room started" : isOwner ? "Live · waiting for friends to join…" : "Live · waiting for the host to start…") : connectionState === "connecting" ? "Connecting to live room…" : "Connection lost · reconnecting…"}</div>
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            {!room.gameStarted && isOwner ? (
              <button className="start-game-button" type="button" onClick={startGame} disabled={room.players.length < 2 || connectionState !== "connected"}>
                <span>{room.players.length < 2 ? "Waiting for one more player" : "Start Game"}</span><span aria-hidden="true">→</span>
              </button>
            ) : null}
            {room.gameStarted ? <p className="game-started-note">Room start is confirmed for everyone. Game controls and the table screen are not connected yet.</p> : null}
          </div>
          <p className="lobby-footnote">Everyone joining should use the same six-digit PIN.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />
      <header className="top-bar">
        <a className="brand" href="/" aria-label="Crazy Eight home">
          <span className="brand-mark" aria-hidden="true"><span>8</span></span>
          <span className="brand-name">crazy<span>eight</span></span>
        </a>
        <nav className="top-links" aria-label="Main navigation">
          <button className="nav-link" type="button" onClick={() => alert("Rules will be added later.")}>How to play</button>
          <span className="nav-divider" aria-hidden="true" />
          <button className="sound-button" type="button" aria-label="Sound is off"><span aria-hidden="true">♪</span> Sound off</button>
        </nav>
      </header>

      <section className="home-content">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> Your table is waiting</div>
          <h1>Good games.<br /><span>Great company.</span></h1>
          <p className="intro">Pick a game, invite your people, and make a night of it.</p>
        </div>

        <div className="section-heading">
          <div><p className="step-label">01 <span>— CHOOSE YOUR GAME</span></p><h2>What are we playing?</h2></div>
          <span className="section-note">Choose one to continue</span>
        </div>

        <div className="game-grid" role="group" aria-label="Choose a game">
          <button className={`game-tile poker-tile ${selectedGame === "poker" ? "selected" : ""}`} type="button" aria-pressed={selectedGame === "poker"} onClick={() => { setSelectedGame("poker"); setFormMode("create"); setError(""); }}>
            <span className="tile-topline"><span className="tile-kicker">THE CLASSIC</span><span className="tile-arrow" aria-hidden="true">↗</span></span>
            <span className="poker-art" aria-hidden="true"><span className="playing-card card-back"><span>8</span></span><span className="playing-card card-front"><span className="card-corner">A<br />♠</span><span className="card-suit">♠</span></span><span className="chip chip-gold">8</span></span>
            <span className="tile-copy"><span className="tile-title">Texas Hold’em</span><span className="tile-description">Read the table. Play your hand.</span></span>
            <span className="tile-footer"><span>2–8 PLAYERS</span><span>PLAY CHIPS ONLY</span></span>
          </button>
          <button className={`game-tile cards-tile ${selectedGame === "colorCards" ? "selected" : ""}`} type="button" aria-pressed={selectedGame === "colorCards"} onClick={() => { setSelectedGame("colorCards"); setFormMode("create"); setError(""); }}>
            <span className="tile-topline"><span className="tile-kicker">THE COLORFUL ONE</span><span className="tile-arrow" aria-hidden="true">↗</span></span>
            <span className="color-art" aria-hidden="true"><span className="color-card color-card-red">8</span><span className="color-card color-card-yellow">8</span><span className="color-card color-card-blue">8</span></span>
            <span className="tile-copy"><span className="tile-title">Color Cards</span><span className="tile-description">Match, switch it up, and smile.</span></span>
            <span className="tile-footer"><span>2–8 PLAYERS</span><span>QUICK & COLORFUL</span></span>
          </button>
        </div>

        {selectedGame ? (
          <section className="room-form" aria-label={formMode === "create" ? "Create a game room" : "Join a game room"}>
            <div className="form-heading">
              <div><p className="step-label">02 <span>— {formMode === "create" ? "SET THE TABLE" : "JOIN THE TABLE"}</span></p><h2>{formMode === "create" ? "Your game night starts here" : "Your friends saved you a seat"}</h2></div>
              {formMode === "create" ? <span className="selected-game-pill"><span className={`pill-dot ${selectedGame}`} />{selectedGame === "poker" ? "Texas Hold’em" : "Color Cards"}</span> : null}
            </div>

            {formMode === "create" ? (
              <>
                <div className="form-grid">
                  <div className="player-count-group"><div className="field-heading"><span className="field-label">Room size</span><span className="field-hint">2 to 8 players</span></div>
                    <div className="stepper" aria-label="Maximum players"><button type="button" aria-label="Decrease player limit" onClick={() => changePlayerCount(-1)} disabled={playerCount <= 2}>−</button><output aria-live="polite">{playerCount}<small> players</small></output><button type="button" aria-label="Increase player limit" onClick={() => changePlayerCount(1)} disabled={playerCount >= 8}>+</button></div>
                  </div>
                  <div className="name-field"><label className="field-label" htmlFor="player-name">Your name</label><input id="player-name" className="name-input" type="text" maxLength={20} placeholder="What should we call you?" value={playerName} onChange={(event) => setPlayerName(event.target.value)} /></div>
                </div>
                {error ? <p className="form-error" role="alert">{error}</p> : null}
                <button className="create-button" type="button" onClick={createRoom} disabled={busy}><span>{busy ? "Creating your room…" : "Create a room"}</span><span className="button-arrow" aria-hidden="true">→</span></button>
                <div className="join-divider"><span /> <small>OR JOIN YOUR FRIENDS</small> <span /></div>
                <button className="join-link" type="button" onClick={() => { setFormMode("join"); setError(""); }}>Join with a PIN <span aria-hidden="true">→</span></button>
              </>
            ) : (
              <>
                <div className="join-fields"><div className="name-field"><label className="field-label" htmlFor="join-name">Your name</label><input id="join-name" className="name-input" type="text" maxLength={20} placeholder="What should we call you?" value={playerName} onChange={(event) => setPlayerName(event.target.value)} /></div>
                  <div className="name-field"><label className="field-label" htmlFor="room-pin">Six-digit room PIN</label><input id="room-pin" className="name-input pin-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={pinInput} onChange={(event) => setPinInput(event.target.value.replace(/\D/g, "").slice(0, 6))} /></div>
                </div>
                {error ? <p className="form-error" role="alert">{error}</p> : null}
                <button className="create-button" type="button" onClick={joinRoom} disabled={busy}><span>{busy ? "Joining the room…" : "Join the room"}</span><span className="button-arrow" aria-hidden="true">→</span></button>
                <button className="join-link back-link" type="button" onClick={() => { setFormMode("create"); setError(""); }}>← Back to create a room</button>
              </>
            )}
          </section>
        ) : (
          <div className="choose-hint"><span aria-hidden="true">✦</span> Choose a game to set up your room</div>
        )}

        <footer className="page-footer"><span>Made for the moments around the table.</span><span className="footer-sparkle" aria-hidden="true">✳</span></footer>
      </section>
    </main>
  );
}

export default App;