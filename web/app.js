import { seasonKey, seasonLabel, tournamentsForSeason } from './lib/season.js';
import { seasonLeaderboard, seasonLeaderboardBefore } from './lib/leaderboard.js';
import { renderLeaderboard, renderBreakdown, sortLeaderboard, computeMovements, eloBefore } from './ui/leaderboard-view.js';
import { renderTournament } from './ui/tournament-view.js';
import { renderRules } from './ui/rules.js';
import { renderLeagueRules } from './ui/league-rules.js';
import { renderDeckRenameForm, renderProfile, renderRatingHistory } from './ui/profile-view.js';
import { playerProfile, attendedDates } from './lib/player-stats.js';
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { loadSiteData } from './lib/supabase-data.js';
import { associatedName } from './lib/association.js';
import { renderAuthControl } from './ui/auth-control.js';
import { renderAccount } from './ui/account-view.js';
import { currentUser, onUserChange, signInWithProvider, signOut, associatedPlayerKey } from './lib/auth.js';
import { cleanDeckName, isWithinDays, normalizeColours } from './lib/deck.js';
import { renameDeck, saveDeck } from './lib/deck-edit.js';
import { sanitizeNotes } from './lib/notes.js';
import { loadNotes, saveNotes } from './lib/notes-data.js';
import { PWA_TOAST_SEEN_KEY, mobilePlatform, shouldShowPwaToast, renderPwaToast } from './ui/pwa-toast.js';
import { renderBoosters, renderBoostersStatus, renderBuyConfirm, renderTopUpForm } from './ui/boosters-view.js';
import { loadBoosterTransactions, loadPlayerBoosterHistory } from './lib/booster-data.js';
import { addBoosters, buyProduct } from './lib/booster-actions.js';
import { MONDAY_BOOSTERS_DEFAULT, clampMondayBoosters, loadMondayBoosters, saveMondayBoosters } from './lib/monday-boosters.js';
import { PRODUCTS, boosterTarget } from './lib/boosters.js';

const state = {
  tournaments: [], achievements: new Map(), ratings: new Map(), ratingHistory: new Map(), players: [], user: null, associatedName: null,
  notes: '', renderLeaderboard: null, showAccount: null, renderTournamentView: null,
  boosters: [], playerKey: null, playerKeys: new Map(), refreshProfile: null,
  mondayBoosters: MONDAY_BOOSTERS_DEFAULT,
};

const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const redirectTo = () => location.origin + location.pathname;

async function refreshViewer() {
  state.user = await currentUser(client);
  const key = state.user ? await associatedPlayerKey(client) : null;
  state.playerKey = key;
  state.associatedName = associatedName(key ? { player_key: key } : null, state.players);
  state.boosters = (state.user && state.associatedName) ? await loadBoosterTransactions(client) : [];
  state.mondayBoosters = (state.user && state.associatedName)
    ? await loadMondayBoosters(client) : MONDAY_BOOSTERS_DEFAULT;
  state.notes = state.user ? await loadNotes(client) : '';
  document.getElementById('auth-control').innerHTML = renderAuthControl(state.user);
}

async function boot() {
  try {
    const data = await loadSiteData(client);
    state.tournaments = data.tournaments;
    state.players = data.players;
    state.playerKeys = data.playerKeys;
    state.achievements = data.achievements;
    state.ratings = data.ratings;
    state.ratingHistory = data.ratingHistory;
  } catch {
    const message = '<div class="empty">Couldn\'t load data.</div>';
    document.getElementById('lb-body').innerHTML = message;
    document.getElementById('td-body').innerHTML = message;
    return;
  }

  await refreshViewer();
  setupTabs();
  setupLeaderboard();
  setupTournaments();
  setupRules();
  document.getElementById('rules-view').innerHTML = renderLeagueRules();

  onUserChange(client, async () => {
    const viewerBefore = state.playerKey;
    await refreshViewer();
    if (state.playerKey !== viewerBefore && state.refreshProfile) state.refreshProfile();
    if (state.renderLeaderboard) state.renderLeaderboard();
    if (state.renderTournamentView) state.renderTournamentView();
    if (location.hash === '#account' && state.showAccount) state.showAccount();
  });
}

// Minimal modal: an overlay appended to <body>. `wire(overlay, close)` binds the
// dialog's buttons; the overlay closes on a backdrop click. No existing pattern to
// reuse, so this stays small and local.
function openBoosterModal(innerHtml, wire) {
  const overlay = document.createElement('div');
  overlay.className = 'booster-overlay';
  overlay.innerHTML = innerHtml;
  const close = () => overlay.remove();
  overlay.addEventListener('click', event => {
    if (event.target === overlay) close();
  });
  document.body.appendChild(overlay);
  wire(overlay, close);
}

// Re-read tournaments and derived data after a write that changes them.
async function reloadSiteData() {
  const data = await loadSiteData(client);
  state.tournaments = data.tournaments;
  state.players = data.players;
  state.playerKeys = data.playerKeys;
  state.achievements = data.achievements;
  state.ratings = data.ratings;
  state.ratingHistory = data.ratingHistory;
}

const SUMMER_2026 = '2026-2';

function setupRules() {
  const btn = document.getElementById('rules-btn');
  const modal = document.getElementById('rules-modal');
  const seasonSelect = document.getElementById('q-sel');
  document.getElementById('rules-content').innerHTML = renderRules();
  const open = () => { modal.hidden = false; };
  const close = () => { modal.hidden = true; };
  // The rules are Summer-2026 specific, so only show the button for that season.
  const syncVisibility = () => {
    const isSummer = seasonSelect.value === SUMMER_2026;
    btn.hidden = !isSummer;
    if (!isSummer) close();
  };
  btn.addEventListener('click', open);
  modal.addEventListener('click', event => {
    if (event.target === modal || event.target.closest('[data-close]')) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
  });
  seasonSelect.addEventListener('change', syncVisibility);
  syncVisibility();
}

function setupTabs() {
  const tabs = [
    { btn: 'tab-lb', view: 'view-lb' },
    { btn: 'tab-td', view: 'view-td' },
    { btn: 'tab-rules', view: 'view-rules' },
  ].map(t => ({ btn: document.getElementById(t.btn), view: document.getElementById(t.view) }));
  const profileView = document.getElementById('view-profile');
  const accountView = document.getElementById('view-account');
  let active = tabs[0];
  let profileName = null;
  // Another player's ledger for the open profile: { key, rows, failed } | null.
  let viewed = null;

  function showActiveTab() {
    profileView.hidden = true;
    accountView.hidden = true;
    for (const t of tabs) {
      const on = t === active;
      t.view.hidden = !on;
      t.btn.setAttribute('aria-selected', String(on));
    }
  }
  function seasonsForPlayer(name) {
    const byKey = new Map();
    for (const date of attendedDates(state.tournaments, name)) byKey.set(seasonKey(date), seasonLabel(date));
    return [...byKey.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([key, label]) => ({ key, label }));
  }
  function boostersFor(name) {
    const { mode } = boosterTarget(name, state);
    if (mode === 'own') return renderBoosters(state.boosters, { mondayBoosters: state.mondayBoosters });
    if (mode === 'none' || !viewed) return '';
    if (viewed.failed) return renderBoostersStatus("Couldn't load boosters.");
    if (!viewed.rows) return renderBoostersStatus('Loading boosters…');
    return renderBoosters(viewed.rows, { readOnly: true });
  }
  // Fetched afresh each time a profile opens. `viewed` is set before the first
  // await, so the caller can render the loading state straight away.
  async function loadViewedBoosters(name) {
    const { mode, key } = boosterTarget(name, state);
    const request = mode === 'other' ? { key, rows: null, failed: false } : null;
    viewed = request;
    if (!request) return;
    try {
      request.rows = await loadPlayerBoosterHistory(client, key);
    } catch {
      request.failed = true;
    }
    if (viewed !== request) return; // another profile or viewer since
    // Swap just this section, leaving the rest of the profile as the user has it.
    const section = profileView.querySelector('.boosters');
    if (section) section.outerHTML = boostersFor(name);
  }
  function renderProfileFor(name, season) {
    const tournaments = season === 'all'
      ? state.tournaments
      : state.tournaments.filter(t => seasonKey(t.date) === season);
    profileView.innerHTML = renderProfile(
      name, playerProfile(tournaments, name), seasonsForPlayer(name), season,
      { achievements: state.achievements.get(name) ?? [], rating: state.ratings.get(name) ?? null,
        ratingHistory: state.ratingHistory.get(name) ?? [],
        boostersHtml: boostersFor(name),
        editDecks: Boolean(state.user) && name === state.associatedName },
    );
  }
  function showProfile(name) {
    profileName = name;
    for (const t of tabs) t.view.hidden = true;
    accountView.hidden = true;
    loadViewedBoosters(name);
    renderProfileFor(name, 'all');
    profileView.hidden = false;
    window.scrollTo(0, 0);
  }
  // The linked player's profile for the embedded Account view (season filtered).
  function linkedFor(season) {
    const name = state.associatedName;
    if (!name) return null;
    const tournaments = season === 'all'
      ? state.tournaments
      : state.tournaments.filter(t => seasonKey(t.date) === season);
    return {
      name, profile: playerProfile(tournaments, name),
      seasons: seasonsForPlayer(name), selectedSeason: season,
      achievements: state.achievements.get(name) ?? [],
      rating: state.ratings.get(name) ?? null,
      ratingHistory: state.ratingHistory.get(name) ?? [],
      boostersHtml: renderBoosters(state.boosters, { mondayBoosters: state.mondayBoosters }),
      notes: state.notes,
    };
  }
  function showAccount() {
    for (const t of tabs) t.view.hidden = true;
    profileView.hidden = true;
    accountView.innerHTML = renderAccount(state.user, linkedFor('all'));
    accountView.hidden = false;
    window.scrollTo(0, 0);
  }
  state.showAccount = showAccount;
  // The viewer changed: what an open profile may show changed with them.
  state.refreshProfile = () => {
    if (profileView.hidden || !profileName) return;
    const season = profileView.querySelector('#profile-season')?.value ?? 'all';
    loadViewedBoosters(profileName);
    renderProfileFor(profileName, season);
  };
  // The profile's "?" next to the rating toggles its eloScore history.
  for (const view of [profileView, accountView]) {
    view.addEventListener('click', event => {
      const btn = event.target.closest('.rating-why');
      if (!btn) return;
      const panel = view.querySelector('#rating-history');
      panel.hidden = !panel.hidden;
      btn.setAttribute('aria-expanded', String(!panel.hidden));
    });
  }
  // Pen next to each of the viewer's own decks: rename it in a popup. The
  // rename-deck Edge Function re-checks ownership and validates the name.
  function openDeckRename(view, deck) {
    openBoosterModal(renderDeckRenameForm(deck), (overlay, close) => {
      const input = overlay.querySelector('#deck-rename-input');
      const status = overlay.querySelector('#deck-rename-status');
      const save = overlay.querySelector('#deck-rename-save');
      const onKey = event => { if (event.key === 'Escape') done(); };
      const done = () => { document.removeEventListener('keydown', onKey); close(); };
      document.addEventListener('keydown', onKey);
      overlay.addEventListener('click', event => { if (event.target === overlay) done(); });
      overlay.querySelector('#deck-rename-cancel').addEventListener('click', done);
      const submit = async () => {
        const newName = cleanDeckName(input.value);
        if (!newName) {
          status.textContent = 'Enter a name up to 60 characters, without < or >.';
          return;
        }
        status.textContent = 'Saving…';
        save.disabled = true;
        try {
          await renameDeck(client, { oldName: deck, newName });
          await reloadSiteData();
          rerenderBoosterHost(view);
          if (state.renderLeaderboard) state.renderLeaderboard();
          if (state.renderTournamentView) state.renderTournamentView();
          done();
        } catch {
          status.textContent = "Couldn't save. Try again.";
          save.disabled = false;
        }
      };
      save.addEventListener('click', submit);
      input.addEventListener('keydown', event => { if (event.key === 'Enter') submit(); });
      input.focus();
      input.select();
    });
  }
  for (const view of [profileView, accountView]) {
    view.addEventListener('click', event => {
      const pen = event.target.closest('.deck-edit');
      if (pen && state.user && state.associatedName) openDeckRename(view, pen.dataset.deck);
    });
  }
  accountView.addEventListener('change', event => {
    if (event.target.id === 'profile-season' && state.associatedName) {
      accountView.innerHTML = renderAccount(state.user, linkedFor(event.target.value));
    }
  });
  accountView.addEventListener('click', async event => {
    const provider = event.target.closest('[data-provider]');
    if (provider) signInWithProvider(client, provider.dataset.provider, redirectTo());
    if (event.target.closest('#signout-btn')) signOut(client);
    const saveNotesBtn = event.target.closest('#notes-save');
    if (saveNotesBtn && state.user) {
      const ta = accountView.querySelector('#notes-text');
      const status = accountView.querySelector('#notes-status');
      const text = sanitizeNotes(ta.value);
      status.textContent = 'Saving…';
      saveNotesBtn.disabled = true;
      try {
        await saveNotes(client, state.user.id, text);
        state.notes = text;
        status.textContent = 'Saved';
      } catch {
        status.textContent = "Couldn't save. Try again.";
      }
      saveNotesBtn.disabled = false;
    }
  });
  profileView.addEventListener('change', event => {
    if (event.target.id === 'profile-season' && profileName) {
      renderProfileFor(profileName, event.target.value);
    }
  });
  // Booster interactions (profiles + Account embed). Delegated from the
  // persistent container so handlers survive each re-render. Another player's
  // section renders only the history toggle, and writes always use the viewer's
  // own key (state.playerKey).
  function rerenderBoosterHost(view) {
    const season = view.querySelector('#profile-season')?.value ?? 'all';
    if (view === profileView && profileName) renderProfileFor(profileName, season);
    else if (view === accountView) accountView.innerHTML = renderAccount(state.user, linkedFor(season));
  }
  async function reloadBoosters(view) {
    state.boosters = await loadBoosterTransactions(client);
    rerenderBoosterHost(view);
  }
  function wireBoosters(view) {
    view.addEventListener('click', async event => {
      const tile = event.target.closest('.booster-buy');
      if (tile && !tile.disabled) {
        const product = PRODUCTS.find(p => p.id === tile.dataset.product);
        if (!product) return;
        openBoosterModal(renderBuyConfirm(product), (overlay, close) => {
          overlay.querySelector('#buy-cancel')?.addEventListener('click', close);
          overlay.querySelector('#buy-confirm')?.addEventListener('click', async confirmEvent => {
            const id = confirmEvent.currentTarget.dataset.product;
            confirmEvent.currentTarget.disabled = true;
            try {
              await buyProduct(client, state.playerKey, id);
              await reloadBoosters(view);
              close();
            } catch {
              confirmEvent.currentTarget.disabled = false;
            }
          });
        });
        return;
      }
      if (event.target.closest('#booster-add')) {
        openBoosterModal(renderTopUpForm(), (overlay, close) => {
          overlay.querySelector('#topup-cancel')?.addEventListener('click', close);
          overlay.querySelector('#topup-confirm')?.addEventListener('click', async confirmEvent => {
            const amount = Math.floor(Number(overlay.querySelector('#topup-amount')?.value));
            const reason = (overlay.querySelector('#topup-reason')?.value ?? '').trim();
            if (!(amount >= 1) || !reason) return;
            confirmEvent.currentTarget.disabled = true;
            try {
              await addBoosters(client, state.playerKey, amount, reason);
              await reloadBoosters(view);
              close();
            } catch {
              confirmEvent.currentTarget.disabled = false;
            }
          });
        });
        return;
      }
      if (event.target.closest('#booster-history-toggle')) {
        const history = view.querySelector('#booster-history');
        if (history) history.hidden = !history.hidden;
      }
    });
    // Live number while dragging the "boosters each Monday" slider.
    view.addEventListener('input', event => {
      if (event.target.id !== 'monday-boosters') return;
      const out = view.querySelector('#monday-boosters-value');
      if (out) out.textContent = String(clampMondayBoosters(event.target.value));
    });
    // Persist on release; revert the control if the write fails.
    view.addEventListener('change', async event => {
      if (event.target.id !== 'monday-boosters') return;
      const value = clampMondayBoosters(event.target.value);
      const previous = state.mondayBoosters;
      if (value === previous) return;
      state.mondayBoosters = value;
      try {
        await saveMondayBoosters(client, state.user.id, value);
      } catch {
        state.mondayBoosters = previous;
        event.target.value = String(previous);
        const out = view.querySelector('#monday-boosters-value');
        if (out) out.textContent = String(previous);
      }
    });
  }
  wireBoosters(profileView);
  wireBoosters(accountView);
  function route() {
    const match = location.hash.match(/^#player\/(.+)$/);
    if (match) showProfile(decodeURIComponent(match[1]));
    else if (location.hash === '#account') showAccount();
    else showActiveTab();
  }
  for (const t of tabs) {
    t.btn.addEventListener('click', () => {
      active = t;
      // Leaving a profile/account: clearing the hash re-routes to the active tab.
      if (location.hash.startsWith('#player/') || location.hash === '#account') location.hash = '';
      else showActiveTab();
    });
  }
  window.addEventListener('hashchange', route);
  route();
}

function setupLeaderboard() {
  const select = document.getElementById('q-sel');
  const body = document.getElementById('lb-body');
  const pop = document.getElementById('breakdown-popover');
  let currentRows = [];
  const sort = { col: 'points', dir: 'desc' };
  // Winter 2027 (season key 2027-0) ranks by eloScore instead of total Points.
  const WINTER_2027 = '2027-0';
  let lastVariant = null;

  const byKey = new Map();
  for (const t of state.tournaments) byKey.set(seasonKey(t.date), seasonLabel(t.date));
  const keys = [...byKey.keys()].sort().reverse();
  select.innerHTML = keys
    .map(k => `<option value="${k}">${byKey.get(k)}</option>`)
    .join('');

  function hidePopover() {
    pop.hidden = true;
    delete pop.dataset.index;
    delete pop.dataset.kind;
    pop.classList.remove('wide');
  }

  function render() {
    const key = select.value;
    const variant = key === WINTER_2027 ? 'elo' : 'points';
    // Switching between an elo season and a points season resets to that
    // variant's default sort; within a season the user's chosen sort persists.
    if (variant !== lastVariant) {
      sort.col = variant === 'elo' ? 'elo' : 'points';
      sort.dir = 'desc';
      lastVariant = variant;
    }
    const inSeason = state.tournaments.filter(t => seasonKey(t.date) === key);
    const latestDate = inSeason.reduce((m, t) => (t.date > m ? t.date : m), '');
    const withElo = row => ({
      ...row,
      elo: state.ratings.get(row.name) ?? null,
      hasHistory: (state.ratingHistory.get(row.name)?.length ?? 0) > 0,
    });
    const withEloBefore = row => ({
      ...row,
      elo: eloBefore(state.ratings.get(row.name) ?? null, state.ratingHistory.get(row.name), latestDate),
    });

    currentRows = sortLeaderboard(seasonLeaderboard(state.tournaments, key).map(withElo), sort);
    const before = seasonLeaderboardBefore(state.tournaments, key);
    const previousRows = sortLeaderboard(before.rows.map(withEloBefore), sort);
    const moves = computeMovements(currentRows, previousRows, before.hasPrevious);
    document.getElementById('q-meta').textContent =
      `${inSeason.length} tournaments · ${currentRows.length} players`;
    body.innerHTML = renderLeaderboard(currentRows, sort, moves, state.associatedName, { variant });
    hidePopover();
  }

  body.addEventListener('click', event => {
    const sortBtn = event.target.closest('.sort');
    if (sortBtn) {
      const col = sortBtn.dataset.sort;
      if (sort.col === col) sort.dir = sort.dir === 'desc' ? 'asc' : 'desc';
      else { sort.col = col; sort.dir = 'desc'; }
      render();
      return;
    }
    const btn = event.target.closest('.why');
    if (!btn) return;
    event.stopPropagation();
    // Two kinds of "?" can share a row on the elo board: the eloScore one opens
    // the rating history (same panel as the profile), the other the points
    // breakdown. Track the kind so clicking the other one re-opens, not closes.
    const kind = btn.classList.contains('elo-why') ? 'elo' : 'points';
    if (!pop.hidden && pop.dataset.index === btn.dataset.index && pop.dataset.kind === kind) {
      hidePopover();
      return;
    }
    const row = currentRows[Number(btn.dataset.index)];
    pop.innerHTML = kind === 'elo'
      ? renderRatingHistory(state.ratingHistory.get(row.name) ?? [])
      : renderBreakdown(row);
    pop.dataset.index = btn.dataset.index;
    pop.dataset.kind = kind;
    pop.classList.toggle('wide', kind === 'elo');
    pop.hidden = false;
    const rect = btn.getBoundingClientRect();
    pop.style.top = `${window.scrollY + rect.bottom + 6}px`;
    let left = window.scrollX + rect.left;
    const maxLeft = window.scrollX + document.documentElement.clientWidth - pop.offsetWidth - 8;
    if (left > maxLeft) left = Math.max(8, maxLeft);
    pop.style.left = `${left}px`;
  });

  document.addEventListener('click', event => {
    if (pop.hidden) return;
    if (pop.contains(event.target) || event.target.closest('.why')) return;
    hidePopover();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') hidePopover();
  });

  select.addEventListener('change', render);
  state.renderLeaderboard = render;
  render();
}

function setupTournaments() {
  const seasonSelect = document.getElementById('td-season');
  const select = document.getElementById('t-sel');

  const byKey = new Map();
  for (const t of state.tournaments) byKey.set(seasonKey(t.date), seasonLabel(t.date));
  const keys = [...byKey.keys()].sort().reverse();
  seasonSelect.innerHTML = keys
    .map(k => `<option value="${k}">${byKey.get(k)}</option>`)
    .join('');

  function populateTournaments() {
    const list = tournamentsForSeason(state.tournaments, seasonSelect.value);
    select.innerHTML = list
      .map(t => `<option value="${t.id}">${t.date} — ${t.name}</option>`)
      .join('');
  }
  const body = document.getElementById('td-body');

  function viewerFor(tournament) {
    if (!state.user || !state.associatedName) return null;
    return {
      name: state.associatedName,
      editable: isWithinDays(tournament.date, new Date(), 7),
    };
  }
  function render() {
    const tournament = state.tournaments.find(t => t.id === select.value);
    body.innerHTML = tournament
      ? renderTournament(tournament, viewerFor(tournament))
      : '<div class="empty">No tournaments this season.</div>';
  }

  body.addEventListener('click', async event => {
    const pip = event.target.closest('.pip-toggle');
    if (pip) {
      const on = pip.classList.toggle('selected');
      pip.setAttribute('aria-pressed', String(on));
      return;
    }
    if (!event.target.closest('#deck-save')) return;
    const tournament = state.tournaments.find(t => t.id === select.value);
    if (!tournament) return;
    const colours = normalizeColours(
      [...body.querySelectorAll('.pip-toggle.selected')].map(p => p.dataset.pip),
    );
    const deckName = body.querySelector('#deck-name').value;
    const status = body.querySelector('#deck-status');
    const saveBtn = body.querySelector('#deck-save');
    status.textContent = 'Saving…';
    saveBtn.disabled = true;
    try {
      await saveDeck(client, { tournamentId: tournament.id, deckName, deckColours: colours });
      await reloadSiteData();
      render();
      if (state.renderLeaderboard) state.renderLeaderboard();
    } catch {
      status.textContent = "Couldn't save. Try again.";
      saveBtn.disabled = false;
    }
  });

  seasonSelect.addEventListener('change', () => { populateTournaments(); render(); });
  select.addEventListener('change', render);
  populateTournaments();
  state.renderTournamentView = render;
  render();
}

// First visit on a phone: suggest saving the site to the home screen (PWA).
// Shown once; storage access is guarded so private modes just skip the memory.
function setupPwaToast() {
  const toast = document.getElementById('pwa-toast');
  const platform = mobilePlatform(navigator.userAgent, navigator.maxTouchPoints);
  const standalone = window.matchMedia('(display-mode: standalone)').matches
    || navigator.standalone === true;
  let seen = false;
  try { seen = localStorage.getItem(PWA_TOAST_SEEN_KEY) === '1'; } catch { /* no storage */ }
  if (!shouldShowPwaToast({ platform, standalone, seen })) return;

  let installPrompt = null;
  const render = () => {
    toast.innerHTML = renderPwaToast(platform, { canInstall: Boolean(installPrompt) });
  };
  const close = () => { toast.hidden = true; };
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    if (!toast.hidden) render();
  });
  window.addEventListener('appinstalled', close);
  toast.addEventListener('click', async event => {
    if (event.target.closest('[data-pwa-dismiss]')) close();
    if (event.target.closest('[data-pwa-install]') && installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      close();
    }
  });

  render();
  toast.hidden = false;
  try { localStorage.setItem(PWA_TOAST_SEEN_KEY, '1'); } catch { /* no storage */ }
}

setupPwaToast();
boot();
