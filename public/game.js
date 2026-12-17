import { layerName, setMineDepths } from "./mine.js";
import { categories, version } from "./catalog.js";

const $ = selector => document.querySelector(selector);
const game = $(".game");
const panel = $("#panel-body");
const miners = $(".miners");
const minerTemplate = $("#miner-template");
const home = panel.innerHTML;
const storagePrefix = "filao.room.";
const validCode = /^[A-Z2-9]{8}$/;
const storage = {
  get(key) {
    try { return sessionStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { sessionStorage.setItem(key, value); } catch { /* The match can still run in this tab. */ }
  }
};
const hud = $("#round-hud");
const reward = $("#round-reward");
const params = new URL(location.href).searchParams;
const inviteCode = params.get("sala")?.toUpperCase() ?? "";
const resumeCode = params.get("partida")?.toUpperCase() ?? inviteCode;
const sharedSeed = params.get("desafio");
const initialChallenge = /^(?:dia-\d{8}|livre-[A-Z2-9]{8})$/.test(sharedSeed) ? sharedSeed : "";
const dayDisplay = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit"
});
let view = null;
let room = "";
let key = null;
let pending = false;
let polling = false;
let generation = 0;
let requestNumber = 0;
let rendered = "";
let clockOffset = 0;
let selected = "";
let matches = [];
let activeIndex = -1;
let softFailures = 0;
let roomEnded = false;
let challengeGoal = null;

function validGoal(value) {
  if (!/^\d{1,3}$/.test(value ?? "")) return null;
  const blocks = Number(value);
  return blocks <= 175 ? blocks : null;
}

function playerKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, "0")).join("");
}

function error(message = "") {
  const element = $("#error");
  element.textContent = message;
  element.hidden = !message;
}

function urlFor(code, field = "sala") {
  const url = new URL("/", location.href);
  if (code) url.searchParams.set(field, code);
  return url;
}

async function request(action, code, token, details = {}) {
  const url = action === "create" ? "/api/salas" : `/api/salas/${code}/${action}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: token, catalogVersion: version, ...details }),
    signal: AbortSignal.timeout(6_000)
  });
  let data;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok || !data) {
    const failure = new Error(data?.error ?? "Não foi possível conectar. Tente novamente.");
    failure.status = response.status;
    throw failure;
  }
  return data;
}

function applyView(data) {
  view = data;
  clockOffset = Date.now() - data.serverTime;
  softFailures = 0;
  $("#connection").hidden = true;
  render();
}

function showHome(code = "", nickname = "", challenge = "", goal = null) {
  generation++;
  pending = false;
  view = null;
  room = "";
  key = null;
  roomEnded = false;
  challengeGoal = null;
  rendered = "";
  softFailures = 0;
  game.dataset.phase = "home";
  hud.hidden = true;
  hud.replaceChildren();
  reward.hidden = true;
  $("#connection").hidden = true;
  $("#leave").hidden = true;
  panel.innerHTML = home;
  error();

  const form = $("#entrance");
  const field = $("#room-code");
  const toggle = $("#toggle-join");
  const submit = $("#enter");
  const nameField = $("#nickname");
  const modes = Array.from(document.querySelectorAll("[data-mode]"));
  nameField.value = nickname;
  let joining = Boolean(code);
  let mode = joining ? "duel" : challenge ? "challenge" : "daily";
  field.value = validCode.test(code) ? code : "";

  function setJoinMode() {
    const duel = mode === "duel";
    game.dataset.play = duel ? "duel" : "solo";
    for (const button of modes) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    $("#name-input").hidden = !duel;
    nameField.disabled = !duel;
    $("#room-input").hidden = !duel || !joining;
    field.disabled = !duel || !joining;
    field.required = duel && joining;
    toggle.hidden = !duel;
    submit.textContent = duel ? (joining ? "Entrar na sala" : "Criar sala") : "Iniciar escavação";
    toggle.textContent = joining ? "Quero criar uma sala" : "Tenho um código de convite";
    const headings = {
      daily: ["Escavação do dia", `Edição de ${dayDisplay.format()}. As mesmas sete perguntas para todo mundo.`],
      random: ["Escavação livre", "Sete perguntas sorteadas para uma nova corrida até o fundo da mina."],
      duel: ["Duelo na mina", "Monte uma sala para 2 a 4 pessoas e respondam às mesmas perguntas ao vivo."],
      challenge: ["Desafio recebido", goal === null
        ? "Jogue as mesmas sete perguntas que seu amigo compartilhou."
        : `Seu amigo cavou ${goal} blocos. Jogue as mesmas perguntas para tentar superar a marca.`]
    };
    [$("#mode-heading").textContent, $("#mode-description").textContent] = headings[mode];
    renderDepths();
  }

  for (const button of modes) button.addEventListener("click", () => {
    if (pending) return;
    mode = button.dataset.mode;
    joining = mode === "duel" && validCode.test(field.value);
    error();
    setJoinMode();
  });
  toggle.addEventListener("click", () => {
    joining = !joining;
    if (!joining) history.replaceState(null, "", urlFor(""));
    error();
    setJoinMode();
    if (joining) field.focus();
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (pending) return;
    const code = field.value.trim().toUpperCase();
    const name = nameField.value.trim();
    if (joining && !validCode.test(code)) {
      error("Confira os oito caracteres do código da sala.");
      field.focus();
      return;
    }
    if (mode === "duel" && !name) {
      error("Digite um apelido para entrar.");
      nameField.focus();
      return;
    }
    error();
    pending = true;
    submit.disabled = true;
    toggle.disabled = true;
    const ticket = generation;
    const token = joining ? storage.get(storagePrefix + code) ?? playerKey() : playerKey();
    if (joining) storage.set(storagePrefix + code, token);
    try {
      const data = await request(joining ? "join" : "create", code, token, { name, mode, challenge });
      if (ticket === generation) connect(data, token, mode === "challenge" ? goal : null);
    } catch (failure) {
      if (ticket === generation) error(failure.status ? failure.message : "Não foi possível conectar. Tente novamente.");
    } finally {
      if (ticket === generation) {
        pending = false;
        submit.disabled = false;
        toggle.disabled = false;
      }
    }
  });
  setJoinMode();
}

function connect(data, token, goal = null) {
  generation++;
  pending = false;
  room = data.code;
  key = token;
  storage.set(storagePrefix + room, key);
  challengeGoal = goal ?? validGoal(storage.get(storagePrefix + room + ".goal"));
  if (challengeGoal !== null) storage.set(storagePrefix + room + ".goal", String(challengeGoal));
  history.replaceState(null, "", urlFor(room, data.mode === "duel" ? "sala" : "partida"));
  error();
  applyView(data);
}

async function act(action, details = {}) {
  if (pending || !view || roomEnded) return;
  pending = true;
  const ticket = generation;
  const version = ++requestNumber;
  syncControls();
  error();
  try {
    const data = await request(action, room, key, { round: view.round, ...details });
    if (ticket === generation && version === requestNumber) applyView(data);
  } catch (failure) {
    if (ticket === generation) error(failure.status ? failure.message : "A conexão falhou. Tente novamente.");
  } finally {
    if (ticket === generation) {
      pending = false;
      syncControls();
      if (view && view.phase === "question") {
        const search = $("#search");
        if (search && !search.disabled && document.activeElement === document.body) search.focus();
      }
    }
  }
}

async function poll() {
  if (!room || !key || pending || polling || roomEnded) return;
  if (view.mode !== "duel" && (view.phase !== "question" || Date.now() < view.deadline + clockOffset)) return;
  polling = true;
  const ticket = generation;
  const version = ++requestNumber;
  try {
    const data = await request("state", room, key);
    if (ticket === generation && version === requestNumber) applyView(data);
  } catch (failure) {
    if (ticket !== generation || version !== requestNumber) return;
    if (failure.status === 404 || failure.status === 403) {
      roomEnded = true;
      $("#connection").hidden = true;
      error(failure.message);
      syncControls();
    } else if (++softFailures >= 2) {
      $("#connection").hidden = false;
    }
  } finally {
    polling = false;
  }
}

function renderDepths() {
  const solo = game.dataset.play === "solo";
  const count = solo ? 1 : Math.max(2, view?.players.length ?? 0);
  if (miners.children.length !== count) {
    miners.replaceChildren(...Array.from({ length: count }, (_, index) => {
      const card = minerTemplate.content.firstElementChild.cloneNode(true);
      card.dataset.seat = index;
      return card;
    }));
    miners.dataset.seats = count;
    miners.style.setProperty("--seats", count);
  }
  const depths = Array.from(miners.children, (card, index) => {
    const player = view?.players[index];
    const name = solo ? "Você" : player?.name ?? "Vaga livre";
    const label = card.querySelector(".player-name");
    label.textContent = name;
    label.title = name;
    card.querySelector(".miner-self").hidden = solo || !player || view.you !== index;
    const depth = player?.depth ?? 0;
    card.querySelector("strong").textContent = depth;
    card.querySelector(".altitude").textContent = `Y ${64 - depth}`;
    return depth;
  });
  $("#layer").textContent = layerName(Math.max(...depths));
  setMineDepths(depths, {
    solo,
    guides: view?.phase === "question",
    player: view?.you ?? 0
  });
}

function render() {
  game.dataset.phase = view.phase;
  game.dataset.play = view.mode === "duel" ? "duel" : "solo";
  $("#leave").hidden = false;
  const screen = `${view.phase}/${view.round}`;
  if (rendered !== screen) {
    const previous = rendered;
    rendered = screen;
    error();
    hud.hidden = true;
    hud.replaceChildren();
    reward.hidden = true;
    if (view.phase === "lobby") renderLobby();
    if (view.phase === "question" || view.phase === "reveal") renderRound();
    if (view.phase === "finished") renderFinish();
    if (view.phase !== "lobby" || !previous) {
      const target = view.phase === "question" && matchMedia("(pointer: fine)").matches
        ? $("#search") : view.phase === "reveal" ? $("#continue") : $("[data-heading]");
      target?.focus({ preventScroll: true });
    }
  }
  renderDepths();
  syncControls();
  updateTimer();
}

function template(id) {
  panel.replaceChildren($(`#${id}-template`).content.cloneNode(true));
}

function renderLobby() {
  template("lobby");
  $("[data-code]").textContent = view.code;
  $("[data-description]").textContent = view.you === 0
    ? `Envie o mesmo link para até ${view.capacity - 1} amigos. Comece quando pelo menos duas pessoas estiverem na sala.`
    : "A partida começa quando quem criou a sala der o sinal.";
  const invite = $("#invite-url");
  invite.value = urlFor(view.code).href;
  $("#copy-link").addEventListener("click", async () => {
    const status = $("#copy-status");
    try {
      await navigator.clipboard.writeText(invite.value);
      status.textContent = "Link copiado!";
    } catch {
      invite.focus();
      invite.select();
      status.textContent = "Link selecionado. Copie para enviar.";
    }
  });
  invite.addEventListener("focus", () => invite.select());
  $("#start").addEventListener("click", () => act("start"));
}

function normalized(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

function rebuildOptions() {
  const input = $("#search");
  const search = normalized(input.value);
  const terms = search.split(/\s+/).filter(Boolean);
  const options = view.question.options ?? categories[view.question.category];
  const found = search ? options.filter(option => {
    const name = normalized(option);
    return terms.every(term => name.includes(term));
  }) : [];
  const relevance = name => {
    const option = normalized(name);
    if (option === search) return 0;
    return option.startsWith(search) ? 1 : 2;
  };
  matches = found.sort((a, b) => relevance(a) - relevance(b)).slice(0, 32);
  activeIndex = -1;
  const list = $("#suggestions");
  list.replaceChildren();
  list.hidden = matches.length === 0;
  matches.forEach((name, index) => {
    const option = document.createElement("div");
    option.className = "suggestion";
    option.id = `option-${index}`;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", String(selected === name));
    option.textContent = name;
    option.addEventListener("pointerdown", event => {
      if (event.pointerType === "mouse") event.preventDefault();
    });
    option.addEventListener("click", () => selectOption(name));
    list.append(option);
  });
  const hint = $("#search-status");
  if (search && !matches.length) hint.textContent = "Nenhuma opção com esse texto.";
  else if (found.length > matches.length) hint.textContent = `${found.length} opções. Continue digitando para refinar.`;
  else hint.textContent = "";
  hint.hidden = !hint.textContent;
  input.removeAttribute("aria-activedescendant");
  input.setAttribute("aria-expanded", String(matches.length > 0));
  list.scrollTop = 0;
}

function selectOption(name) {
  if (pending || roomEnded || view.answered[view.you]) return;
  selected = name;
  $("#search").value = name;
  dismissSuggestions();
  syncControls();
}

function dismissSuggestions() {
  activeIndex = -1;
  $("#suggestions").hidden = true;
  $("#search-status").hidden = true;
  $("#search").setAttribute("aria-expanded", "false");
  $("#search").removeAttribute("aria-activedescendant");
}

function setupAnswer() {
  selected = "";
  const input = $("#search");
  rebuildOptions();
  input.addEventListener("input", () => {
    selected = "";
    rebuildOptions();
    syncControls();
  });
  input.addEventListener("keydown", event => {
    if (event.key === "Escape" && !$("#suggestions").hidden) {
      event.preventDefault();
      dismissSuggestions();
      syncControls();
      return;
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key) || !matches.length || $("#suggestions").hidden) return;
    event.preventDefault();
    input.removeAttribute("aria-activedescendant");
    $(".suggestion.active")?.classList.remove("active");
    activeIndex = event.key === "ArrowDown"
      ? Math.min(matches.length - 1, activeIndex + 1)
      : activeIndex <= 0 ? matches.length - 1 : activeIndex - 1;
    const option = $(`#option-${activeIndex}`);
    option.classList.add("active");
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
    syncControls();
  });
  $("#answer-form").addEventListener("submit", event => {
    event.preventDefault();
    const name = answerChoice();
    if (name) act("answer", { answer: name });
  });
}

function answerChoice() {
  const search = normalized($("#search").value);
  return matches[activeIndex] || selected || matches.find(option => normalized(option) === search)
    || (search && matches.length === 1 ? matches[0] : "");
}

function outcomeElement(index, detail, blocks) {
  const row = document.createElement("div");
  row.className = "outcome";
  row.dataset.seat = index;
  const label = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = view.players[index].name + (view.mode === "duel" && view.you === index ? " (você)" : "");
  const description = document.createElement("small");
  description.textContent = detail;
  label.append(name, description);
  const score = document.createElement("b");
  score.textContent = blocks;
  row.append(label, score);
  return row;
}

function rarityName(blocks) {
  if (blocks >= 25) return "Lendária";
  if (blocks >= 16) return "Épica";
  if (blocks >= 12) return "Rara";
  if (blocks >= 8) return "Incomum";
  return "Comum";
}

function showReward(result) {
  reward.hidden = false;
  reward.className = `round-reward ${result.blocks ? "gain" : "no-gain"}`;
  const headline = document.createElement("strong");
  if (result.blocks) headline.textContent = `+${result.blocks} ${result.blocks === 1 ? "bloco" : "blocos"}`;
  else headline.textContent = result.kind === "timeout" ? "Tempo esgotado" : "Resposta incorreta";
  const rarity = document.createElement("span");
  rarity.textContent = result.kind === "duplicate" ? "Resposta repetida" : result.blocks ? rarityName(result.blocks) : "0 blocos";
  reward.replaceChildren(headline, rarity);
}

function renderInsights() {
  if (!view.insights) {
    $("#insights").hidden = true;
    $("#examples").textContent = `Respostas menos óbvias: ${view.rareExamples.join(" e ")}.`;
    return;
  }
  const { common, rare, estimated, sampled } = view.insights;
  const visibleAnswers = new Set([...common, ...rare].map(entry => entry.name));
  const frequent = common.slice(0, Math.ceil(visibleAnswers.size / 2));
  const lessFrequent = rare.filter(entry => !frequent.some(known => known.name === entry.name));
  $("#common-heading").textContent = estimated ? "Mais óbvias" : "Mais escolhidas";
  $("#rare-heading").textContent = estimated ? "Menos óbvias" : "Pouco lembradas";
  for (const [selector, entries] of [["#common-answers", frequent], ["#rare-answers", lessFrequent]]) {
    const list = $(selector);
    list.parentElement.hidden = !entries.length;
    for (const entry of entries) {
      const item = document.createElement("li");
      item.textContent = entry.percent === undefined ? entry.name : `${entry.name} · ${entry.percent}%`;
      list.append(item);
    }
  }
  $("#examples").textContent = estimated ? "Raridade estimada enquanto há poucas respostas."
    : `Raridade calculada com ${sampled} respostas válidas do dia.`;
}

function renderRound() {
  template("round");
  hud.replaceChildren($("#hud-template").content.cloneNode(true));
  hud.hidden = false;
  $("[data-round]").textContent = `Rodada ${view.round + 1} de ${view.rounds}`;
  $("[data-category]").textContent = view.question.category;
  $("[data-heading]").textContent = view.question.prompt;
  if (view.phase === "question") {
    setupAnswer();
    return;
  }
  $("#answer-form").hidden = true;
  $("#reveal").hidden = false;
  showReward(view.results[view.you]);
  for (const [index, result] of view.results.entries()) {
    let detail = result.name;
    if (result.kind === "timeout") detail = "Tempo esgotado";
    if (result.kind === "wrong") detail += " · não atende à pergunta";
    if (result.kind === "duplicate") detail += " · resposta repetida";
    $("#outcomes").append(outcomeElement(index, detail, `+${result.blocks}`));
  }
  renderInsights();
  $("#continue").addEventListener("click", () => act("ready"));
}

function renderFinish() {
  template("finish");
  const ranking = view.players.map((player, seat) => ({ ...player, seat })).sort((a, b) => b.depth - a.depth);
  const best = ranking[0].depth;
  if (view.mode === "duel") {
    const winners = ranking.filter(player => player.depth === best);
    const winner = winners[0];
    const names = new Intl.ListFormat("pt-BR").format(winners.map(player => player.name));
    $("[data-heading]").textContent = winners.length > 1 ? "Empate na mina!" :
      winner.seat === view.you ? "Você venceu!" : `${winner.name} venceu!`;
    const verb = winners.length > 1 ? "cavaram" : "cavou";
    $("[data-description]").textContent = `${names} ${verb} ${best} ${best === 1 ? "bloco" : "blocos"} e ${winners.length > 1 ? "chegaram" : "chegou"} mais fundo.`;
  } else {
    $("[data-heading]").textContent = `${best} ${best === 1 ? "bloco cavado" : "blocos cavados"}`;
    $("[data-description]").textContent = `Você terminou em Y ${64 - best}, na camada ${layerName(best).toLowerCase()}.`;
    if (challengeGoal !== null) {
      const comparison = best === challengeGoal ? "Você igualou a marca." :
        best > challengeGoal ? "Você superou a marca." : "A marca ficou com seu amigo.";
      $("[data-description]").textContent += ` ${comparison} A meta era ${challengeGoal} blocos.`;
    }
    $("#share-challenge").hidden = false;
    $("#share-challenge").addEventListener("click", shareChallenge);
    $("#round-summary").hidden = !view.history.length;
    const top = Math.max(1, ...view.history.map(results => results[0]));
    for (const [index, results] of view.history.entries()) {
      const depth = results[0];
      const cell = document.createElement("div");
      cell.setAttribute("aria-label", `Rodada ${index + 1}: ${depth} blocos`);
      cell.style.setProperty("--fill", `${depth * 100 / top}%`);
      cell.textContent = depth;
      $("#round-summary").append(cell);
    }
  }
  ranking.forEach(({ depth, seat }) => {
    const row = outcomeElement(seat, layerName(depth), `${depth} ${depth === 1 ? "bloco" : "blocos"}`);
    if (view.mode === "duel") {
      const place = document.createElement("span");
      place.className = "outcome-place";
      place.textContent = `${ranking.findIndex(player => player.depth === depth) + 1}º`;
      row.prepend(place);
    }
    $("#final-depths").append(row);
  });
  $("#rematch").addEventListener("click", () => act("start"));
}

async function shareChallenge() {
  const url = urlFor(view.challenge, "desafio");
  url.searchParams.set("meta", view.players[0].depth);
  const status = $("#share-status");
  status.hidden = false;
  try {
    await navigator.clipboard.writeText(url.href);
    status.textContent = "Link do desafio copiado.";
  } catch {
    const link = document.createElement("a");
    link.href = url.href;
    link.textContent = "Link do desafio";
    status.replaceChildren(link);
  }
}

function syncControls() {
  if (!view) return;
  const busy = pending || roomEnded;
  if (view.phase === "lobby") {
    const count = view.players.filter(Boolean).length;
    const countLabel = `${count} de ${view.capacity} jogadores`;
    const counter = $("#room-count");
    if (counter.textContent !== countLabel) counter.textContent = countLabel;
    const start = $("#start");
    start.disabled = busy || view.you !== 0 || count < 2;
    start.textContent = count < 2 ? "Aguardando jogadores…" : view.you !== 0 ? "Aguardando o início…" : "Começar duelo";
  }
  if (view.phase === "question") {
    const answered = view.answered[view.you];
    const responses = view.answered.filter(Boolean).length;
    const form = $("#answer-form");
    form.hidden = answered;
    $("#search").disabled = roomEnded;
    $("#dig").disabled = busy || answered || !answerChoice();
    const status = $("#answer-status");
    status.hidden = !answered;
    const reply = `Resposta enviada. ${responses} de ${view.players.length} jogadores responderam.`;
    if (answered && status.textContent !== reply) status.textContent = reply;
  }
  if (view.phase === "reveal") {
    const button = $("#continue");
    const ready = view.ready[view.you];
    button.disabled = busy || ready;
    const readied = view.ready.filter(Boolean).length;
    button.textContent = ready ? `Aguardando jogadores… ${readied}/${view.players.length}` :
      view.round + 1 === view.rounds ? "Ver resultado" : "Próxima rodada";
  }
  if (view.phase === "finished") {
    const rematch = $("#rematch");
    rematch.disabled = busy || view.you !== 0;
    rematch.textContent = view.you === 0 ? (view.mode === "random" ? "Sortear nova partida" : "Jogar de novo") : "Aguardando revanche…";
  }
}

function updateTimer() {
  const timer = $("#seconds");
  if (!timer || hud.hidden) return;
  const remaining = view.phase === "question"
    ? Math.min(15, Math.max(0, view.deadline + clockOffset - Date.now()) / 1_000)
    : 0;
  const seconds = Math.ceil(remaining);
  if (timer.textContent !== String(seconds)) timer.textContent = seconds;
  timer.parentElement.classList.toggle("urgent", seconds <= 5);
  $("#time-bar").value = remaining;
  $("#time-bar").classList.toggle("urgent", seconds <= 5);
}

$("#help").addEventListener("click", () => $("#instructions").showModal());
$("#leave").addEventListener("click", () => {
  const nickname = view?.players[view.you]?.name;
  history.replaceState(null, "", urlFor(""));
  showHome("", nickname);
  $("#enter").focus();
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
setInterval(poll, 950);
setInterval(updateTimer, 150);

showHome(inviteCode, "", initialChallenge, initialChallenge ? validGoal(params.get("meta")) : null);
const rememberedKey = validCode.test(resumeCode) && storage.get(storagePrefix + resumeCode);
if (rememberedKey) {
  const ticket = generation;
  request("state", resumeCode, rememberedKey).then(data => {
    if (ticket === generation && !pending) connect(data, rememberedKey);
  }).catch(failure => {
    if (ticket === generation && !pending && failure.status === 404) error(failure.message);
  });
}
