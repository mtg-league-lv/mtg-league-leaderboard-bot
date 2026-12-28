import { playerLink } from './player-link.js';

function initials(name) {
  return name
    .split(/\s+/)
    .map(word => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

const SORT_VALUE = {
  events: row => row.events,
  points: row => row.points,
  ppe: row => (row.events ? row.points / row.events : 0),
  elo: row => (row.elo ?? -Infinity),
};

export function sortLeaderboard(rows, { col, dir }) {
  const value = SORT_VALUE[col] || SORT_VALUE.points;
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const primary = sign * (value(a) - value(b));
    if (primary) return primary;
    // Default elo ordering is "eloScore then Pts/Event".
    if (col === 'elo') {
      const tie = sign * (SORT_VALUE.ppe(a) - SORT_VALUE.ppe(b));
      if (tie) return tie;
    }
    return a.name.localeCompare(b.name);
  });
}

function perEvent(row) {
  return (row.events ? row.points / row.events : 0).toFixed(1);
}

// The eloScore a player had before the season's latest tournament: their
// current rating minus the rating changes dated on that latest day. Used to
// order the "before" board for the movement (±) arrows. `historyEntries` is a
// player's rating-history array ({ date, change, ... }) or undefined.
export function eloBefore(currentElo, historyEntries, latestDate) {
  if (currentElo == null) return null;
  const delta = (historyEntries || [])
    .filter(e => e.date === latestDate)
    .reduce((sum, e) => sum + e.change, 0);
  return currentElo - delta;
}

// Position change of each current row versus the previous (pre-latest-tournament)
// board, both already sorted by the active sort. Returns name -> descriptor.
export function computeMovements(currentSorted, previousSorted, hasPrevious) {
  const moves = new Map();
  if (!hasPrevious) return moves;
  const prevPos = new Map();
  previousSorted.forEach((row, i) => prevPos.set(row.name, i + 1));
  currentSorted.forEach((row, i) => {
    if (!prevPos.has(row.name)) {
      moves.set(row.name, { type: 'new', by: 0 });
      return;
    }
    const delta = prevPos.get(row.name) - (i + 1);
    const type = delta > 0 ? 'up' : delta < 0 ? 'down' : 'same';
    moves.set(row.name, { type, by: Math.abs(delta) });
  });
  return moves;
}

function moveCell(move) {
  if (!move || move.type === 'same') return '<div class="num move"></div>';
  if (move.type === 'new') return '<div class="num move new">NEW</div>';
  const arrow = move.type === 'up' ? '▲' : '▼';
  return `<div class="num move ${move.type}">${arrow} <b>${move.by}</b></div>`;
}

function sortHead(col, label, short, sort) {
  const active = sort.col === col;
  const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  const arrow = active ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
  return (
    `<button type="button" class="num sort${active ? ' active' : ''}" ` +
    `data-sort="${col}" aria-sort="${ariaSort}">` +
    `<span class="hd-full">${label}</span><span class="hd-short">${short}</span>${arrow}</button>`
  );
}

export function renderLeaderboard(
  rows,
  sort = { col: 'points', dir: 'desc' },
  moves = new Map(),
  highlightName = null,
  { variant = 'points' } = {},
) {
  if (rows.length === 0) {
    return '<div class="empty">No results for this season.</div>';
  }
  const elo = variant === 'elo';
  const medal = ['#BA7517', '#888780', '#993C1D'];
  const metricHead = elo
    ? sortHead('elo', 'eloScore', 'Elo', sort)
    : sortHead('points', 'Points', 'Pts', sort);
  const head =
    '<div class="row head"><div>#</div><div>Player</div>' +
    sortHead('events', 'Events', 'Ev', sort) +
    metricHead +
    sortHead('ppe', 'Pts/Event', 'P/E', sort) +
    '<div class="num" title="Change">±</div>' +
    '</div>';
  const body = rows
    .map((row, index) => {
      const rank = index + 1;
      const color = medal[index] || 'var(--muted)';
      const rowClass = row.name === highlightName ? 'row me' : 'row';
      // The "?" opens the points breakdown. On the elo board there is no Points
      // column, so it rides on the Pts/Event cell instead.
      const why = `<button class="why" data-index="${index}" aria-label="Points breakdown for ${row.name}">?</button>`;
      // On the elo board, a second "?" right after the eloScore opens that
      // player's rating history — the same panel as the profile. Shown only
      // when the player has any rating history to show.
      const eloWhy = elo && row.hasHistory
        ? `<button class="why elo-why" data-index="${index}" aria-label="eloScore history for ${row.name}">?</button>`
        : '';
      const metricCell = elo
        ? `<div class="num strong">${row.elo ?? '–'}${eloWhy}</div>`
        : `<div class="num strong">${row.points}${why}</div>`;
      const ppeCell = elo
        ? `<div class="num">${perEvent(row)}${why}</div>`
        : `<div class="num">${perEvent(row)}</div>`;
      return (
        `<div class="${rowClass}">` +
        `<div class="rank" style="color:${color}">${rank}</div>` +
        `<div class="player"><span class="avatar">${initials(row.name)}</span>${playerLink(row.name, 'pname')}</div>` +
        `<div class="num">${row.events}</div>` +
        metricCell +
        ppeCell +
        moveCell(moves.get(row.name)) +
        `</div>`
      );
    })
    .join('');
  return head + body;
}

export function renderBreakdown(row) {
  const sections = row.breakdown
    .map(t => {
      const items = t.items
        .map(it => `<div class="bd-item"><span>${it.label}</span><span>+${it.points}</span></div>`)
        .join('');
      return (
        `<div class="bd-tournament">${t.tournament} · ${t.date}</div>` +
        items +
        `<div class="bd-subtotal"><span>subtotal</span><span>${t.subtotal}</span></div>`
      );
    })
    .join('');
  return (
    `<div class="bd-head">${row.name} — ${row.points} pts</div>` +
    `<div class="bd-body">${sections}` +
    `<div class="bd-total"><span>Total</span><span>${row.points}</span></div></div>`
  );
}
