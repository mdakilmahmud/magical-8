import { useEffect, useState, type FormEvent } from "react";
import { kitModule } from "../games/kit/registry";
import { navigate } from "../lib/router";
import { createRoom, joinRoom, roomInfo, type RoomInfo } from "../net/api";
import { lastActivePin, loadSeat, rememberName, savedName, saveSeat } from "../net/session";
import { GAMES, gameInfo, type GameInfo } from "../games/catalog";
import type { GameId } from "../shared/types";

type FormMode = "create" | "join";

const MORE_GAMES = GAMES.filter((game) => game.engine === "kit" && kitModule(game.id));

const GAME_MARK: Partial<Record<GameId, string>> = {
  callBridge: "♠",
  twentyNine: "29",
  hearts: "♥",
  spades: "♠",
  rummy: "♦",
  teenPatti: "3",
  blackjack: "21",
  bluff: "?",
  ginRummy: "♣",
  president: "2",
  omaha: "4",
  fiveCardDraw: "5",
  goFish: "4×",
  oldMaid: "Q",
  war: "⚔",
};

function playersLabel(game: GameInfo): string {
  if (game.min === game.max) return `${game.min} players`;
  return `${game.min}–${game.max} players`;
}

function gameName(id: string): string {
  return gameInfo(id)?.name ?? "Card game";
}

function cleanName(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function Home() {
  const [selectedGame, setSelectedGame] = useState<GameId | null>(null);
  const [playerCount, setPlayerCount] = useState(4);
  const [playerName, setPlayerName] = useState(savedName);
  const [formMode, setFormMode] = useState<FormMode>("create");
  const [pinInput, setPinInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resumePin] = useState(lastActivePin);

  const selectedInfo = selectedGame ? gameInfo(selectedGame) : undefined;
  const minSeats = Math.max(selectedInfo?.min ?? 2, 1);
  const maxSeats = selectedInfo?.max ?? 8;
  const seats = Math.min(maxSeats, Math.max(minSeats, playerCount));

  function changePlayerCount(amount: number) {
    setPlayerCount(Math.min(maxSeats, Math.max(minSeats, seats + amount)));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const name = cleanName(playerName);
    const pin = pinInput.trim();

    if (!name) {
      setError(formMode === "create" ? "Enter your name to create a room." : "Enter your name to join the room.");
      return;
    }
    if (formMode === "join" && !/^\d{6}$/.test(pin)) {
      setError("Enter the six-digit room PIN.");
      return;
    }
    if (formMode === "create" && !selectedGame) {
      setError("Choose a game before creating your room.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const { seat } = formMode === "create" && selectedGame ? await createRoom(selectedGame, seats, name) : await joinRoom(pin, name);
      rememberName(name);
      saveSeat(seat);
      navigate(`/room/${seat.pin}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not connect to the room server.");
      setBusy(false);
    }
  }

  function pick(game: GameId) {
    setSelectedGame(game);
    setFormMode("create");
    setError("");
  }

  const showForm = selectedGame !== null || formMode === "join";

  return (
    <section className="home-content">
      <div className="hero-copy">
        <div className="eyebrow"><span className="eyebrow-dot" /> Your table is waiting</div>
        <h1>Good games.<br /><span>Great company.</span></h1>
        <p className="intro">Pick a game, invite your people, and make a night of it.</p>
      </div>

      {resumePin ? (
        <div className="resume-bar" role="status">
          <span>You have a seat in room <strong>{resumePin}</strong>.</span>
          <button className="primary-button" type="button" onClick={() => navigate(`/room/${resumePin}`)}>Go back in</button>
        </div>
      ) : null}

      <div className="section-heading">
        <div><p className="step-label">01 <span>— CHOOSE YOUR GAME</span></p><h2>What are we playing?</h2></div>
        <button className="join-link section-join" type="button" onClick={() => { setFormMode("join"); setError(""); }}>Have a PIN? Join a room <span aria-hidden="true">→</span></button>
      </div>

      <div className="game-grid" role="group" aria-label="Choose a game">
        <button className={`game-tile poker-tile ${selectedGame === "poker" && formMode === "create" ? "selected" : ""}`} type="button" aria-pressed={selectedGame === "poker"} onClick={() => pick("poker")}>
          <span className="tile-topline"><span className="tile-kicker">THE CLASSIC</span><span className="tile-arrow" aria-hidden="true">↗</span></span>
          <span className="poker-art" aria-hidden="true"><span className="playing-card card-back"><span>8</span></span><span className="playing-card card-front"><span className="card-corner">A<br />♠</span><span className="card-suit">♠</span></span><span className="chip chip-gold">8</span></span>
          <span className="tile-copy"><span className="tile-title">Texas Hold’em</span><span className="tile-description">Read the table. Play your hand.</span></span>
          <span className="tile-footer"><span>2–8 PLAYERS</span><span>PLAY CHIPS ONLY</span></span>
        </button>
        <button className={`game-tile cards-tile ${selectedGame === "colorCards" && formMode === "create" ? "selected" : ""}`} type="button" aria-pressed={selectedGame === "colorCards"} onClick={() => pick("colorCards")}>
          <span className="tile-topline"><span className="tile-kicker">CRAZY EIGHTS</span><span className="tile-arrow" aria-hidden="true">↗</span></span>
          <span className="color-art" aria-hidden="true"><span className="color-card color-card-red">8</span><span className="color-card color-card-yellow">8</span><span className="color-card color-card-blue">8</span></span>
          <span className="tile-copy"><span className="tile-title">Color Cards</span><span className="tile-description">Match, switch it up, and smile.</span></span>
          <span className="tile-footer"><span>2–8 PLAYERS</span><span>CLASSIC OR ACTION</span></span>
        </button>
      </div>

      <div className="more-games" role="group" aria-label="More games">
        {MORE_GAMES.map((game) => (
          <button
            key={game.id}
            type="button"
            className={`mini-tile ${selectedGame === game.id && formMode === "create" ? "selected" : ""}`}
            aria-pressed={selectedGame === game.id}
            onClick={() => pick(game.id)}
          >
            <span className="mini-art" aria-hidden="true">{GAME_MARK[game.id] ?? "♠"}</span>
            <span className="mini-copy">
              <span className="tile-kicker">{game.group.toUpperCase()}</span>
              <span className="mini-title">{game.name}</span>
              <span className="tile-description">{game.tagline}</span>
            </span>
            <span className="mini-players">{playersLabel(game)}</span>
          </button>
        ))}
      </div>

      {showForm ? (
        <form className="room-form" aria-label={formMode === "create" ? "Create a game room" : "Join a game room"} onSubmit={submit} noValidate>
          <div className="form-heading">
            <div><p className="step-label">02 <span>— {formMode === "create" ? "SET THE TABLE" : "JOIN THE TABLE"}</span></p><h2>{formMode === "create" ? "Your game night starts here" : "Your friends saved you a seat"}</h2></div>
            {formMode === "create" && selectedGame ? <span className="selected-game-pill"><span className={`pill-dot ${selectedGame}`} />{gameName(selectedGame)}</span> : null}
          </div>

          {formMode === "create" ? (
            <>
              <div className="form-grid">
                <div className="player-count-group"><div className="field-heading"><span className="field-label">Room size</span><span className="field-hint">{minSeats === maxSeats ? `Exactly ${minSeats} players` : `${minSeats} to ${maxSeats} players`}</span></div>
                  <div className="stepper" role="group" aria-label="Maximum players"><button type="button" aria-label="Decrease player limit" onClick={() => changePlayerCount(-1)} disabled={seats <= minSeats}>−</button><output aria-live="polite">{seats}<small> {seats === 1 ? "player" : "players"}</small></output><button type="button" aria-label="Increase player limit" onClick={() => changePlayerCount(1)} disabled={seats >= maxSeats}>+</button></div>
                </div>
                <div className="name-field"><label className="field-label" htmlFor="player-name">Your name</label><input id="player-name" className="name-input" type="text" maxLength={20} autoComplete="nickname" placeholder="What should we call you?" value={playerName} onChange={(event) => setPlayerName(event.target.value)} /></div>
              </div>
              {error ? <p className="form-error" role="alert">{error}</p> : null}
              <button className="create-button" type="submit" disabled={busy}><span>{busy ? "Creating your room…" : "Create a room"}</span><span className="button-arrow" aria-hidden="true">→</span></button>
              <div className="join-divider"><span /> <small>OR JOIN YOUR FRIENDS</small> <span /></div>
              <button className="join-link" type="button" onClick={() => { setFormMode("join"); setError(""); }}>Join with a PIN <span aria-hidden="true">→</span></button>
            </>
          ) : (
            <>
              <div className="join-fields"><div className="name-field"><label className="field-label" htmlFor="join-name">Your name</label><input id="join-name" className="name-input" type="text" maxLength={20} autoComplete="nickname" placeholder="What should we call you?" value={playerName} onChange={(event) => setPlayerName(event.target.value)} /></div>
                <div className="name-field"><label className="field-label" htmlFor="room-pin">Six-digit room PIN</label><input id="room-pin" className="name-input pin-input" type="text" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="000000" value={pinInput} onChange={(event) => setPinInput(event.target.value.replace(/\D/g, "").slice(0, 6))} /></div>
              </div>
              {error ? <p className="form-error" role="alert">{error}</p> : null}
              <button className="create-button" type="submit" disabled={busy}><span>{busy ? "Joining the room…" : "Join the room"}</span><span className="button-arrow" aria-hidden="true">→</span></button>
              <button className="join-link back-link" type="button" onClick={() => { setFormMode("create"); setError(""); }}>← Back to create a room</button>
            </>
          )}
        </form>
      ) : (
        <div className="choose-hint"><span aria-hidden="true">✦</span> Choose a game to set up your room</div>
      )}

      <footer className="page-footer"><span>Made for the moments around the table.</span><span className="footer-sparkle" aria-hidden="true">✳</span></footer>
    </section>
  );
}

/** Where a shared link or QR code lands: the room is known, only a name is needed. */
export function JoinScreen({ pin }: { pin: string }) {
  const [info, setInfo] = useState<RoomInfo | null | undefined>(undefined);
  const [name, setName] = useState(savedName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (loadSeat(pin)) {
      navigate(`/room/${pin}`, true);
      return;
    }

    let stale = false;
    roomInfo(pin)
      .then((found) => { if (!stale) setInfo(found); })
      .catch((caught: unknown) => {
        if (stale) return;
        setInfo(null);
        setError(caught instanceof Error ? caught.message : "Could not reach the room server.");
      });
    return () => { stale = true; };
  }, [pin]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const clean = cleanName(name);
    if (!clean) {
      setError("Enter your name to join the room.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const { seat } = await joinRoom(pin, clean);
      rememberName(clean);
      saveSeat(seat);
      navigate(`/room/${pin}`, true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not join the room.");
      setBusy(false);
    }
  }

  if (info === undefined) {
    return <section className="notice-card" role="status"><span className="status-pulse" /><p>Looking for room {pin}…</p></section>;
  }

  if (info === null) {
    return (
      <section className="notice-card" role="alert">
        <h1 className="notice-title">{error ? "Could not open the room" : "Room not found"}</h1>
        <p>{error || `No room has the PIN ${pin}. It may have closed. Ask your friend for a new one.`}</p>
        <button className="primary-button is-large" type="button" onClick={() => navigate("/")}>Back to home</button>
      </section>
    );
  }

  const full = info.playerCount >= info.maxPlayers;
  const started = info.phase !== "lobby";

  return (
    <section className="home-content join-content">
      <form className="room-form" aria-label="Join a game room" onSubmit={submit} noValidate>
        <div className="form-heading">
          <div><p className="step-label">ROOM <span>— {pin}</span></p><h2>Your friends saved you a seat</h2></div>
          <span className="selected-game-pill"><span className={`pill-dot ${info.game}`} />{gameName(info.game)} · {info.playerCount}/{info.maxPlayers}</span>
        </div>
        {started || full ? (
          <>
            <p className="form-error" role="alert">{started ? "This game has already started, so new players cannot join." : "This room is full."}</p>
            <button className="join-link back-link" type="button" onClick={() => navigate("/")}>← Back to home</button>
          </>
        ) : (
          <>
            <div className="name-field"><label className="field-label" htmlFor="join-name">Your name</label><input id="join-name" className="name-input" type="text" maxLength={20} autoComplete="nickname" autoFocus placeholder="What should we call you?" value={name} onChange={(event) => setName(event.target.value)} /></div>
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            <button className="create-button" type="submit" disabled={busy}><span>{busy ? "Joining the room…" : "Join the room"}</span><span className="button-arrow" aria-hidden="true">→</span></button>
          </>
        )}
      </form>
    </section>
  );
}
