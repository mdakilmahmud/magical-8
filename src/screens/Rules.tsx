import type { ActionCard } from "../games/color-cards/action/types";
import { ActionCardFace, SuitCard } from "../components/Cards";

import type { GameId } from "../games/catalog";
import { GAME_RULES } from "../games/rulesText";

export type RulesTopic = GameId | "colorAction";

const ACTION_EXAMPLES: Array<{ card: ActionCard; text: string }> = [
  { card: { id: "x-block", color: "red", kind: "block" }, text: "Block: the next player loses their turn." },
  { card: { id: "x-flip", color: "yellow", kind: "flip" }, text: "Flip: play goes the other way. With two players it works as a Block." },
  { card: { id: "x-plus2", color: "green", kind: "plus2" }, text: "Draw 2: the next player draws two cards and loses their turn." },
  { card: { id: "x-freeze", color: "blue", kind: "freeze" }, text: "Freeze: everyone else is skipped, so you play again." },
  { card: { id: "x-sweep", color: "red", kind: "sweep" }, text: "Sweep: every other card of that color leaves your hand too." },
  { card: { id: "x-wild", color: "wild", kind: "wild" }, text: "Wild: play on anything and choose the next color." },
  { card: { id: "x-w4", color: "wild", kind: "wildPlus4" }, text: "Wild +4 and Wild +6: choose the color; the next player draws four or six and loses their turn." },
  { card: { id: "x-spin", color: "wild", kind: "wildSpin" }, text: "Wild spin: choose the color; the next player draws until they find it, then loses their turn." },
];

const POKER_HANDS: Array<[name: string, example: string]> = [
  ["Straight flush", "Five cards in a row, all one suit"],
  ["Four of a kind", "Four cards of one rank"],
  ["Full house", "Three of a kind plus a pair"],
  ["Flush", "Five cards of one suit"],
  ["Straight", "Five cards in a row"],
  ["Three of a kind", "Three cards of one rank"],
  ["Two pair", "Two different pairs"],
  ["Pair", "Two cards of one rank"],
  ["High card", "None of the above"],
];

function ClassicRules() {
  return (
    <section className="rules-section" id="rules-colorCards">
      <h2>Color Cards · Classic Eights</h2>
      <div className="rules-cards" aria-hidden="true">
        <SuitCard card={{ id: "r1", suit: "hearts", rank: "5" }} size="sm" />
        <SuitCard card={{ id: "r2", suit: "spades", rank: "5" }} size="sm" />
        <SuitCard card={{ id: "r3", suit: "clubs", rank: "8" }} size="sm" />
      </div>
      <ul>
        <li>Everyone starts with seven cards. One card is turned face up to start the pile.</li>
        <li>On your turn, play one card that matches the top card’s <strong>suit</strong> or <strong>rank</strong>.</li>
        <li><strong>Eights are wild.</strong> Play one on anything, then choose the suit the next player must follow.</li>
        <li>No card to play? Draw one. If it fits you may play it right away, or keep it and pass.</li>
        <li>The first player to empty their hand wins the round and scores the cards everyone else is still holding: eights 50, kings, queens and jacks 10, aces 1, other cards their number.</li>
        <li>The first player to reach the target score wins the match.</li>
      </ul>
    </section>
  );
}

function ActionRules() {
  return (
    <section className="rules-section" id="rules-colorAction">
      <h2>Color Cards · Action mode</h2>
      <ul>
        <li>Seven cards each. Match the top card’s <strong>color</strong>, <strong>number</strong> or <strong>symbol</strong>.</li>
        <li>No card to play? Keep drawing until one fits. You may play it or keep it and pass.</li>
        <li>Empty your hand to win. Reach 25 cards and you are out; the last player left also wins.</li>
        <li>Stacking (set by the host): answer a draw card with one of your own to pass the bill, bigger, to the next player.</li>
      </ul>
      <ul className="rules-action-list">
        {ACTION_EXAMPLES.map(({ card, text }) => (
          <li key={card.id}>
            <ActionCardFace card={card} size="sm" />
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PokerRules() {
  return (
    <section className="rules-section" id="rules-poker">
      <h2>Texas Hold’em</h2>
      <ul>
        <li>Each player gets two private cards. Five shared cards are dealt to the table: three (the flop), one (the turn), one (the river).</li>
        <li>Make the best five-card hand from your two cards and the five on the table.</li>
        <li>Two players post the small and big blind each hand. There is a betting round before the flop and after each deal.</li>
        <li>On your turn: <strong>fold</strong>, <strong>check</strong> (when nobody has bet), <strong>call</strong>, <strong>raise</strong>, or go <strong>all-in</strong>.</li>
        <li>If everyone else folds, you win the pot. Otherwise the best hand at the showdown wins. Ties split the pot, and all-ins create side pots.</li>
        <li>A player with no chips left is out. The match ends when one player holds every chip, or after the hand limit if the host set one.</li>
      </ul>
      <h3>Hands, best first</h3>
      <ol className="rules-hands">
        {POKER_HANDS.map(([name, example]) => (
          <li key={name}><strong>{name}</strong><span>{example}</span></li>
        ))}
      </ol>
      <p className="rules-note">Play chips only. Chips have no cash value and can never be bought, sold or cashed out.</p>
    </section>
  );
}

function TableRules() {
  return (
    <section className="rules-section">
      <h2>At every table</h2>
      <ul>
        <li>If the turn timer runs out, the game moves for you: draw and pass in Color Cards, check or fold in poker, the lowest legal card in trick games.</li>
        <li>Miss two turns in a row and you are marked away and skipped. Tap <strong>I’m back</strong> to return.</li>
        <li>Lost your connection? Reopen the page on the same device. Your seat is held for five minutes.</li>
        <li>If the host leaves, the next player becomes the host.</li>
      </ul>
    </section>
  );
}

function KitRules({ id }: { id: string }) {
  const rules = GAME_RULES.find((entry) => entry.id === id);
  if (!rules) return null;

  return (
    <section className="rules-section" id={`rules-${id}`}>
      <h2>{rules.title}</h2>
      <ul>
        {rules.points.map((point) => <li key={point}>{point}</li>)}
      </ul>
    </section>
  );
}

/** The rules, with the current game first when a topic is given. */
export function RulesContent({ topic }: { topic?: RulesTopic }) {
  const sections = [
    { key: "colorCards", node: <ClassicRules key="colorCards" /> },
    { key: "colorAction", node: <ActionRules key="colorAction" /> },
    { key: "poker", node: <PokerRules key="poker" /> },
    ...GAME_RULES.map((rules) => ({ key: rules.id as string, node: <KitRules key={rules.id} id={rules.id} /> })),
  ];
  const ordered = topic ? sections.filter((section) => section.key === topic) : sections;

  return (
    <div className="rules">
      {ordered.map((section) => section.node)}
      <TableRules />
    </div>
  );
}

export function RulesPage() {
  return (
    <section className="rules-page">
      <div className="eyebrow"><span className="eyebrow-dot" /> How to play</div>
      <h1 className="rules-title">The rules,<br /><span>kept short.</span></h1>
      <RulesContent />
      <section className="rules-section" id="privacy">
        <h2>Privacy</h2>
        <ul>
          <li>No account, no email, no ads, no tracking.</li>
          <li>The only thing you give us is the name you type. It is shown to the people in your room.</li>
          <li>Your seat is remembered on this device so you can reconnect. Rooms and everything in them are deleted when the game is over.</li>
        </ul>
      </section>
    </section>
  );
}
