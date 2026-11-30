import type { CSSProperties, ReactNode } from "react";
import type { ActionCard, ActionColor, ActionKind } from "../games/color-cards/action/types";
import type { PlayingCard, Suit } from "../shared/types";

export const SUIT_SYMBOL: Record<Suit, string> = {
  clubs: "♣",
  diamonds: "♦",
  hearts: "♥",
  spades: "♠",
};

export const SUIT_NAME: Record<Suit, string> = {
  clubs: "Clubs",
  diamonds: "Diamonds",
  hearts: "Hearts",
  spades: "Spades",
};

export const SUITS: Suit[] = ["hearts", "diamonds", "clubs", "spades"];

export const COLOR_NAME: Record<ActionColor, string> = {
  red: "Red",
  yellow: "Yellow",
  green: "Green",
  blue: "Blue",
};

export const ACTION_COLORS: ActionColor[] = ["red", "yellow", "green", "blue"];

const RANK_NAME: Record<string, string> = { A: "Ace", J: "Jack", Q: "Queen", K: "King" };

const ACTION_FACE: Record<ActionKind, { mark: string; label: string }> = {
  number: { mark: "", label: "" },
  block: { mark: "⊘", label: "Block" },
  flip: { mark: "⇄", label: "Flip" },
  plus2: { mark: "+2", label: "Draw 2" },
  freeze: { mark: "❄", label: "Freeze" },
  sweep: { mark: "≋", label: "Sweep" },
  wild: { mark: "★", label: "Wild" },
  wildPlus4: { mark: "+4", label: "Wild +4" },
  wildPlus6: { mark: "+6", label: "Wild +6" },
  wildSpin: { mark: "↻", label: "Wild spin" },
};

export function describeCard(card: PlayingCard): string {
  return `${RANK_NAME[card.rank] ?? card.rank} of ${SUIT_NAME[card.suit].toLowerCase()}`;
}

export function shortCard(card: PlayingCard): string {
  return `${card.rank}${SUIT_SYMBOL[card.suit]}`;
}

export function describeActionCard(card: ActionCard): string {
  if (card.kind === "number") return `${COLOR_NAME[card.color as ActionColor]} ${card.value}`;
  if (card.color === "wild") return ACTION_FACE[card.kind].label;
  return `${COLOR_NAME[card.color]} ${ACTION_FACE[card.kind].label.toLowerCase()}`;
}

interface ShellProps {
  className: string;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  style?: CSSProperties;
  children: ReactNode;
}

/** A card is a button only when it can be acted on. */
function CardShell({ className, label, onClick, disabled, style, children }: ShellProps) {
  if (onClick) {
    return (
      <button type="button" className={className} aria-label={label} onClick={onClick} disabled={disabled} style={style}>
        {children}
      </button>
    );
  }

  return (
    <span className={className} role="img" aria-label={label} style={style}>
      {children}
    </span>
  );
}

interface CardProps {
  onClick?: () => void;
  /** Lifted and glowing: this card can be played now. */
  playable?: boolean;
  /** Faded: it is your turn but this card does not match. */
  dimmed?: boolean;
  /** Marks the card just drawn. */
  fresh?: boolean;
  /** Picked as part of a move that is not sent yet. */
  selected?: boolean;
  size?: "sm" | "md" | "lg";
  style?: CSSProperties;
}

function stateClasses({ playable, dimmed, fresh, selected, size = "md" }: CardProps): string {
  return [`card-${size}`, playable ? "is-playable" : "", dimmed ? "is-dimmed" : "", fresh ? "is-fresh" : "", selected ? "is-selected" : ""]
    .filter(Boolean)
    .join(" ");
}

/** Color Cards (Classic Eights): each suit has its own color, eights are wild. */
export function SuitCard({ card, ...props }: CardProps & { card: PlayingCard }) {
  const wild = card.rank === "8";
  const label = `${describeCard(card)}${wild ? ", wild" : ""}${props.playable ? ", playable" : ""}`;

  return (
    <CardShell
      className={`card suit-card suit-${card.suit} ${wild ? "is-wild" : ""} ${stateClasses(props)}`}
      label={label}
      onClick={props.onClick}
      style={props.style}
    >
      <span className="card-index" aria-hidden="true">
        <b>{card.rank}</b>
        <i>{SUIT_SYMBOL[card.suit]}</i>
      </span>
      <span className="card-center" aria-hidden="true">{card.rank}</span>
      <span className="card-index card-index-end" aria-hidden="true">
        <b>{card.rank}</b>
        <i>{SUIT_SYMBOL[card.suit]}</i>
      </span>
    </CardShell>
  );
}

/** Traditional playing card, used at the poker table. */
export function FaceCard({ card, ...props }: CardProps & { card: PlayingCard }) {
  const red = card.suit === "hearts" || card.suit === "diamonds";

  return (
    <CardShell
      className={`card face-card ${red ? "is-red" : ""} ${stateClasses(props)}`}
      label={`${describeCard(card)}${props.selected ? ", selected" : props.playable ? ", playable" : ""}`}
      onClick={props.onClick}
      style={props.style}
    >
      <span className="card-index" aria-hidden="true">
        <b>{card.rank}</b>
        <i>{SUIT_SYMBOL[card.suit]}</i>
      </span>
      <span className="card-center" aria-hidden="true">{SUIT_SYMBOL[card.suit]}</span>
    </CardShell>
  );
}

/** Action mode card. */
export function ActionCardFace({ card, ...props }: CardProps & { card: ActionCard }) {
  const face = ACTION_FACE[card.kind];
  const mark = card.kind === "number" ? String(card.value) : face.mark;
  const label = `${describeActionCard(card)}${props.playable ? ", playable" : ""}`;

  return (
    <CardShell
      className={`card action-card color-${card.color} kind-${card.kind} ${stateClasses(props)}`}
      label={label}
      onClick={props.onClick}
      style={props.style}
    >
      <span className="card-index" aria-hidden="true"><b>{mark}</b></span>
      <span className="card-center" aria-hidden="true">{mark}</span>
      {face.label ? <span className="card-caption" aria-hidden="true">{face.label}</span> : null}
    </CardShell>
  );
}

const UNO_FACE: Record<string, { mark: string; label: string }> = {
  skip: { mark: "⊘", label: "Skip" },
  reverse: { mark: "⇄", label: "Reverse" },
  draw2: { mark: "+2", label: "Draw Two" },
  wild: { mark: "", label: "Wild" },
  wild4: { mark: "+4", label: "Wild Draw Four" },
};

export interface UnoFace {
  id: string;
  color?: "red" | "yellow" | "green" | "blue" | "wild";
  kind?: string;
  value?: number;
}

export function describeUnoCard(card: UnoFace): string {
  if (card.kind === "number") return `${COLOR_NAME[card.color as ActionColor]} ${card.value}`;
  const label = UNO_FACE[card.kind ?? "wild"]?.label ?? "";
  return card.color === "wild" ? label : `${COLOR_NAME[card.color as ActionColor]} ${label}`;
}

/** Uno card: colored face with the white oval, numbers and symbols in the corners. */
export function UnoCardFace({ card, ...props }: CardProps & { card: UnoFace }) {
  const mark = card.kind === "number" ? String(card.value) : UNO_FACE[card.kind ?? "wild"]?.mark ?? "";

  return (
    <CardShell
      className={`card uno-card color-${card.color} kind-${card.kind} ${stateClasses(props)}`}
      label={`${describeUnoCard(card)}${props.selected ? ", selected" : props.playable ? ", playable" : ""}`}
      onClick={props.onClick}
      style={props.style}
    >
      <span className="card-index" aria-hidden="true"><b>{mark || "W"}</b></span>
      <span className="uno-oval" aria-hidden="true">
        {card.color === "wild" ? <span className="uno-wheel"><i /><i /><i /><i /></span> : null}
        {mark ? <b>{mark}</b> : null}
      </span>
      <span className="card-index card-index-end" aria-hidden="true"><b>{mark || "W"}</b></span>
    </CardShell>
  );
}

export function CardBack({ size = "md", label }: { size?: "xs" | "sm" | "md" | "lg"; label?: string }) {
  return (
    <span className={`card card-back-face card-${size}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span>8</span>
    </span>
  );
}

/** An empty spot where a card will be dealt. */
export function CardSlot({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  return <span className={`card card-slot card-${size}`} aria-hidden="true" />;
}
