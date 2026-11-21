import { useState } from "react";
import { QrCode } from "../components/QrCode";
import { Avatar } from "../components/Timer";
import { defaultOptions, gameInfo } from "../games/catalog";
import type { RoomConnection } from "../net/useRoom";
import { SETTING_CHOICES, type PublicRoom, type RoomSettings } from "../shared/protocol";

const TIMER_LABEL = (seconds: number) => (seconds === 0 ? "Off" : `${seconds}s`);
const STACKING_LABEL = { off: "Off", sameValue: "Same card", anyDraw: "Any draw card" } as const;
const FORMAT_LABEL = { lastStanding: "Last player standing", handLimit: "Set number of hands" } as const;
const MODE_LABEL = { classic: "Classic Eights", action: "Action" } as const;

export function gameTitle(room: PublicRoom): string {
  if (room.game === "colorCards") return room.settings.colorMode === "action" ? "Color Cards · Action" : "Color Cards · Classic";
  return gameInfo(room.game)?.name ?? "Card game";
}

function kitOptions(room: PublicRoom): Record<string, string | number> {
  return { ...defaultOptions(room.game), ...(room.settings.gameOptions ?? {}) };
}

interface ChoiceProps<Value extends string | number> {
  label: string;
  hint?: string;
  value: Value;
  choices: readonly Value[];
  format: (value: Value) => string;
  onChange: (value: Value) => void;
}

function Choice<Value extends string | number>({ label, hint, value, choices, format, onChange }: ChoiceProps<Value>) {
  return (
    <fieldset className="setting">
      <legend>{label}</legend>
      <div className="segmented">
        {choices.map((choice) => (
          <button
            key={String(choice)}
            type="button"
            className={choice === value ? "is-selected" : ""}
            aria-pressed={choice === value}
            onClick={() => choice !== value && onChange(choice)}
          >
            {format(choice)}
          </button>
        ))}
      </div>
      {hint ? <p className="setting-hint">{hint}</p> : null}
    </fieldset>
  );
}

/** What the room is set to, for players who cannot change it. */
function settingsSummary(room: PublicRoom): Array<[label: string, value: string]> {
  const s = room.settings;
  const rows: Array<[string, string]> = [];

  const info = gameInfo(room.game);

  if (info?.engine === "kit") {
    const chosen = kitOptions(room);
    for (const option of info.options) {
      rows.push([option.label, option.choices.find((choice) => choice.value === chosen[option.key])?.label ?? String(chosen[option.key])]);
    }
  } else if (room.game === "poker") {
    rows.push(["Starting chips", s.startingChips.toLocaleString()]);
    rows.push(["Blinds", `${s.smallBlind} / ${s.smallBlind * 2}`]);
    rows.push(["Match", s.pokerFormat === "handLimit" ? `${s.handLimit} hands` : FORMAT_LABEL.lastStanding]);
  } else {
    rows.push(["Rules", MODE_LABEL[s.colorMode]]);
    if (s.colorMode === "classic") rows.push(["Play to", `${s.targetScore} points`]);
    else rows.push(["Stacking", STACKING_LABEL[s.stacking]]);
  }

  rows.push(["Turn timer", TIMER_LABEL(s.turnTimerSeconds)]);
  return rows;
}

function SettingsEditor({ room, change }: { room: PublicRoom; change: (patch: Partial<RoomSettings>) => void }) {
  const s = room.settings;
  const info = gameInfo(room.game);
  const chosen = kitOptions(room);

  return (
    <div className="settings-grid">
      {info?.engine === "kit" ? (
        info.options.map((option) => (
          <Choice
            key={option.key}
            label={option.label}
            value={chosen[option.key]}
            choices={option.choices.map((choice) => choice.value)}
            format={(value) => option.choices.find((choice) => choice.value === value)?.label ?? String(value)}
            onChange={(value) => change({ gameOptions: { [option.key]: value } })}
          />
        ))
      ) : room.game === "colorCards" ? (
        <>
          <Choice
            label="Rules"
            value={s.colorMode}
            choices={SETTING_CHOICES.colorMode}
            format={(value) => MODE_LABEL[value]}
            onChange={(colorMode) => change({ colorMode })}
            hint={
              s.colorMode === "classic"
                ? "Match suit or rank. Eights are wild. No action cards."
                : "Blocks, flips, draw cards and wilds. 25 cards and you are out."
            }
          />
          {s.colorMode === "classic" ? (
            <Choice
              label="Play to"
              value={s.targetScore}
              choices={SETTING_CHOICES.targetScore}
              format={(value) => `${value}`}
              onChange={(targetScore) => change({ targetScore })}
            />
          ) : (
            <Choice
              label="Stacking draw cards"
              value={s.stacking}
              choices={SETTING_CHOICES.stacking}
              format={(value) => STACKING_LABEL[value]}
              onChange={(stacking) => change({ stacking })}
            />
          )}
        </>
      ) : (
        <>
          <Choice
            label="Starting chips"
            value={s.startingChips}
            choices={SETTING_CHOICES.startingChips}
            format={(value) => value.toLocaleString()}
            onChange={(startingChips) => change({ startingChips })}
          />
          <Choice
            label="Blinds"
            value={s.smallBlind}
            choices={SETTING_CHOICES.smallBlind}
            format={(value) => `${value}/${value * 2}`}
            onChange={(smallBlind) => change({ smallBlind })}
          />
          <Choice
            label="Match ends"
            value={s.pokerFormat}
            choices={SETTING_CHOICES.pokerFormat}
            format={(value) => FORMAT_LABEL[value]}
            onChange={(pokerFormat) => change({ pokerFormat })}
          />
          {s.pokerFormat === "handLimit" ? (
            <Choice
              label="Hands"
              value={s.handLimit}
              choices={SETTING_CHOICES.handLimit}
              format={(value) => `${value}`}
              onChange={(handLimit) => change({ handLimit })}
              hint="Most chips after the last hand wins."
            />
          ) : null}
        </>
      )}
      <Choice
        label="Turn timer"
        value={s.turnTimerSeconds}
        choices={SETTING_CHOICES.turnTimerSeconds}
        format={TIMER_LABEL}
        onChange={(turnTimerSeconds) => change({ turnTimerSeconds })}
      />
    </div>
  );
}

interface LobbyProps {
  room: PublicRoom;
  myId: string;
  connection: RoomConnection;
}

export function Lobby({ room, myId, connection }: LobbyProps) {
  const [copied, setCopied] = useState<"" | "pin" | "link">("");
  const [copyError, setCopyError] = useState("");
  const isOwner = room.ownerId === myId;
  const live = connection.connection === "connected";
  const joinUrl = `${window.location.origin}/join/${room.pin}`;
  const canShare = typeof navigator.share === "function";
  const info = gameInfo(room.game);
  const minPlayers = info?.min ?? 2;
  const maxSeats = info?.max ?? 8;
  const missing = minPlayers - room.players.length;

  async function copy(kind: "pin" | "link") {
    try {
      await navigator.clipboard.writeText(kind === "pin" ? room.pin : joinUrl);
      setCopied(kind);
      setCopyError("");
      window.setTimeout(() => setCopied(""), 1800);
    } catch {
      setCopyError("Could not copy. Select the PIN and copy it instead.");
    }
  }

  async function share() {
    try {
      await navigator.share({ title: "Crazy Eight", text: `Join my ${gameTitle(room)} table. PIN ${room.pin}`, url: joinUrl });
    } catch {
      // The player closed the share sheet.
    }
  }

  const status = !live
    ? connection.connection === "connecting"
      ? "Connecting to live room…"
      : "Connection lost · reconnecting…"
    : isOwner
      ? missing > 0
        ? "Live · waiting for friends to join…"
        : "Live · start when everyone is in"
      : "Live · waiting for the host to start…";

  return (
    <section className="lobby-wrap">
      <div className="lobby-card">
        <div className="lobby-confetti" aria-hidden="true"><span>✦</span><span>✳</span><span>✧</span></div>
        <p className="eyebrow"><span className="eyebrow-dot" /> Room is ready</p>
        <h1 className="lobby-title">Bring your<br /><span>people in.</span></h1>
        <p className="lobby-subtitle">Share the PIN, or let friends scan the code to jump straight in.</p>

        <div className="invite-panel">
          <div className="pin-panel">
            <span className="pin-caption">ROOM PIN</span>
            <strong className="room-pin" aria-label={`Room PIN ${room.pin.split("").join(" ")}`}>{room.pin}</strong>
            <div className="invite-actions">
              <button className="copy-pin-button" type="button" onClick={() => copy("pin")}>{copied === "pin" ? "Copied!" : "Copy PIN"}</button>
              <button className="copy-pin-button" type="button" onClick={() => copy("link")}>{copied === "link" ? "Copied!" : "Copy link"}</button>
              {canShare ? <button className="copy-pin-button" type="button" onClick={share}>Share</button> : null}
            </div>
          </div>
          <div className="qr-panel">
            <QrCode value={joinUrl} label={`QR code to join room ${room.pin}`} />
            <span className="pin-caption">SCAN TO JOIN</span>
          </div>
        </div>
        {copyError ? <p className="form-error" role="alert">{copyError}</p> : null}

        <div className="lobby-meta">
          <div><span className="meta-label">GAME</span><strong>{gameTitle(room)}</strong></div>
          <div>
            <span className="meta-label">SEATS</span>
            {isOwner ? (
              <span className="mini-stepper">
                <button
                  type="button"
                  aria-label="Fewer seats"
                  disabled={!live || room.maxPlayers <= Math.max(minPlayers, room.players.length, 1)}
                  onClick={() => connection.send({ type: "updateSettings", settings: {}, maxPlayers: room.maxPlayers - 1 })}
                >−</button>
                <strong aria-live="polite">{room.players.length} / {room.maxPlayers}</strong>
                <button
                  type="button"
                  aria-label="More seats"
                  disabled={!live || room.maxPlayers >= maxSeats}
                  onClick={() => connection.send({ type: "updateSettings", settings: {}, maxPlayers: room.maxPlayers + 1 })}
                >+</button>
              </span>
            ) : (
              <strong>{room.players.length} / {room.maxPlayers}</strong>
            )}
          </div>
        </div>

        <div className="players-heading"><h2>At the table</h2><span>{room.players.length} seated</span></div>
        <ul className="player-list">
          {room.players.map((player, index) => (
            <li className={`player-row presence-${player.presence}`} key={player.id}>
              <Avatar name={player.name} index={index} />
              <span className="player-name">
                {player.name}
                {player.id === myId ? <small>YOU</small> : null}
                {player.presence !== "active" ? <em className="presence-note">reconnecting…</em> : null}
              </span>
              {player.id === room.ownerId ? <span className="host-badge">HOST</span> : null}
              {isOwner && player.id !== myId ? (
                <button
                  className="kick-button"
                  type="button"
                  aria-label={`Remove ${player.name} from the room`}
                  onClick={() => connection.send({ type: "kick", playerId: player.id })}
                >Remove</button>
              ) : null}
            </li>
          ))}
          {Array.from({ length: room.maxPlayers - room.players.length }, (_, index) => (
            <li className="player-row is-empty" key={`empty-${index}`} aria-hidden="true">
              <span className="player-avatar avatar-empty">+</span>
              <span className="player-name">Open seat</span>
            </li>
          ))}
        </ul>

        <div className="settings-panel">
          <div className="players-heading"><h2>Table rules</h2><span>{isOwner ? "You decide" : "Set by the host"}</span></div>
          {isOwner ? (
            <SettingsEditor room={room} change={(settings) => connection.send({ type: "updateSettings", settings })} />
          ) : (
            <dl className="settings-summary">
              {settingsSummary(room).map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
          )}
          {info?.lobbyNote ? <p className="setting-hint">{info.lobbyNote}</p> : null}
          {info?.chips ? <p className="setting-hint">Play chips only. Chips have no cash value.</p> : null}
        </div>

        <div className={`lobby-status ${live ? "connected" : connection.connection === "connecting" ? "connecting" : "disconnected"}`} role="status">
          <span className="status-pulse" />{status}
        </div>
        {connection.error ? <p className="form-error" role="alert">{connection.error}</p> : null}
        {isOwner ? (
          <button className="start-game-button" type="button" onClick={() => connection.send({ type: "startGame" })} disabled={missing > 0 || !live}>
            <span>{missing > 0 ? `Waiting for ${missing === 1 ? "one more player" : `${missing} more players`}` : "Start game"}</span><span aria-hidden="true">→</span>
          </button>
        ) : null}
      </div>
      <p className="lobby-footnote">Everyone joining should use the same six-digit PIN.</p>
    </section>
  );
}
