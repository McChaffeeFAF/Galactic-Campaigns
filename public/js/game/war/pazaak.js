// Galactic War fork (GPL-3.0-or-later): pazaak, for officers with credits to lose (DESIGN.md §6 decision 228).
//
// The rules, the opponent and the money; pazaakui.js is the table. Each side has four side cards for the whole match, and the
// first to win three sets takes it. A turn draws a card from the main deck (four each of 1 to 10), then at most one side card may
// be played. Over 20 at the end of a turn loses the set; nine cards without going over wins it; a tie counts for nobody.
// Nothing here touches the simulation's random numbers: only the commander's credits change.

export const SETS = 3;
export const TARGET = 20;
export const FULL_TABLE = 9;

/** PROVISIONAL. The house pays from its purse, which fills up again with time; what a player loses goes into it. */
export const TABLE = { stakes: [1000, 5000, 25000], purse: 50000, refill: 600, cut: 0.05 };

const pick = (n, random) => Math.min(n - 1, Math.floor(random() * n));
/** A side card: { n: 1 to 6, kind: '+', '-' or '±' }. */
const sideCard = random => ({ n: 1 + pick(6, random), kind: '+-±'[pick(3, random)] });

function deck(random) {
  const out = [];
  for (let n = 1; n <= 10; n++) for (let i = 0; i < 4; i++) out.push(n);
  for (let i = out.length - 1; i > 0; i--) {
    const j = pick(i + 1, random);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A match. Side 0 is the player, side 1 the house. */
export function newMatch(random = Math.random) {
  const m = {
    random,
    sets: [0, 0],
    hands: [0, 1].map(() => Array.from({ length: 4 }, () => sideCard(random))),
    starter: pick(2, random),
    winner: null
  };
  newSet(m);
  return m;
}

/** Deals the next set; the sides take turns to start. */
export function newSet(m) {
  Object.assign(m, { deck: deck(m.random), table: [[], []], stood: [false, false], played: false, result: null, turn: m.starter });
  m.starter = 1 - m.starter;
  draw(m);
}

export const total = (m, side) => m.table[side].reduce((n, c) => n + c, 0);

function draw(m) {
  m.played = false;
  m.table[m.turn].push(m.deck.pop());
}

/** Plays side card i of the side whose turn it is; `minus` chooses for a ± card. False if it can't be. */
export function playCard(m, i, minus = false) {
  const card = m.hands[m.turn][i];
  if (m.result !== null || m.played || !card) return false;
  m.hands[m.turn].splice(i, 1);
  m.table[m.turn].push(card.kind === '-' || (card.kind === '±' && minus) ? -card.n : card.n);
  m.played = true;
  return true;
}

/** Ends the turn, standing or not. The set's result is then 0 or 1 (who won it) or -1 (a tie), or null while it goes on. */
export function endTurn(m, stand = false) {
  if (m.result !== null) return;
  const side = m.turn,
    n = total(m, side);
  if (n > TARGET) return finish(m, 1 - side);
  if (m.table[side].length >= FULL_TABLE) return finish(m, side);
  if (stand || n === TARGET) m.stood[side] = true;
  if (m.stood[0] && m.stood[1]) return finish(m, Math.sign(total(m, 1) - total(m, 0)));
  if (!m.stood[1 - side]) m.turn = 1 - side;
  draw(m);
}

function finish(m, won) {
  // (from the comparison of two standing sides: 1 the house, -1 the player, 0 a tie; a bust or a full table names the side)
  const both = m.stood[0] && m.stood[1];
  m.result = both ? (won === 0 ? -1 : won > 0 ? 1 : 0) : won;
  if (m.result < 0) return;
  if (++m.sets[m.result] >= SETS) m.winner = m.result;
}

/** What the house does with its turn: { card, minus, stand }, card -1 for none. */
export function houseMove(m) {
  const side = m.turn,
    now = total(m, side),
    foe = total(m, 1 - side),
    foeStood = m.stood[1 - side],
    good = n => n <= TARGET && (foeStood ? n > foe || (n === foe && n >= 18) : n >= 18),
    options = m.hands[side].flatMap((c, i) =>
      (c.kind === '±' ? [false, true] : [c.kind === '-']).map(minus => ({
        card: i,
        minus,
        n: now + (minus ? -c.n : c.n),
        dear: c.kind === '±'
      }))
    );
  if (good(now) && !(now < TARGET && foeStood && now === foe && options.some(o => o.n <= TARGET && o.n > foe)))
    return { card: -1, minus: false, stand: true };
  const best = options.filter(o => good(o.n) && (now > TARGET || foeStood || o.n >= 19)).sort((a, b) => b.n - a.n || a.dear - b.dear)[0];
  if (best) return { card: best.card, minus: best.minus, stand: true };
  if (now > TARGET) {
    const save = options.filter(o => o.n <= TARGET).sort((a, b) => a.dear - b.dear || b.n - a.n)[0];
    return save ? { card: save.card, minus: save.minus, stand: false } : { card: -1, minus: false, stand: false };
  }
  // 17 is as good as it gets without a card to save the next draw
  return { card: -1, minus: false, stand: !foeStood && now === 17 && !options.some(o => o.minus) };
}

// ---- the money ---------------------------------------------------------------------------------------------------------

/** The commander's account at the table (saved with them): { purse, at, won, lost, net }. */
export function account(state, now) {
  const a = (state.pazaak ||= { purse: TABLE.purse, at: now, won: 0, lost: 0, net: 0 });
  if (a.purse < TABLE.purse) a.purse = Math.min(TABLE.purse, a.purse + (Math.max(0, now - a.at) / TABLE.refill) * TABLE.purse);
  a.at = now;
  return a;
}

/** The most they can stake now: what they have, and what the house could pay. */
export const maxStake = (state, now) => Math.max(0, Math.floor(Math.min(state.credits || 0, account(state, now).purse)));

/** Puts a stake down. It is gone at once, so leaving the table loses it. False if they can't. */
export function stake(state, amount, now) {
  if (!(amount > 0) || amount > maxStake(state, now)) return false;
  const a = account(state, now);
  state.credits -= amount;
  a.purse += amount;
  a.net -= amount;
  a.lost++;
  return true;
}

/** Pays a won match: the stake back, and as much again less the house's cut. Returns the winnings. */
export function payOut(state, amount, now) {
  const a = account(state, now),
    won = Math.round(amount * (1 - TABLE.cut));
  state.credits += amount + won;
  a.purse = Math.max(0, a.purse - amount - won);
  a.net += amount + won;
  a.lost--;
  a.won++;
  return won;
}

/** What the officer's mess calls them. */
export function reputation(a) {
  if (!a.won && !a.lost) return 'New to the table';
  for (const [n, name] of [
    [-500000, 'Under quiet investigation'],
    [-100000, 'Has sold the ship’s silver'],
    [-25000, 'Owes money on three worlds'],
    [0, 'Good for morale'],
    [50000, 'Suspiciously lucky']
  ])
    if (a.net < n) return name;
  return 'Barred from most cantinas';
}
