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
  {
    id: "ginRummy",
    title: "Gin Rummy",
    points: [
      "Two players, ten cards each. One card is turned up to start the discard pile; the rest is the stock. Aces are low and count 1, picture cards count 10, other cards their number.",
      "The non-dealer may take the upcard or pass. If they pass, the dealer may take it. If both pass, the non-dealer draws from the stock.",
      "On every turn after that, draw the top card of the stock or the top discard, then discard one card. You cannot discard the card you just took from the discard pile.",
      "Melds are sets (three or four cards of one rank) and runs (three or more cards in a row in one suit). Cards in no meld are unmatched.",
      "You may knock when, after your discard, your unmatched cards count 10 or less. Both hands are shown. Your opponent may lay off unmatched cards on your melds.",
      "If your count is lower, you score the difference. If your opponent's count is equal or lower, they undercut you and score the difference plus 25.",
      "Gin is knocking with no unmatched cards: you score your opponent's count plus 25, and they cannot lay off.",
      "If only two cards are left in the stock and nobody has knocked, the hand is a draw and the same dealer deals again. The first to reach the agreed score wins.",
    ],
  },
  {
    id: "president",
    title: "President",
    points: [
      "Three to seven players. All the cards are dealt. Twos are highest, then ace, king and so on down to three.",
      "The player left of the dealer leads one card, or two, three or four cards of the same rank.",
      "Each player in turn must play the same number of cards, all of one rank and higher than the last play, or pass. Passing does not stop you playing later in the same round.",
      "When everyone else passes, the cards are cleared and the last player to play leads anything. If that player has no cards left, the next player leads.",
      "The first player out of cards is President, the second Vice-President, and so on. The last player left with cards is the Scum.",
      "The President scores 2 points and the Vice-President 1.",
      "Before the next deal is played, the Scum gives the President their two highest cards and the President gives back any two. With four or more players the Vice-Scum and Vice-President swap one card the same way. With three players only one card is swapped.",
      "The Scum deals and the President leads. The most points after the agreed number of deals wins.",
    ],
  },
  {
    id: "omaha",
    title: "Omaha Poker",
    points: [
      "Play chips only. Each player gets four hole cards. The two players left of the dealer post the small and big blind.",
      "There are four betting rounds: before the flop, after the flop (three board cards), after the turn (a fourth) and after the river (a fifth).",
      "On your turn you may fold, check when there is nothing to call, call, bet or raise.",
      "The game is pot limit: the most you can raise by is the size of the pot after you have called. A raise must be at least as big as the last bet or raise.",
      "At the showdown your hand is exactly two of your hole cards with exactly three board cards. Hands rank as in other poker games, from straight flush down to high card.",
      "A player who is all in can only win the part of the pot they matched; the rest forms a side pot for the others. Equal hands split the pot.",
      "The game ends after the agreed number of hands, or when one player has all the chips. The most chips wins.",
    ],
  },
  {
    id: "fiveCardDraw",
    title: "Five-Card Draw",
    points: [
      "Play chips only. Two to six players. Everyone puts in the ante and is dealt five cards face down.",
      "The first betting round starts left of the dealer. You may check, bet, call, raise or fold. Betting is pot limit.",
      "Then each player still in, starting left of the dealer, may throw away any of their cards and draw the same number from the deck, or stand pat and keep all five.",
      "A second betting round follows, and the players left show their hands. The best five-card poker hand wins the pot; equal hands split it.",
      "If the deck runs out during the draw, the discards are shuffled to make a new deck.",
      "The game ends after the agreed number of hands, or when one player has all the chips. The most chips wins.",
    ],
  },
  {
    id: "goFish",
    title: "Go Fish",
    points: [
      "Two or three players get seven cards each; four or more get five. The rest of the cards are the pool.",
      "On your turn ask any one player for a rank you already hold, for example “any sevens?”. They must give you every card they have of that rank.",
      "If you get cards, you go again. If they have none they say “go fish” and you draw a card from the pool. If you draw the rank you asked for, show it and go again; otherwise your turn ends.",
      "Whenever you hold all four cards of a rank, lay them down as a book.",
      "If you run out of cards, draw one from the pool on your turn. If the pool is empty you are out of the play.",
      "The game ends when all thirteen books are made. The most books wins.",
    ],
  },
  {
    id: "oldMaid",
    title: "Old Maid",
    points: [
      "One queen is taken out, leaving 51 cards, and all of them are dealt.",
      "Everyone throws out every pair of the same rank in their hand. Three of a rank leaves one card behind.",
      "In turn, each player draws one card, unseen, from the player before them. If it makes a pair, the pair is thrown out.",
      "A player who runs out of cards is safe and takes no more part.",
      "In the end one queen cannot be paired. The player left holding it is the old maid and loses; everyone else wins.",
    ],
  },
  {
    id: "war",
    title: "War",
    points: [
      "Two players. The pack is dealt out, 26 cards each, face down. Nobody looks at their cards.",
      "Both players turn over their top card at the same time. The higher card takes both, and they go to the bottom of the winner's pile. Aces are high; suits do not matter.",
      "If the cards are equal it is war: each player puts three cards face down and turns up one more. The higher of those takes all the cards. If they are equal again, the war repeats.",
      "A player who runs short during a war turns up their last card and fights with it.",
      "Whoever takes all 52 cards wins. You can also agree to stop after a number of battles; then the player with more cards wins.",
    ],
  },
  {
    id: "uno",
    title: "Color Cards",
    points: [
      "108 cards: in each of red, yellow, green and blue one 0, two of each number 1 to 9, and two each of Skip, Reverse and Draw Two; plus four Wild and four Wild Draw Four cards.",
      "Everyone gets seven cards. The top card of the deck is turned up to start the discard pile, and the player left of the dealer goes first.",
      "On your turn, play a card that matches the top card by color, number or symbol, or play a Wild. If you cannot, or would rather not, draw one card. If that card can be played you may play it straight away; otherwise your turn ends.",
      "Skip: the next player loses their turn. Reverse: play changes direction (with two players it works like a Skip). Draw Two: the next player draws two cards and loses their turn.",
      "Wild: choose the color to be played next. Wild Draw Four: choose the color, and the next player draws four cards and loses their turn. You may only play it when you have no card of the current color.",
      "The player hit by a Wild Draw Four may challenge it. If the player had a card of the current color, they draw the four cards instead. If not, the challenger draws six.",
      "When you play your second-last card, announce “Last card”. If another player catches you before the next player moves, draw two cards.",
      "Start of a hand: a Wild Draw Four turned up is put back and another card turned. A Skip skips the first player, a Reverse lets the dealer start and play goes the other way, a Draw Two makes the first player draw two and miss their turn, and on a Wild the first player picks the color.",
      "The first player out of cards wins the hand. If the last card is a Draw Two or Wild Draw Four, the next player still draws the cards.",
      "The winner scores the cards left in everyone else's hands: number cards their face value, Skip, Reverse and Draw Two 20, Wild and Wild Draw Four 50. The first to reach the target score chosen in the room wins.",
    ],
  },
];
