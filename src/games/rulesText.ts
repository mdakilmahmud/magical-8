/** Short rules for the newer games, shown on the rules page and in the table's help. */
import type { GameId } from "./catalog";

export interface GameRules {
  id: GameId;
  title: string;
  points: string[];
}

export const GAME_RULES: GameRules[] = [
  {
    id: "hearts",
    title: "Hearts",
    points: [
      "Every card is dealt out. With four players, pass three cards: left, then right, then across, then no pass, and repeat. With three or five players there is no pass across.",
      "The player holding the 2 of clubs leads it to the first trick. You must follow the suit led if you can; otherwise play any card.",
      "The highest card of the suit led wins the trick. There is no trump.",
      "No hearts and no queen of spades on the first trick, unless you hold nothing else. Hearts cannot be led until a heart or the queen of spades has been played.",
      "Each heart you take is 1 point and the queen of spades is 13. Points are bad.",
      "Take all 26 points (shoot the moon) and everyone else gets 26 instead.",
      "The game ends when someone reaches the limit. The lowest score wins.",
    ],
  },
  {
    id: "callBridge",
    title: "Call Bridge",
    points: [
      "Four players, each for themselves, 13 cards each. Spades are always trump.",
      "Starting left of the dealer, everyone calls how many tricks they will win, from 2 to 13.",
      "You must follow the suit led if you can. If you cannot, you must play a spade that beats any spade already in the trick; if you have none, play any card.",
      "The highest spade wins the trick, or the highest card of the suit led when no spade was played. The winner leads next.",
      "Win exactly your call, or one more, and you score your call. Win fewer, or two or more extra, and you lose your call.",
      "A successful call of 8 or more scores 13.",
      "The highest total after the agreed number of deals wins.",
    ],
  },
  {
    id: "twentyNine",
    title: "Twenty-Nine",
    points: [
      "Four players in two partnerships; partners sit opposite. 32 cards are used: 7 up to ace in each suit.",
      "Cards rank jack (high), 9, ace, 10, king, queen, 8, 7. Jacks are worth 3 points, nines 2, aces and tens 1. The last trick is not worth extra, so there are 28 points in the cards.",
      "Four cards are dealt first. Players then bid from 16 to 28 for the right to choose the trump; if everyone else passes the dealer must bid 16.",
      "The highest bidder picks a trump suit and keeps it secret. Then four more cards are dealt to each player.",
      "You must follow the suit led if you can. The first time someone cannot follow, the trump is shown to everyone; from then on trumps beat the other suits.",
      "The pair: a player holding the king and queen of trumps declares them once the trump is shown and their side has won a trick. The bidder’s side then needs 4 points fewer (never under 16); if the other side has the pair, the bidder needs 4 more (never over 28).",
      "The bidding side scores 1 game point for making its bid and loses 1 for failing. The first side to reach the target wins; a side that falls to minus the target loses.",
    ],
  },
  {
    id: "spades",
    title: "Spades",
    points: [
      "Four players in two partnerships; partners sit opposite. 13 cards each. Spades are always trump.",
      "Each player bids a number of tricks. Partners’ bids are added together into one contract. A bid of nil promises to win no tricks at all.",
      "You must follow the suit led if you can; otherwise play any card. Spades cannot be led until a spade has been played, unless you hold nothing else.",
      "Make your contract and score 10 points for each trick bid, plus 1 for each extra trick (a bag). Fail and lose 10 for each trick bid.",
      "Every ten bags costs 100 points.",
      "Nil scores 100 if it is made and loses 100 if it fails. The partner’s bid is scored separately.",
      "The first side to reach the target wins. A side that drops to −200 loses.",
    ],
  },
  {
    id: "rummy",
    title: "Rummy",
    points: [
      "Two players get 10 cards each, three or four get 7, five or six get 6. One card is turned up to start the discard pile.",
      "On your turn take the top card of the stock or of the discard pile, then finish by discarding one card. You may not discard the card you just took from the discard pile.",
      "Between drawing and discarding you may lay down melds and add cards to any meld on the table.",
      "A meld is a set of three or four cards of one rank, or a run of three or more cards in a row in one suit. The ace is low: A-2-3 is a run, Q-K-A is not.",
      "The first player to get rid of every card wins the hand and scores the cards left in the other hands: face cards 10, aces 1, the rest their number.",
      "When the stock runs out the discard pile is turned over once. If it runs out again the hand ends and the lowest hand wins the difference.",
      "The first player to reach the target score wins.",
    ],
  },
  {
    id: "teenPatti",
    title: "Teen Patti",
    points: [
      "Everyone pays the boot into the pot and gets three cards face down.",
      "Hands, best first: trail (three of a kind), pure sequence (run in one suit), sequence (run), colour (same suit), pair, high card. A-2-3 is the best run, then A-K-Q.",
      "On your turn bet or pack. You may play blind, without looking, or look at your cards and play seen.",
      "A blind player bets the current stake or up to twice it. A seen player (chaal) must bet twice the stake, or up to four times it. The stake follows the last bet: a seen bet counts as half.",
      "Show: when only two players are left, either may pay to see both hands; a seen player cannot ask a blind player for a show. The better hand wins the pot; equal hands go against the player who paid.",
      "Sideshow: when everyone left has seen, you may bet and ask the player before you to compare privately. If they accept, the lower hand packs; on equal hands the asker packs.",
      "If you cannot cover the bet you put in what you have and all hands are shown. Play chips only: they have no cash value.",
    ],
  },
  {
    id: "blackjack",
    title: "Blackjack",
    points: [
      "Everyone plays against the dealer, who is run by the game. Six decks are used.",
      "Place a bet, then get two cards face up. The dealer has one card up and one down.",
      "Number cards count their number, face cards 10, an ace 1 or 11. Get closer to 21 than the dealer without going over.",
      "Hit to take a card, stand to stop. Double: double your bet on your first two cards and take exactly one more. Split: with two cards of equal value, split them into two hands, once.",
      "An ace with a ten-value card on the first two cards is blackjack and pays 3 to 2. A 21 after splitting is not blackjack.",
      "The dealer draws to 16 and stands on every 17. Go over 21 and you lose at once; a tie is a push and your bet comes back.",
      "The player with the most chips after the agreed number of hands wins. Play chips only: they have no cash value.",
    ],
  },
  {
    id: "bluff",
    title: "Bluff",
    points: [
      "All the cards are dealt out. Six or more players use two decks.",
      "The leader puts one to four cards face down and says their rank, for example “two queens”. The cards do not have to be what you say.",
      "Each next player either adds one to four cards, claiming the same rank, passes, or calls the bluff on the last play.",
      "On a call the last cards are turned up. If any is not the claimed rank, the player who played them picks up the whole pile; otherwise the caller does. The player who was right leads next.",
      "If everyone passes, the pile is set aside unseen and the last player who played leads a new rank.",
      "You win when you play your last card and it is not called, or it is called and you told the truth.",
    ],
  },
];
