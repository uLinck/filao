import catalog from "./crafting-catalog.js";
import { MAX_ATTEMPTS, MAX_ROUNDS, recipeLookup } from "./crafting-rules.js";
import { createCraftIcon } from "./crafting-icons.js";

const $ = selector => document.querySelector(selector);
const findRecipe = recipeLookup(catalog.recipes);
const storageKey = "filao.crafting.match";
const markLabels = { absent: "Fora da receita ou em excesso", present: "Em outra casa", exact: "Certo" };
const markSymbols = { absent: "×", present: "↔", exact: "✓" };
const markRanks = { absent: 1, present: 2, exact: 3 };
const grid = $("#craft-grid");
const result = $("#craft-result");
const clear = $("#craft-clear");
const status = $("#craft-status");
const retry = $("#craft-retry");
const play = $("#craft-play");
const setup = $("#craft-setup");
const inventory = $(".craft-inventory");
const table = $(".craft-table");
const palette = new Map();

let match;
let guesses = [];
let board = Array(9).fill(null);
let selected = null;
let feedback = null;
let roundState;
let busy = false;
let mouseStroke = null;

function itemTile(tile, item, mark, empty = "") {
  const name = item ?? "";
  const hint = mark ?? "";
  if (tile.dataset.item === name && tile.dataset.mark === hint && (item || tile.textContent === empty)) return;
  tile.dataset.item = name;
  tile.dataset.mark = hint;
  tile.replaceChildren();
  if (item) {
    tile.append(createCraftIcon(item));
  } else {
    tile.textContent = empty;
  }
  if (mark) {
    const symbol = document.createElement("span");
    symbol.className = "craft-mark";
    symbol.textContent = markSymbols[mark];
    symbol.setAttribute("aria-hidden", "true");
    tile.append(symbol);
  }
}

function tileName(item, mark, fallback = "Vazia") {
  const name = item ? catalog.names[item] : fallback;
  return mark ? `${name} · ${markLabels[mark]}` : name;
}

function makeTile(tag = "button") {
  const tile = document.createElement(tag);
  tile.className = "craft-slot";
  if (tag === "button") tile.type = "button";
  return tile;
}

const slots = board.map((_, index) => {
  const tile = makeTile();
  tile.addEventListener("pointerdown", event => {
    if (event.pointerType !== "mouse" || event.button !== 0 || !selected || busy || roundState?.finished) return;
    const eraseOnClick = board[index] === selected;
    mouseStroke = { pointerId: event.pointerId, item: selected, start: index, eraseOnClick, moved: false, pressed: true };
    if (!eraseOnClick) place(index, selected);
  });
  tile.addEventListener("pointerenter", event => {
    if (!mouseStroke?.pressed || event.pointerId !== mouseStroke.pointerId || !(event.buttons & 1)) return;
    mouseStroke.moved = true;
    if (board[index] !== mouseStroke.item) place(index, mouseStroke.item);
  });
  tile.addEventListener("click", event => {
    if (event.detail > 0 && mouseStroke) {
      const { start, eraseOnClick, moved } = mouseStroke;
      mouseStroke = null;
      if (index === start && eraseOnClick && !moved) place(index, null);
      return;
    }
    if (selected || board[index]) place(index, board[index] === selected ? null : selected);
    else status.textContent = "Escolha um ingrediente da paleta primeiro.";
  });
  tile.addEventListener("contextmenu", event => {
    event.preventDefault();
    if (board[index]) place(index, null);
  });
  tile.addEventListener("keydown", event => {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      if (board[index]) place(index, null);
    }
  });
  grid.append(tile);
  return tile;
});

document.addEventListener("pointerdown", () => { mouseStroke = null; }, { capture: true });
window.addEventListener("pointerup", event => {
  if (event.pointerId === mouseStroke?.pointerId) mouseStroke.pressed = false;
});
window.addEventListener("pointercancel", () => { mouseStroke = null; });
window.addEventListener("blur", () => { mouseStroke = null; });
grid.addEventListener("dragstart", event => event.preventDefault());

function showPalette(items) {
  palette.clear();
  const entries = items.map(item => {
    const tile = makeTile();
    const label = document.createElement("span");
    label.className = "craft-item-name";
    label.textContent = catalog.names[item];
    tile.addEventListener("click", () => {
      selected = selected === item ? null : item;
      renderSelection();
    });
    const entry = document.createElement("div");
    entry.append(tile, label);
    palette.set(item, tile);
    return entry;
  });
  $("#craft-palette").replaceChildren(...entries);
}

function renderSelection() {
  for (const [item, tile] of palette) {
    tile.setAttribute("aria-pressed", item === selected);
    tile.disabled = busy;
  }
  $("#craft-selection").textContent = selected
    ? `${catalog.names[selected]} · clique ou arraste pela mesa.`
    : "Escolha um item e coloque na mesa.";
}

function renderBoard() {
  const recipe = findRecipe(board);
  const [item, count] = recipe ?? [];
  slots.forEach((tile, index) => {
    const ingredient = board[index];
    const mark = feedback?.marks[index];
    itemTile(tile, ingredient, mark);
    tile.title = tileName(ingredient, mark);
    tile.setAttribute("aria-label", `Casa ${index + 1} · ${tile.title}`);
    tile.disabled = busy;
  });
  itemTile(result, item, null, "?");
  result.disabled = busy || !recipe || Boolean(feedback);
  result.setAttribute("aria-label", item ? `Testar receita · ${catalog.names[item]}` : "Nenhuma receita válida");
  $("#craft-result-name").textContent = item
    ? `${count > 1 ? `${count}× ` : ""}${catalog.names[item]}`
    : "Resultado";
  clear.disabled = busy || !board.some(Boolean);
  renderSelection();
  return recipe;
}

function place(index, item) {
  if (busy || roundState?.finished) return;
  board[index] = item;
  feedback = null;
  status.textContent = renderBoard() ? "Clique no resultado ou pressione Enter para testar." : "";
}

function renderHistory(attempts) {
  const best = new Map();
  const rows = attempts.map(({ result, marks }, index) => {
    const row = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${index + 1}. ${catalog.names[result]}`;
    const tiles = document.createElement("div");
    tiles.className = "craft-history-tiles";
    guesses[index].forEach((item, slot) => {
      const mark = marks[slot];
      const tile = makeTile("span");
      itemTile(tile, item, mark);
      tile.title = tileName(item, mark);
      tile.setAttribute("role", "img");
      tile.setAttribute("aria-label", `Casa ${slot + 1} · ${tile.title}`);
      tiles.append(tile);
      if (mark && markRanks[mark] > (markRanks[best.get(item)] ?? 0)) best.set(item, mark);
    });
    row.append(label, tiles);
    return row;
  });
  $("#craft-history").replaceChildren(...rows);
  $("#craft-history-panel").hidden = !rows.length;
  for (const [item, tile] of palette) {
    const mark = best.get(item);
    itemTile(tile, item, mark);
    tile.title = tileName(item, mark);
    tile.setAttribute("aria-label", tile.title);
  }
}

function renderGame(state, message = "") {
  roundState = state;
  const { finished } = state;
  $("#craft-round").textContent = `Rodada ${match.round}/${match.total}`;
  $("#craft-count").textContent = `${guesses.length}/${MAX_ATTEMPTS} tentativas`;
  renderHistory(state.attempts);
  inventory.hidden = finished;
  table.hidden = finished;
  $("#craft-finish").hidden = !finished;
  if (finished) {
    const { result, count, cells } = state.solution;
    $("#craft-finish-title").textContent = state.won ? "Receita descoberta!" : "As 10 tentativas acabaram";
    $("#craft-solution").textContent = `Receita da rodada · ${count > 1 ? `${count}× ` : ""}${catalog.names[result]}`;
    const wins = match.results.filter(Boolean).length + Number(state.won);
    const last = match.round === match.total;
    $("#craft-score").textContent = `${last ? "Placar final" : "Placar"} · ${wins}/${match.round} receitas descobertas`;
    $("#craft-next").textContent = last ? "Nova partida" : "Próxima rodada";
    const solution = cells.map((item, index) => {
      const tile = makeTile("span");
      itemTile(tile, item);
      tile.title = tileName(item);
      tile.setAttribute("role", "img");
      tile.setAttribute("aria-label", `Casa ${index + 1} · ${tile.title}`);
      return tile;
    });
    $("#craft-solution-grid").replaceChildren(...solution);
  }
  status.textContent = finished ? "" : message;
  renderBoard();
}

async function evaluate(proposed) {
  const response = await fetch("/api/crafting", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ run: match.run, round: match.round, guesses: proposed })
  });
  const state = await response.json();
  if (!response.ok) throw new Error(state.error);
  return state;
}

function saveMatch() {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(match));
  } catch { /* A partida continua nesta aba. */ }
}

function restoreMatch() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (typeof saved?.run === "string" && Number.isInteger(saved.total) && saved.total <= MAX_ROUNDS
        && Number.isInteger(saved.round) && saved.round >= 1 && saved.round <= saved.total
        && Array.isArray(saved.guesses) && Array.isArray(saved.results)) return saved;
  } catch {
    // O navegador pode bloquear o armazenamento de sessão.
  }
  return null;
}

function acceptAttempts(proposed, state) {
  guesses = proposed.slice(0, state.attempts.length);
  feedback = state.attempts.at(-1) ?? null;
  board = guesses.at(-1)?.slice() ?? Array(9).fill(null);
  match.guesses = guesses;
  saveMatch();
}

async function load() {
  retry.hidden = true;
  play.hidden = true;
  setup.hidden = true;
  $("#craft-finish").hidden = true;
  $("#craft-history-panel").hidden = true;
  status.textContent = "Preparando a bancada…";
  try {
    const params = new URLSearchParams({ run: match.run, round: match.round });
    const response = await fetch(`/api/crafting?${params}`, { cache: "no-store" });
    if (!response.ok) throw new Error();
    showPalette((await response.json()).palette);
    selected = null;
    const saved = match.guesses;
    const state = saved.length ? await evaluate(saved) : { attempts: [], finished: false };
    acceptAttempts(saved, state);
    renderGame(state);
    $("#craft-meta").hidden = false;
    play.hidden = false;
    if (state.finished) $("#craft-next").focus();
    else palette.values().next().value?.focus();
  } catch {
    status.textContent = "Não foi possível carregar a rodada.";
    retry.hidden = false;
  }
}

async function submit() {
  if (busy || roundState?.finished || feedback || play.hidden) return;
  if (!findRecipe(board)) {
    status.textContent = "Essa combinação não forma uma receita.";
    return;
  }
  busy = true;
  renderBoard();
  try {
    const proposed = [...guesses, board.slice()];
    const state = await evaluate(proposed);
    acceptAttempts(proposed, state);
    renderGame(state, "Dicas atualizadas. Ajuste a mesa ou limpe para montar outra receita.");
  } catch (error) {
    status.textContent = error.message || "Não foi possível testar a receita. Tente novamente.";
  } finally {
    busy = false;
    renderBoard();
    if (roundState?.finished) $("#craft-next").focus();
    else (result.disabled ? slots[0] : result).focus();
  }
}

result.addEventListener("click", submit);
retry.addEventListener("click", load);
clear.addEventListener("click", () => {
  board.fill(null);
  feedback = null;
  status.textContent = "Mesa limpa.";
  renderBoard();
  slots[0].focus();
});
document.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.repeat || event.altKey || event.ctrlKey || event.metaKey
      || $("#craft-instructions").open || (event.target !== document.body && !grid.contains(event.target))) return;
  if (!grid.contains(event.target) || findRecipe(board)) {
    event.preventDefault();
    submit();
  }
});
$("#craft-help").addEventListener("click", () => $("#craft-instructions").showModal());
setup.addEventListener("submit", event => {
  event.preventDefault();
  const total = $("#craft-total").valueAsNumber;
  if (!Number.isInteger(total) || total < 1 || total > MAX_ROUNDS) return;
  match = { run: crypto.randomUUID(), round: 1, total, guesses: [], results: [] };
  saveMatch();
  load();
});
$("#craft-next").addEventListener("click", () => {
  if (!roundState?.finished) return;
  if (match.round === match.total) {
    match = null;
    saveMatch();
    play.hidden = true;
    $("#craft-meta").hidden = true;
    $("#craft-finish").hidden = true;
    $("#craft-history-panel").hidden = true;
    setup.hidden = false;
    $("#craft-total").focus();
    return;
  }
  match.results.push(roundState.won);
  match.round++;
  match.guesses = [];
  saveMatch();
  load();
});

match = restoreMatch();
if (match) {
  $("#craft-total").value = match.total;
  load();
}
