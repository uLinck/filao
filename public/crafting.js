import catalog from "./crafting-catalog.js";
import { MAX_ATTEMPTS, MAX_ROUNDS, recipeLookup } from "./crafting-rules.js";
import { createCraftIcon } from "./crafting-icons.js";

const $ = selector => document.querySelector(selector);
const findRecipe = recipeLookup(catalog.recipes);
const storageKey = "filao.crafting.match";
const dailyKey = "filao.crafting.daily";
const query = new URLSearchParams(location.search);
const modes = {
  dia: ["Crafting do Dia", "Descubra a mesma receita que os outros jogadores. O desafio muda à meia-noite de Brasília.", "Jogar desafio"],
  livre: ["Crafting Livre", "Sorteie uma sequência de receitas e escolha quantas rodadas jogar.", "Começar partida"],
  duelo: ["Duelo de Crafting", "Jogue com 2 a 4 pessoas. Todos recebem a mesma receita por rodada e têm até 3 minutos para descobri-la.", "Criar sala"]
};
const mode = Object.hasOwn(modes, query.get("modo")) ? query.get("modo") : "livre";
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
let duel;
let duelKey;
let duelCode = query.get("sala")?.toUpperCase() ?? "";
let duelRequestId = 0;
let pendingPoll = false;
let duelDeadline = 0;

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
    if (event.pointerType !== "mouse" || editingLocked()) return;
    const erase = event.button === 2;
    if (!erase && (event.button !== 0 || !selected)) return;
    const item = erase ? null : selected;
    const eraseOnClick = !erase && board[index] === item;
    mouseStroke = { pointerId: event.pointerId, buttonMask: erase ? 2 : 1, item, start: index, eraseOnClick, moved: false, pressed: true };
    if (board[index] !== item) place(index, item);
  });
  tile.addEventListener("pointerenter", event => {
    if (!mouseStroke?.pressed || event.pointerId !== mouseStroke.pointerId || !(event.buttons & mouseStroke.buttonMask)) return;
    mouseStroke.moved = true;
    if (board[index] !== mouseStroke.item) place(index, mouseStroke.item);
  });
  tile.addEventListener("click", event => {
    if (event.detail > 0 && mouseStroke?.buttonMask === 1) {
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
    tile.disabled = editingLocked();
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
    tile.disabled = editingLocked();
  });
  itemTile(result, item, null, "?");
  result.disabled = editingLocked() || !recipe || Boolean(feedback);
  result.setAttribute("aria-label", item ? `Testar receita · ${catalog.names[item]}` : "Nenhuma receita válida");
  $("#craft-result-name").textContent = item
    ? `${count > 1 ? `${count}× ` : ""}${catalog.names[item]}`
    : "Resultado";
  clear.disabled = editingLocked() || !board.some(Boolean);
  renderSelection();
  return recipe;
}

function editingLocked() {
  return busy || roundState?.finished || duel?.progress?.finished;
}

function place(index, item) {
  if (editingLocked()) return;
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
  const waiting = duel?.phase === "playing" && duel.progress.finished;
  $("#craft-round").textContent = `Rodada ${match.round}/${match.total}`;
  $("#craft-count").textContent = `${guesses.length}/${MAX_ATTEMPTS} tentativas`;
  renderHistory(state.attempts);
  inventory.hidden = finished || waiting;
  table.hidden = finished || waiting;
  $("#craft-finish").hidden = !finished;
  if (finished) {
    const { result, count, cells } = state.solution;
    $("#craft-finish-title").textContent = state.won ? "Receita descoberta!"
      : state.timedOut ? "O tempo da rodada acabou" : "As 10 tentativas acabaram";
    $("#craft-solution").textContent = `Receita da rodada · ${count > 1 ? `${count}× ` : ""}${catalog.names[result]}`;
    const wins = match.results.filter(Boolean).length + Number(state.won);
    const last = match.round === match.total;
    $("#craft-score").textContent = duel ? duelResult(duel) : `${last ? "Placar final" : "Placar"} · ${wins}/${match.round} receitas descobertas`;
    $("#craft-next").textContent = last ? (mode === "livre" ? "Nova partida" : "Voltar ao menu") : "Próxima rodada";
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
  status.textContent = waiting ? "Você terminou. Aguardando os outros jogadores…" : finished ? "" : message;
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
  if (mode === "duelo") return;
  try {
    const storage = mode === "dia" ? localStorage : sessionStorage;
    storage.setItem(mode === "dia" ? dailyKey : storageKey, JSON.stringify(match));
  } catch { /* A partida continua nesta aba. */ }
}

function restoreMatch() {
  try {
    const storage = mode === "dia" ? localStorage : sessionStorage;
    const saved = JSON.parse(storage.getItem(mode === "dia" ? dailyKey : storageKey));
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
    const dailyMatch = mode === "dia";
    const params = new URLSearchParams(dailyMatch ? { mode: "daily", round: 1 } : { run: match.run, round: match.round });
    const response = await fetch(`/api/crafting?${params}`, { cache: "no-store" });
    if (!response.ok) throw new Error();
    const { palette: items, run } = await response.json();
    if (dailyMatch && match?.run !== run) match = { run, round: 1, total: 1, guesses: [], results: [] };
    showPalette(items);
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
  if (editingLocked() || feedback || play.hidden) return;
  if (!findRecipe(board)) {
    status.textContent = "Essa combinação não forma uma receita.";
    return;
  }
  busy = true;
  renderBoard();
  try {
    if (duel) {
      await sendDuel("guess", { round: duel.round, attempt: guesses.length, cells: board.slice() });
      return;
    }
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
    else if (!editingLocked()) (result.disabled ? slots[0] : result).focus();
  }
}

result.addEventListener("click", submit);
retry.addEventListener("click", () => duelCode && duelKey ? duelAction("state") : load());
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
  if (mode === "dia") {
    match = restoreMatch();
    load();
    return;
  }
  if (mode === "duelo") {
    const code = $("#craft-invite").value.trim().toUpperCase();
    const name = $("#craft-nick").value.trim();
    const total = $("#craft-total").valueAsNumber;
    if (duelCode !== code || !duelKey) duelKey = crypto.randomUUID().replaceAll("-", "");
    duelCode = code;
    duelAction(code ? "join" : "create", { name, total });
    return;
  }
  const total = $("#craft-total").valueAsNumber;
  if (!Number.isInteger(total) || total < 1 || total > MAX_ROUNDS) return;
  match = { run: crypto.randomUUID(), round: 1, total, guesses: [], results: [] };
  saveMatch();
  load();
});
$("#craft-next").addEventListener("click", () => {
  if (!roundState?.finished) return;
  if (duel) {
    if (duel.phase === "finished") location.href = "/crafting?modo=duelo";
    else duelAction("next", { round: duel.round });
    return;
  }
  if (match.round === match.total) {
    if (mode === "dia") {
      location.href = "/crafting?modo=dia";
      return;
    }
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

function duelResult(state) {
  if (state.phase !== "finished") {
    const solved = state.players.filter(player => player.won).length;
    return `${solved}/${state.players.length} jogadores descobriram a receita.`;
  }
  const ordered = [...state.players].sort((a, b) => b.wins - a.wins || a.solvedAttempts - b.solvedAttempts);
  const best = ordered[0];
  const winners = ordered.filter(player => player.wins === best.wins && player.solvedAttempts === best.solvedAttempts);
  return winners.length === 1 ? `${best.name} venceu o duelo!` : `Empate · ${winners.map(player => player.name).join(", ")}`;
}

function renderDuel(state) {
  const previous = duel;
  duel = state;
  retry.hidden = true;
  setup.hidden = true;
  $("#craft-duel").hidden = false;
  const lobby = state.phase === "lobby";
  $("#craft-lobby").hidden = !lobby;
  const start = $("#craft-duel-start");
  start.hidden = !lobby || state.you !== 0;
  start.disabled = state.players.length < 2;
  const invite = new URL("/crafting", location.href);
  invite.search = new URLSearchParams({ modo: "duelo", sala: state.code });
  $("#craft-room-code").textContent = `Código ${state.code} · ${state.total} rodadas`;
  $("#craft-invite-url").value = invite.href;
  $("#craft-players").replaceChildren(...state.players.map((player, index) => {
    const row = document.createElement("li");
    const done = state.phase === "playing" && player.done ? " · terminou a rodada" : "";
    row.textContent = `${player.name}${index === state.you ? " (você)" : ""} · ${player.wins} ${player.wins === 1 ? "receita" : "receitas"}${done}`;
    return row;
  }));
  if (lobby) {
    status.textContent = state.players.length < 2 ? "Convide mais um jogador para começar."
      : state.you === 0 ? "" : "Aguardando o anfitrião começar.";
    return;
  }
  const newRound = previous?.round !== state.round;
  const newGuess = previous?.guesses?.length !== state.guesses.length;
  const reveal = Boolean(state.solution);
  duelDeadline = Date.now() + state.seconds * 1_000;
  updateDuelClock();
  if (newRound) {
    showPalette(state.palette);
    selected = null;
  }
  match = { round: state.round, total: state.total, results: [] };
  if (newRound || newGuess) acceptAttempts(state.guesses, state.progress);
  if (newRound || newGuess || previous?.phase !== state.phase) {
    renderGame({ ...state.progress, solution: state.solution, timedOut: state.timedOut, finished: reveal });
    $("#craft-meta").hidden = false;
    play.hidden = false;
    if (reveal) $("#craft-next").focus();
    else if (newRound) palette.values().next().value?.focus();
  }
}

function updateDuelClock() {
  const clock = $("#craft-clock");
  clock.hidden = duel?.phase !== "playing";
  if (clock.hidden) return;
  const seconds = Math.max(0, Math.ceil((duelDeadline - Date.now()) / 1_000));
  clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

async function sendDuel(action, details = {}) {
  const id = ++duelRequestId;
  const response = await fetch("/api/crafting/duel", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, code: duelCode, key: duelKey, ...details })
  });
  const state = await response.json();
  if (!response.ok) {
    const error = new Error(state.error);
    error.status = response.status;
    throw error;
  }
  if (id !== duelRequestId) return;
  if (action === "create" || action === "join") {
    duelCode = state.code;
    try { sessionStorage.setItem(`filao.crafting.duel.${duelCode}`, duelKey); } catch { /* A sala continua nesta aba. */ }
    history.replaceState(null, "", `/crafting?modo=duelo&sala=${duelCode}`);
  }
  renderDuel(state);
}

async function duelAction(action, details) {
  if (busy) return;
  busy = true;
  $("#craft-start").disabled = true;
  $("#craft-duel-start").disabled = true;
  try {
    await sendDuel(action, details);
  } catch (error) {
    status.textContent = error.message;
    if (error.status === 404 || error.status === 403) {
      duel = null;
      duelKey = null;
      setup.hidden = false;
      $("#craft-duel").hidden = true;
      $("#craft-meta").hidden = true;
      play.hidden = true;
    } else if (action === "state" && !duel) {
      retry.hidden = false;
    }
  } finally {
    busy = false;
    $("#craft-start").disabled = false;
    $("#craft-duel-start").disabled = (duel?.players.length ?? 0) < 2;
    if (duel?.round) renderBoard();
  }
}

for (const link of document.querySelectorAll("[data-craft-mode]")) {
  if (link.dataset.craftMode === mode) link.setAttribute("aria-current", "page");
  else link.removeAttribute("aria-current");
}
const [heading, description, startLabel] = modes[mode];
$("#craft-mode-title").textContent = heading;
$("#craft-mode-description").textContent = description;
$("#craft-start").textContent = startLabel;
if (mode === "dia") {
  $("#craft-help-mode").textContent = "O desafio tem uma receita igual para todos e muda à meia-noite de Brasília. Você tem até 10 tentativas.";
} else if (mode === "duelo") {
  $("#craft-help-mode").textContent = "Cada jogador tem até 10 tentativas e 3 minutos por rodada. Vence quem descobrir mais receitas. Se houver empate, contam as tentativas usadas nas receitas que cada jogador acertou.";
}
const totalInput = $("#craft-total");
if (mode === "livre") {
  match = restoreMatch();
  if (match) {
    totalInput.value = match.total;
    load();
  }
} else if (mode === "dia") {
  $("#craft-rounds-field").hidden = totalInput.disabled = true;
} else {
  const nick = $("#craft-nick");
  const invite = $("#craft-invite");
  $("#craft-nick-field").hidden = nick.disabled = false;
  nick.required = true;
  $("#craft-invite-field").hidden = invite.disabled = false;
  invite.value = duelCode;
  const adjustInvite = () => {
    $("#craft-rounds-field").hidden = totalInput.disabled = Boolean(invite.value.trim());
    $("#craft-start").textContent = totalInput.disabled ? "Entrar na sala" : "Criar sala";
  };
  invite.addEventListener("input", adjustInvite);
  adjustInvite();
  $("#craft-duel-start").addEventListener("click", () => duelAction("start"));
  $("#craft-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("#craft-invite-url").value);
      $("#craft-copy").textContent = "Copiado";
    } catch {
      $("#craft-invite-url").select();
    }
  });
  try { duelKey = sessionStorage.getItem(`filao.crafting.duel.${duelCode}`); } catch { /* Pode entrar com um apelido. */ }
  if (duelCode && duelKey) duelAction("state");
  setInterval(async () => {
    updateDuelClock();
    if (!duel || busy || pendingPoll || duel.phase === "finished") return;
    pendingPoll = true;
    try {
      await sendDuel("state");
    } catch (error) {
      if (error.status === 404) {
        duel = null;
        $("#craft-duel").hidden = true;
        $("#craft-meta").hidden = true;
        play.hidden = true;
        setup.hidden = false;
      }
      status.textContent = error.message;
    } finally {
      pendingPoll = false;
    }
  }, 1_000);
}
