import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderProfile } from '../../web/ui/profile-view.js';
import { playerLink } from '../../web/ui/player-link.js';

test('playerLink encodes the name in the href and shows it as text', () => {
  const html = playerLink('Sergey P');
  assert.match(html, /href="#player\/Sergey%20P"/);
  assert.match(html, />Sergey P<\/a>/);
  assert.match(html, /class="player-link"/);
});

test('playerLink adds an extra class when given', () => {
  assert.match(playerLink('Ann', 'pname'), /class="player-link pname"/);
});

const profile = {
  tournaments: 3,
  record: { wins: 6, draws: 1, losses: 2 },
  placements: { first: 2, second: 1, third: 0 },
  colours: { top: ['W', 'U'], pct: 60 },
  decks: [{ deck: 'Azorius Flash', colours: 'WU', tournaments: 2 }, { deck: 'Mono Red', colours: 'R', tournaments: 1 }],
  rivals: [{ name: 'Bob', losses: 3 }, { name: 'Cara', losses: 1 }],
  friends: [{ name: 'Bob', games: 5 }, { name: 'Dan', games: 2 }],
};

test('renders header, placements, decks, rivals and friends', () => {
  const html = renderProfile('Ann', profile);
  assert.match(html, /Ann/);
  assert.match(html, /3 tournaments/);
  assert.match(html, /6.1.2/); // 6-1-2 record
  assert.match(html, /Azorius Flash/);
  assert.match(html, /2 tournaments/);
  // deck colours render as mana pips after the deck name (W then U)
  const deckPos = html.indexOf('Azorius Flash');
  const wAfter = html.indexOf('icons/mana/W.svg', deckPos);
  const uAfter = html.indexOf('icons/mana/U.svg', deckPos);
  assert.ok(wAfter > deckPos && wAfter < uAfter);
  assert.match(html, /Bob/);
  assert.match(html, /3 losses/);
  assert.match(html, /5 games/);
  // placement counts present
  assert.match(html, />2</);
  assert.match(html, />1</);
  // most-played colours shown in the placements section with a whole-percent share
  assert.match(html, /class="placement fav-colours"/);
  assert.match(html, /60%/);
});

test('renders a season picker with Overall plus the player seasons', () => {
  const seasons = [{ key: '2026-2', label: 'Summer 2026' }, { key: '2026-1', label: 'Spring 2026' }];
  const html = renderProfile('Ann', profile, seasons, '2026-2');
  assert.match(html, /id="profile-season"/);
  assert.match(html, /<option value="all">Overall<\/option>/);
  assert.match(html, /<option value="2026-2" selected>Summer 2026<\/option>/);
  assert.match(html, /Spring 2026/);
});

test('no season picker when the player has no seasons', () => {
  assert.ok(!renderProfile('Ann', profile).includes('profile-season'));
});

test('shows empty states for decks and head-to-head', () => {
  const html = renderProfile('New', {
    tournaments: 1, record: { wins: 0, draws: 0, losses: 3 },
    placements: { first: 0, second: 0, third: 0 }, decks: [], rivals: [], friends: [],
  });
  assert.match(html, /No decks recorded/);
  assert.match(html, /No head-to-head data/);
});

test('unknown player (no tournaments) shows a friendly message', () => {
  const html = renderProfile('Ghost', {
    tournaments: 0, record: { wins: 0, draws: 0, losses: 0 },
    placements: { first: 0, second: 0, third: 0 }, decks: [], rivals: [], friends: [],
  });
  assert.match(html, /No data for this player/);
});

test('renderProfile omits the back link when showBack is false (embedded)', () => {
  const profile = {
    tournaments: 2, record: { wins: 3, draws: 0, losses: 1 },
    placements: { first: 1, second: 0, third: 0 }, colours: { top: [], pct: 0 },
    decks: [], rivals: [], friends: [],
  };
  const withBack = renderProfile('Ann', profile, [], 'all');
  const embedded = renderProfile('Ann', profile, [], 'all', { showBack: false });
  assert.ok(withBack.includes('class="back-link"'));
  assert.ok(!embedded.includes('class="back-link"'));
  assert.ok(embedded.includes('Placements')); // body still rendered
});

test('renders achievements as badges before placements when present', () => {
  const html = renderProfile('Ann', profile, [], 'all', {
    achievements: ['🏆Summer 2026', '🥈Spring 2026'],
  });
  assert.match(html, /class="profile-section">Achievements</);
  assert.match(html, /class="achievement">🏆Summer 2026</);
  assert.ok(html.indexOf('Achievements') < html.indexOf('Placements'));
  assert.ok(html.indexOf('🏆Summer 2026') < html.indexOf('Placements'));
});

test('omits the achievements section when there are none', () => {
  const html = renderProfile('Ann', profile);
  assert.ok(!html.includes('Achievements'));
});

test('shows the eloScore rating when given, and omits it otherwise', () => {
  assert.match(renderProfile('Ann', profile, [], 'all', { rating: 596 }), /Rating <strong>596<\/strong>/);
  assert.doesNotMatch(renderProfile('Ann', profile), /profile-rating/);
});

const history = [
  { tournamentId: '2', tournament: '2026-08-08', date: '2026-08-08', round: 2, opponent: 'Bob',
    gamesWon: 2, opponentGamesWon: 1, multiplier: 1.42, before: 500, change: 96, after: 596 },
  { tournamentId: '2', tournament: '2026-08-08', date: '2026-08-08', round: 1, opponent: 'Cara',
    gamesWon: 0, opponentGamesWon: 2, multiplier: 1, before: 525, change: -25, after: 500 },
  { tournamentId: '1', tournament: 'Store Champs', date: '2026-08-01', round: 1, opponent: 'Dan',
    gamesWon: 2, opponentGamesWon: 1, multiplier: 1, before: 450, change: 75, after: 525 },
];

test('rating "?" button toggles a hidden history panel', () => {
  const html = renderProfile('Ann', profile, [], 'all', { rating: 596, ratingHistory: history });
  assert.match(html, /class="why rating-why"[^>]*aria-controls="rating-history"/);
  assert.match(html, /<div id="rating-history" class="rating-history" hidden>/);
  assert.doesNotMatch(renderProfile('Ann', profile, [], 'all', { rating: 500 }), /rating-why/);
});

test('rating history groups by tournament with net change and per-round rows', async () => {
  const { renderRatingHistory } = await import('../../web/ui/profile-view.js');
  const html = renderRatingHistory(history);
  assert.match(html, /<span>2026-08-08<\/span><span>\+71<\/span>/);
  assert.match(html, /Store Champs · 2026-08-01/);
  assert.match(html, /×1\.42/);
  assert.match(html, /×1\.0/);
  assert.match(html, /class="rh-change down">−25</);
  assert.match(html, /2–1/);
  assert.ok(html.indexOf('Bob') < html.indexOf('Dan'), 'newest first');
});

test('no deck rename pen unless editDecks is set', () => {
  assert.doesNotMatch(renderProfile('Ann', profile), /deck-edit/);
});

test('editDecks adds a pen after each deck carrying its stored name', () => {
  const html = renderProfile('Ann', profile, [], 'all', { editDecks: true });
  const pens = html.match(/class="deck-edit"/g) || [];
  assert.equal(pens.length, 2);
  assert.match(html, /data-deck="Azorius Flash"/);
  assert.match(html, /aria-label="Rename deck Mono Red"/);
  // pen comes after the deck name
  assert.ok(html.indexOf('data-deck="Mono Red"') > html.indexOf('>Mono Red'));
});

test('deck names are escaped in the list and the pen attribute', () => {
  const evil = { ...profile, decks: [{ deck: '"><img src=x>', colours: null, tournaments: 1 }] };
  const html = renderProfile('Ann', evil, [], 'all', { editDecks: true });
  assert.doesNotMatch(html, /<img src=x>/);
  assert.match(html, /data-deck="&quot;&gt;&lt;img src=x&gt;"/);
});

test('renderDeckRenameForm prefills the displayed name and caps its length', async () => {
  const { renderDeckRenameForm } = await import('../../web/ui/profile-view.js');
  const html = renderDeckRenameForm('mono red');
  assert.match(html, /id="deck-rename-input"[^>]*maxlength="60"/);
  assert.match(html, /value="Mono Red"/);
  assert.match(html, /id="deck-rename-save"/);
  assert.match(html, /id="deck-rename-cancel"/);
});
