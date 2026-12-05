import { affordability, balanceOf, PRODUCTS } from '../lib/boosters.js';

const BALANCE_ICON = 'icons/boosters/booster.png';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function signed(n) {
  return n < 0 ? `−${Math.abs(n)}` : `+${n}`;
}

function rowLabel(t) {
  if (t.kind === 'attendance') return 'Attended';
  if (t.kind === 'topup') return `Top up: ${t.reason ?? ''}`;
  if (t.kind === 'purchase') {
    const p = PRODUCTS.find(x => x.id === t.product);
    return `Bought ${p ? p.label : t.product ?? ''}`;
  }
  return t.kind ?? '';
}

// Transaction date as YYYY-MM-DD (UTC); empty if missing or unparseable.
function rowDate(t) {
  const d = new Date(t.created_at);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function tileHtml(p) {
  const cls = p.affordable ? 'booster-buy' : 'booster-buy disabled';
  const dis = p.affordable ? '' : ' disabled aria-disabled="true"';
  const count = p.affordable ? `<span class="booster-count">×${p.count}</span>` : '';
  const fill = Math.round((p.progress ?? (p.affordable ? 1 : 0)) * 100);
  // Two stacked copies of the icon: a greyed base, and a full-colour layer
  // clipped to the bottom `--fill` share (progress toward the cost).
  const icon =
    `<span class="booster-icon" style="--fill:${fill}%">` +
    `<img class="booster-icon-base" src="${esc(p.icon)}" alt="" />` +
    `<img class="booster-icon-fill" src="${esc(p.icon)}" alt="" /></span>`;
  return `<button type="button" class="${cls}" data-product="${esc(p.id)}"${dis}>` +
    icon +
    `<span class="booster-label">${esc(p.label)}</span>` +
    `<span class="booster-price">${p.cost} LB</span>${count}</button>`;
}

const HISTORY_TOGGLE =
  '<button type="button" id="booster-history-toggle" class="booster-history-toggle">Transaction history</button>';

function section(inner) {
  return `<section class="boosters">${inner}</section>`;
}

// Stand-in while another player's ledger is loading, or if it can't be read.
export function renderBoostersStatus(message) {
  return section(`<div class="profile-empty">${esc(message)}</div>`);
}

// Booster section. `transactions` is ordered newest-first (rendered as given).
// `readOnly` is another player's section: balance and history, no spend or add.
export function renderBoosters(transactions, { readOnly = false } = {}) {
  const balance = balanceOf(transactions);
  const rows = transactions.map(t =>
    `<li class="booster-row"><span class="booster-row-date">${esc(rowDate(t))}</span>` +
    `<span class="booster-row-label">${esc(rowLabel(t))}</span>` +
    `<span class="booster-row-delta">${signed(t.delta)}</span></li>`).join('');
  const controls = readOnly ? '' :
    `<div class="booster-products">${affordability(balance).map(tileHtml).join('')}</div>` +
    '<button type="button" id="booster-add" class="booster-add">Add League Booster</button>';
  const empty = readOnly && !rows ? '<li class="booster-row">No transactions yet.</li>' : '';
  return section(
    `<div class="booster-balance" title="League Boosters"><img src="${BALANCE_ICON}" alt="League Boosters" /><span class="booster-balance-num">${balance}</span><span class="booster-balance-unit">LB</span></div>` +
    controls +
    HISTORY_TOGGLE +
    `<ul id="booster-history" class="booster-history" hidden>${rows}${empty}</ul>`);
}

export function renderBuyConfirm(product) {
  return '<div class="booster-modal">' +
    `<p>Buy <strong>${esc(product.label)}</strong> for <strong>${product.cost}</strong> booster${product.cost === 1 ? '' : 's'}?</p>` +
    '<div class="modal-actions">' +
    `<button type="button" id="buy-confirm" data-product="${esc(product.id)}">Confirm</button>` +
    '<button type="button" id="buy-cancel">Cancel</button></div></div>';
}

export function renderTopUpForm() {
  return '<div class="booster-modal">' +
    '<label>Amount <input type="number" id="topup-amount" min="1" step="1" value="1" /></label>' +
    '<label>Reason <input type="text" id="topup-reason" /></label>' +
    '<div class="modal-actions">' +
    '<button type="button" id="topup-confirm">Confirm</button>' +
    '<button type="button" id="topup-cancel">Cancel</button></div></div>';
}
