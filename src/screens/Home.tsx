import { useEffect, useState, type FormEvent } from "react";
import { kitModule } from "../games/kit/registry";
import { navigate } from "../lib/router";
import { createRoom, joinRoom, roomInfo, type RoomInfo } from "../net/api";
import { lastActivePin, loadSeat, rememberName, savedName, saveSeat } from "../net/session";
import { GAMES, gameInfo, type GameInfo } from "../games/catalog";
import type { GameId } from "../shared/types";

type FormMode = "create" | "join";

const LIBRARY = GAMES.filter((game) => game.engine === "classic" || kitModule(game.id));
const GROUPS = ["All", ...new Set(LIBRARY.map((game) => game.group))] as const;

function groupLabel(group: string): string {
  return group === "Betting" ? "Table games" : group;
}

const GAME_MARK: Partial<Record<GameId, string>> = {
  poker: "A",
  uno: "+4",
  colorCards: "8",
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

function GameArt({ game }: { game: GameInfo }) {
  if (game.id === "uno") {
    return (
      <span className="game-art art-uno" aria-hidden="true">
        <span className="art-card is-red">7</span><span className="art-card is-yellow">⇄</span><span className="art-card is-blue">+2</span>
      </span>
    );
  }
  if (game.id === "colorCards") {
    return (
      <span className="game-art art-eights" aria-hidden="true">
        <span className="art-card is-light is-red-ink">8<i>♥</i></span><span className="art-card is-light">8<i>♠</i></span><span className="art-card is-light is-red-ink">8<i>♦</i></span>
      </span>
    );
  }
  const red = ["hearts", "rummy", "teenPatti", "oldMaid"].includes(game.id);
  return (
    <span className={`game-art art-${game.group.toLowerCase().replace(/[^a-z]/g, "")}`} aria-hidden="true">
      <span className="art-card is-back" />
      <span className={`art-card is-light ${red ? "is-red-ink" : ""}`}>{GAME_MARK[game.id as GameId] ?? "★"}</span>
      {game.chips ? <span className="art-chip" /> : null}
    </span>
  );
}

export function Home() {
  const [selectedGame, setSelectedGame] = useState<GameId | null>(null);
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [query, setQuery] = useState("");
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
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matchingGames = LIBRARY.filter((game) => {
    const inGroup = group === "All" || game.group === group;
    const searchable = `${game.name} ${game.tagline} ${groupLabel(game.group)}`.toLocaleLowerCase();
    return inGroup && (!normalizedQuery || searchable.includes(normalizedQuery));
  });
  const shown = selectedGame
    ? [...matchingGames].sort((left, right) => Number(right.id === selectedGame) - Number(left.id === selectedGame))
    : matchingGames;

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

  function closeSheet() {
    setSelectedGame(null);
    setFormMode("create");
    setError("");
  }

  const joinOpen = formMode === "join";

  return (
    <section className="home-content">
      <div className="hero-copy">
        <div className="eyebrow"><span className="eyebrow-dot" /> Cards out. Friends in.</div>
        <h1>Pick a game. <span>Make a memory.</span></h1>
        <p className="intro">Choose something fun, gather your people, and let the good times begin.</p>
      </div>

      {resumePin ? (
        <div className="resume-bar" role="status">
          <span>You have a seat in room <strong>{resumePin}</strong>.</span>
          <button className="primary-button" type="button" onClick={() => navigate(`/room/${resumePin}`)}>Go back in</button>
        </div>
      ) : null}

      <div className="home-layout">
        <div className="library">
          <div className="library-titlebar">
            <div>
              <p className="step-label">THE GAME SHELF</p>
              <h2>Find your game</h2>
            </div>
            <span className="game-count" aria-live="polite">{shown.length} {shown.length === 1 ? "game" : "games"}</span>
          </div>
          <div className="library-head">
            <div className="tabs" role="group" aria-label="Filter games by type">
              {GROUPS.map((name) => (
                <button key={name} type="button" aria-pressed={group === name} className={group === name ? "is-active" : ""} onClick={() => { setGroup(name); setSelectedGame(null); }}>
                  {groupLabel(name)}
                </button>
              ))}
            </div>
            <button className="join-link section-join" type="button" onClick={() => { setSelectedGame(null); setFormMode("join"); setError(""); }}>Have a PIN? Join <span aria-hidden="true">→</span></button>
          </div>

          <label className="game-search">
            <span className="search-icon" aria-hidden="true">⌕</span>
            <span className="sr-only">Search games</span>
            <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setSelectedGame(null); }} placeholder="Find a game to play…" />
            {query ? <button type="button" aria-label="Clear game search" onClick={() => { setQuery(""); setSelectedGame(null); }}>×</button> : null}
          </label>

          <div className="library-grid" role="group" aria-label="Choose a game">
            {shown.map((game) => {
              const active = selectedGame === game.id && formMode === "create";
              return (
                <div key={game.id} className={`game-option ${active ? "is-selected" : ""}`}>
                  <button
                    className={`game-card group-${game.group.toLowerCase().replace(/[^a-z]/g, "")} ${active ? "selected" : ""}`}
                    type="button"
                    aria-pressed={active}
                    onClick={() => pick(game.id as GameId)}
                  >
                    <GameArt game={game} />
                    <span className="game-card-copy">
                      <span className="mini-title">{game.name}</span>
                      <span className="tile-description">{game.tagline}</span>
                    </span>
                    <span className="game-card-meta">
                      <span>{playersLabel(game)}</span>
                      <span>{groupLabel(game.group)}</span>
                    </span>
                  </button>
                  {active ? (
                    <form className="room-form inline-room-form" aria-label="Create a game room" onSubmit={submit} noValidate>
                      <div className="inline-form-heading"><span className="step-label">LET’S GET READY</span></div>
                      <div className="player-count-group">
                        <div className="field-heading">
                          <span className="field-label">How many players?</span>
                          <span className="field-hint">{game.min === game.max ? `Exactly ${game.min}` : `${game.min} to ${game.max} players`}</span>
                        </div>
                        <div className="stepper" role="group" aria-label="Maximum players">
                          <button type="button" aria-label="Fewer players" disabled={seats <= minSeats} onClick={() => changePlayerCount(-1)}>−</button>
                          <output aria-live="polite">{seats} <small>{seats === 1 ? "player" : "players"}</small></output>
                          <button type="button" aria-label="More players" disabled={seats >= maxSeats} onClick={() => changePlayerCount(1)}>+</button>
                        </div>
                        <div className="seat-dots" aria-hidden="true">
                          {Array.from({ length: maxSeats }, (_, index) => <span key={index} className={index < seats ? "is-on" : index < minSeats ? "is-min" : ""} />)}
                        </div>
                      </div>
                      <div className="name-field">
                        <label className="field-label" htmlFor="player-name">Your name</label>
                        <input id="player-name" className="name-input" type="text" maxLength={20} autoComplete="nickname" placeholder="Your name" value={playerName} onChange={(event) => setPlayerName(event.target.value)} />
                      </div>
                      {"chips" in game && game.chips ? <p className="setting-hint">Play chips only. Chips have no cash value.</p> : null}
                      {error ? <p className="form-error" role="alert">{error}</p> : null}
                      <button className="create-button" type="submit" disabled={busy}><span>{busy ? "Creating your room…" : "Create room"}</span><span className="button-arrow" aria-hidden="true">→</span></button>
                    </form>
                  ) : null}
                </div>
              );
            })}
          </div>
          {shown.length === 0 ? (
            <div className="no-games" role="status">
              <strong>No games found</strong>
              <span>Try another title or category.</span>
              <button type="button" className="ghost-button" onClick={() => { setQuery(""); setGroup("All"); }}>Show all games</button>
            </div>
          ) : null}
        </div>
      </div>

      {joinOpen ? (
        <div className="join-overlay" role="presentation">
          <button className="sheet-backdrop" type="button" aria-label="Close setup" onClick={closeSheet} />
          <form className="room-form join-room-form" aria-label="Join a game room" role="dialog" aria-modal="true" onSubmit={submit} noValidate>
            <button className="sheet-close" type="button" aria-label="Close" onClick={closeSheet}>×</button>
            <div className="setup-game">
              <div>
                <p className="step-label">JOIN YOUR FRIENDS</p>
                <h2>Got a PIN?</h2>
                <p className="setup-tagline">Enter the six digits your friend shared.</p>
              </div>
            </div>
            <div className="name-field"><label className="field-label" htmlFor="room-pin">Room PIN</label><input id="room-pin" className="name-input pin-input" type="text" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="000000" value={pinInput} onChange={(event) => setPinInput(event.target.value.replace(/\D/g, "").slice(0, 6))} /></div>
            <div className="name-field"><label className="field-label" htmlFor="join-name">Your name</label><input id="join-name" className="name-input" type="text" maxLength={20} autoComplete="nickname" placeholder="Your name" value={playerName} onChange={(event) => setPlayerName(event.target.value)} /></div>
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            <button className="create-button" type="submit" disabled={busy}><span>{busy ? "Joining the room…" : "Join the room"}</span><span className="button-arrow" aria-hidden="true">→</span></button>
          </form>
        </div>
      ) : null}

      <footer className="page-footer"><span>Made for the moments around the table.</span><span className="footer-sparkle" aria-hidden="true">✳</span><span>© 2026 MD. Akil Mahmud. All rights reserved.</span><span className="footer-sparkle" aria-hidden="true">✳</span></footer>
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
            <div className="name-field"><label className="field-label" htmlFor="join-name">Your name</label><input id="join-name" className="name-input" type="text" maxLength={20} autoComplete="nickname" autoFocus placeholder="Your name" value={name} onChange={(event) => setName(event.target.value)} /></div>
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            <button className="create-button" type="submit" disabled={busy}><span>{busy ? "Joining the room…" : "Join the room"}</span><span className="button-arrow" aria-hidden="true">→</span></button>
          </>
        )}
      </form>
    </section>
  );
}
