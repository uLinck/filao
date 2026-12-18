import { layerName, setMineDepths } from "./mine.js";
import { achievements, dayKey, rarityName, recordGame, shareText, streakOn, unlock, untilNextDay } from "./stats.js";
import * as catalog from "./catalog.js";

const { categories, version } = catalog;
const $ = selector => document.querySelector(selector);
const game = $(".game");
const panel = $("#panel-body");
const hud = $("#round-hud");
const reward = $("#round-reward");
const tags = $("#miner-tags");
const miners = $(".miners");
const minerTemplate = $("#miner-template");
const inPanel = selector => panel.querySelector(selector);
const inHud = selector => hud.querySelector(selector);
const home = panel.innerHTML;
const storagePrefix = "filao.room.";
const settingsKey = "filao.settings";
const statsKey = "filao.stats";
const validCode = /^[A-Z2-9]{8}$/;
const storage = {
  get(key) {
    try { return sessionStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { sessionStorage.setItem(key, value); } catch { /* The match can still run in this tab. */ }
  }
};
const local = {
  get(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Still applies to this tab. */ }
  }
};
const themeOrder = ["Criaturas", "Comidas", "Blocos", "Itens", "Biomas", "Encantamentos"];
const themeRank = theme => themeOrder.includes(theme) ? themeOrder.indexOf(theme) : themeOrder.length;
const themes = Object.keys(categories).sort((a, b) => themeRank(a) - themeRank(b));
const choices = {
  rounds: [3, 5, 7, 10, 12, 15],
  seconds: [15, 20, 30, 45, 60, 90, 120],
  level: ["facil", "misto", "dificil"],
  reveal: [10, 20, 30, 60]
};
const levels = {
  facil: { name: "Fácil", chip: "Perguntas fáceis", note: "Perguntas amplas, com muitas respostas certas." },
  misto: { name: "Misto", chip: "Dificuldade mista", note: "Alterna perguntas amplas e situações específicas." },
  dificil: { name: "Difícil", chip: "Perguntas difíceis", note: "Situações específicas, com poucas respostas certas." }
};
// Também são as regras fixas do modo "Do dia".
const defaults = Object.freeze({ rounds: 7, seconds: 30, level: "facil", categories: themes, hints: true, split: true, reveal: 30 });
const listFormat = new Intl.ListFormat("pt-BR");
const params = new URL(location.href).searchParams;
const inviteCode = params.get("sala")?.toUpperCase() ?? "";
const resumeCode = params.get("partida")?.toUpperCase() ?? inviteCode;
const sharedSeed = params.get("desafio");
const initialChallenge = /^(?:dia-\d{8}|livre-[A-Z2-9]{8})$/.test(sharedSeed) ? sharedSeed : "";
const dayDisplay = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit"
});
const calm = matchMedia("(prefers-reduced-motion: reduce)");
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
let homeState = null;
let queuedRules = null;
let sentAnswer = null;
let lastTick = "";
let lobbySeats = 0;
// Revelação em andamento: cada assento conta os blocos que mine.js já quebrou (filao:dig) até terminar (filao:dug).
let dig = null;
// Conquistas e itens desta partida, para a tela final.
let match = { room: "", unlocked: [], items: new Map() };

// Eventos para áudio e efeitos (audio.js): document.addEventListener("filao:result", ...).
function emit(name, detail = {}) {
  document.dispatchEvent(new CustomEvent(`filao:${name}`, { detail }));
}

function outcomeDetail() {
  const own = view.results[view.you] ?? view.results[0];
  return {
    mode: view.mode,
    kind: own.kind,
    blocks: own.blocks,
    rarity: own.blocks ? normalized(rarityName(own.blocks)) : "nenhuma",
    results: view.results.map(({ kind, blocks }) => ({ kind, blocks })),
    you: view.you
  };
}

function finishDetail() {
  const depths = view.players.map(player => player.depth);
  const depth = depths[view.you] ?? depths[0];
  const best = Math.max(...depths);
  return {
    mode: view.mode,
    depth,
    won: depth === best,
    tie: depths.filter(value => value === best).length > 1,
    players: depths.length,
    goal: challengeGoal
  };
}

function validGoal(value) {
  if (!/^\d{1,3}$/.test(value ?? "")) return null;
  const blocks = Number(value);
  return blocks <= 375 ? blocks : null;
}

function playerKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, "0")).join("");
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function loadStats() {
  const stats = local.get(statsKey);
  return stats && typeof stats === "object" ? stats : {};
}

function statsItems(mode) {
  const stats = loadStats();
  const best = stats.best?.[mode];
  const items = best == null ? [] : [`Recorde: ${best} ${best === 1 ? "bloco" : "blocos"}`];
  const today = dayKey();
  const streak = mode === "daily" ? streakOn(stats, today) : 0;
  if (!streak) return items;
  return [`Sequência: ${streak} ${streak === 1 ? "dia" : "dias"}`, ...items, ...stats.day === today ? [] : ["Jogue hoje para manter"]];
}

function pop(element, size = 1.15) {
  if (!calm.matches) element?.animate([{ scale: 1 }, { scale: size }, { scale: 1 }], { duration: 320, easing: "cubic-bezier(.34, 1.56, .64, 1)" });
}

function ownResults() {
  return view.history.filter(entry => Array.isArray(entry?.results)).map(entry => entry.results[Math.max(0, view.you)]);
}

function achievementItem({ title, description }, locked = false) {
  const item = document.createElement("li");
  item.className = "achievement";
  item.toggleAttribute("data-locked", locked);
  const icon = document.createElement("i");
  icon.setAttribute("aria-hidden", "true");
  const text = document.createElement("div");
  const name = Object.assign(document.createElement("strong"), { textContent: title });
  const note = Object.assign(document.createElement("span"), { textContent: locked ? `Bloqueada · ${description}` : description });
  text.append(name, note);
  item.append(icon, text);
  return item;
}

function checkAchievements(facts) {
  const { stats, unlocked } = unlock(loadStats(), facts);
  if (!unlocked.length) return;
  local.set(statsKey, stats);
  for (const { id, title, description } of unlocked) {
    match.unlocked.push(id);
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.append(Object.assign(document.createElement("small"), { textContent: "Conquista desbloqueada!" }),
      Object.assign(document.createElement("strong"), { textContent: title }),
      Object.assign(document.createElement("span"), { textContent: description }));
    $("#toasts").append(toast);
    setTimeout(() => toast.remove(), 5_500);
    emit("achievement", { id, title, description });
  }
}

function openAchievements() {
  const owned = loadStats().achievements ?? [];
  setText($("#achievements-count"), `${owned.length} de ${achievements.length} desbloqueadas`);
  $("#achievement-list").replaceChildren(...achievements.map(entry => achievementItem(entry, !owned.includes(entry.id))));
  $("#achievements").showModal();
}

function tickCountdown() {
  const element = !view && inPanel("#daily-countdown");
  if (element && !element.hidden) setText(element, `Novo desafio em ${new Date(untilNextDay()).toISOString().slice(11, 19)}`);
}

function error(message = "") {
  const element = $("#error");
  element.textContent = message;
  element.hidden = !message;
}

function urlFor(code, field = "sala") {
  const url = new URL("/escavacao", location.href);
  if (code) url.searchParams.set(field, code);
  return url;
}

function cleanRules(input) {
  const source = input && typeof input === "object" ? input : {};
  const pick = name => choices[name].includes(source[name]) ? source[name] : defaults[name];
  const flag = name => typeof source[name] === "boolean" ? source[name] : defaults[name];
  const picked = Array.isArray(source.categories) ? themes.filter(theme => source.categories.includes(theme)) : [];
  return {
    rounds: pick("rounds"),
    seconds: pick("seconds"),
    level: pick("level"),
    categories: picked.length ? picked : [...themes],
    hints: flag("hints"),
    split: flag("split"),
    reveal: pick("reveal")
  };
}

function rulesOf(data) {
  // Servidores antigos não mandam as regras: valem 7 rodadas de 15 s.
  return data.settings ?? { ...defaults, seconds: 15 };
}

// Formato do parâmetro "regras": rodadas.segundos.nivel.temas.sugestoes (ex.: 7.30.facil.Criaturas-Blocos.1).
function encodeRules(rules) {
  const topics = rules.categories.length === themes.length ? "todos" : rules.categories.join("-");
  return [rules.rounds, rules.seconds, rules.level, topics, rules.hints ? 1 : 0].join(".");
}

function decodeRules(text) {
  const [rounds, seconds, level, topics = "todos", hints = "1"] = String(text ?? "").split(".");
  return cleanRules({
    rounds: Number(rounds),
    seconds: Number(seconds),
    level,
    categories: topics === "todos" ? themes : topics.split("-"),
    hints: hints !== "0"
  });
}

function themeCount(theme, level) {
  const counts = catalog.pool?.[theme];
  if (!counts) return null;
  return level === "misto" ? (counts.facil ?? 0) + (counts.dificil ?? 0) : counts[level] ?? 0;
}

function questionCount(rules) {
  if (!catalog.pool) return null;
  return rules.categories.reduce((total, theme) => total + (themeCount(theme, rules.level) ?? 0), 0);
}

function plannedRounds(rules) {
  const available = questionCount(rules);
  return available === null ? rules.rounds : Math.min(rules.rounds, available);
}

function ruleItems(rules, { duel = false, rounds = rules.rounds, compact = false } = {}) {
  const chosen = themes.filter(theme => rules.categories.includes(theme));
  const topics = chosen.length === themes.length ? "Todos os temas"
    : compact && chosen.length > 2 ? `${chosen.length} temas` : listFormat.format(chosen);
  const items = [
    `${rounds} ${rounds === 1 ? "rodada" : "rodadas"}`,
    compact ? `${rules.seconds} s` : `${rules.seconds} s por resposta`,
    compact ? levels[rules.level]?.name : levels[rules.level]?.chip,
    topics
  ];
  if (!compact || !rules.hints) items.push(rules.hints ? "Com sugestões" : "Sem sugestões");
  if (duel && (!compact || !rules.split)) items.push(rules.split ? "Repetidas dividem os blocos" : "Repetidas valem inteiro");
  if (duel && !compact) items.push(`${rules.reveal} s para ver as respostas`);
  return items.filter(Boolean);
}

function fillChips(list, items) {
  const text = items.join("\n");
  if (list.dataset.text === text) return;
  list.dataset.text = text;
  const tag = list.tagName === "UL" ? "li" : "span";
  list.replaceChildren(...items.map(item => Object.assign(document.createElement(tag), { textContent: item })));
}

function setFooter(rules, rounds) {
  const parts = [`${rounds} ${rounds === 1 ? "rodada" : "rodadas"}`, `${rules.seconds} s por resposta`, levels[rules.level]?.chip];
  setText($("#footer-rules"), parts.filter(Boolean).join(" · "));
}

function rulesEditor(initial, { duel = false, onChange } = {}) {
  const editor = $("#rules-template").content.firstElementChild.cloneNode(true);
  for (const group of editor.querySelectorAll("[data-choice]")) {
    const name = group.dataset.choice;
    group.append(...choices[name].map(value => {
      const label = document.createElement("label");
      label.className = "segment";
      const input = Object.assign(document.createElement("input"), { type: "radio", name, value: String(value) });
      const text = document.createElement("span");
      text.textContent = name === "level" ? levels[value].name : value;
      label.append(input, text);
      return label;
    }));
  }
  editor.querySelector("[data-themes]").append(...themes.map(theme => {
    const label = document.createElement("label");
    label.className = "theme";
    const input = Object.assign(document.createElement("input"), { type: "checkbox", name: "categories", value: theme });
    const check = document.createElement("span");
    check.className = "check";
    check.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.className = "theme-text";
    const name = document.createElement("span");
    name.textContent = theme;
    const count = document.createElement("small");
    count.dataset.count = theme;
    text.append(name, count);
    label.append(input, check, text);
    return label;
  }));
  writeRules(editor, initial);
  setEditorDuel(editor, duel);
  editor.addEventListener("change", event => {
    let note = "";
    if (event.target.name === "categories" && !editor.querySelector('[name="categories"]:checked')) {
      event.target.checked = true;
      note = "Deixe pelo menos um tema marcado.";
    }
    const rules = readRules(editor);
    local.set(settingsKey, rules);
    delete editor.dataset.rounds;
    describeRules(editor, rules, note);
    if (!note) onChange?.(rules);
  });
  return editor;
}

function setEditorDuel(editor, duel) {
  editor.dataset.duel = String(duel);
  for (const element of editor.querySelectorAll("[data-duel]")) element.hidden = !duel;
  describeRules(editor);
}

function readRules(editor) {
  const value = name => editor.querySelector(`[name="${name}"]:checked`)?.value;
  return cleanRules({
    rounds: Number(value("rounds")),
    seconds: Number(value("seconds")),
    level: value("level"),
    reveal: Number(value("reveal")),
    categories: Array.from(editor.querySelectorAll('[name="categories"]:checked'), input => input.value),
    hints: editor.querySelector('[name="hints"]').checked,
    split: editor.querySelector('[name="split"]').checked
  });
}

function writeRules(editor, rules) {
  for (const input of editor.querySelectorAll("input")) {
    input.checked = input.type === "radio" ? input.value === String(rules[input.name])
      : input.name === "categories" ? rules.categories.includes(input.value) : Boolean(rules[input.name]);
  }
}

function describeRules(editor, rules = readRules(editor), note = "") {
  const available = questionCount(rules);
  // Na sala, o servidor informa quantas rodadas valem de fato.
  const rounds = editor.dataset.rounds ? Number(editor.dataset.rounds) : plannedRounds(rules);
  fillChips(editor.querySelector("[data-chips]"), ruleItems(rules, { duel: editor.dataset.duel === "true", rounds, compact: true }));
  setText(editor.querySelector("[data-level-note]"), levels[rules.level]?.note ?? "");
  for (const count of editor.querySelectorAll("[data-count]")) {
    const total = themeCount(count.dataset.count, rules.level);
    count.hidden = total === null;
    if (total !== null) setText(count, `${total} ${total === 1 ? "pergunta" : "perguntas"}`);
  }
  const warning = editor.querySelector("[data-warning]");
  setText(warning, note || (available === 0
    ? "Não há perguntas com esses temas nessa dificuldade. Marque outros temas ou mude a dificuldade."
    : rounds < rules.rounds ? `Só há ${rounds} perguntas com essas regras. A partida terá ${rounds} rodadas.` : ""));
  warning.hidden = !warning.textContent;
}

function fixedRules() {
  return $("#fixed-rules-template").content.firstElementChild.cloneNode(true);
}

function showFixedRules(box, rules, options, note = "") {
  fillChips(box.querySelector("[data-chips]"), ruleItems(rules, options));
  const text = box.querySelector("[data-note]");
  setText(text, note);
  text.hidden = !note;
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
  // Estado completo da sala para módulos como reactions.js (que também chamam a API com room/key).
  emit("state", { view, room, key });
}

function clearOverlays() {
  clearTimeout(dig?.timer);
  dig = null;
  hud.hidden = true;
  hud.replaceChildren();
  reward.hidden = true;
  tags.hidden = true;
  tags.replaceChildren();
}

function showHome({ code = "", nickname = "", challenge = "", goal = null, rules: challengeRules = defaults, mode: preferred = "daily", open = false } = {}) {
  generation++;
  pending = false;
  view = null;
  room = "";
  key = null;
  roomEnded = false;
  challengeGoal = null;
  queuedRules = null;
  rendered = "";
  softFailures = 0;
  game.dataset.phase = "home";
  clearOverlays();
  $("#connection").hidden = true;
  $("#leave").hidden = true;
  panel.innerHTML = home;
  error();

  const form = inPanel("#entrance");
  const field = inPanel("#room-code");
  const toggle = inPanel("#toggle-join");
  const submit = inPanel("#enter");
  const nameField = inPanel("#nickname");
  const modes = Array.from(panel.querySelectorAll("[data-mode]"));
  const editor = rulesEditor(cleanRules(local.get(settingsKey)), { onChange: describeHome });
  const fixed = fixedRules();
  inPanel("#rules-slot").append(editor, fixed);
  editor.querySelector("details").open = open;
  nameField.value = nickname;
  let joining = Boolean(code);
  let mode = joining ? "duel" : challenge ? "challenge" : preferred;
  field.value = validCode.test(code) ? code : "";

  const intro = inPanel("#intro");
  const known = loadStats();
  intro.hidden = Boolean(known.played || known.introClosed);
  const trophies = inPanel("#achievements-open");
  trophies.textContent = `Conquistas ${(known.achievements ?? []).length}/${achievements.length}`;
  trophies.addEventListener("click", openAchievements);
  inPanel("#intro-close").addEventListener("click", () => {
    local.set(statsKey, { ...loadStats(), introClosed: true });
    intro.hidden = true;
    submit.focus();
  });
  const editable = () => mode === "random" || (mode === "duel" && !joining);
  const currentRules = () => editable() ? readRules(editor) : mode === "challenge" ? challengeRules : defaults;

  function describeHome() {
    const rules = currentRules();
    homeState = { rules, rounds: plannedRounds(rules), duel: mode === "duel" };
    setFooter(rules, homeState.rounds);
  }

  function setJoinMode() {
    const duel = mode === "duel";
    game.dataset.play = duel ? "duel" : "solo";
    for (const button of modes) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    inPanel("#name-input").hidden = !duel;
    nameField.disabled = !duel;
    inPanel("#room-input").hidden = !duel || !joining;
    field.disabled = !duel || !joining;
    field.required = duel && joining;
    toggle.hidden = !duel;
    submit.textContent = duel ? (joining ? "Entrar na sala" : "Criar sala")
      : mode === "challenge" ? "Aceitar desafio" : "Iniciar escavação";
    toggle.textContent = joining ? "Quero criar uma sala" : "Tenho um código de convite";
    const headings = {
      daily: ["Escavação do dia", `Edição de ${dayDisplay.format()}. As mesmas perguntas e regras para todo mundo.`],
      random: ["Escavação livre", "Perguntas sorteadas com as regras que você escolher. Quanto menos óbvia a resposta, mais blocos você cava."],
      duel: ["Duelo na mina", "Monte uma sala para 2 a 4 pessoas e respondam às mesmas perguntas ao vivo."],
      challenge: ["Desafio recebido", goal === null
        ? "Jogue as mesmas perguntas, com as mesmas regras, que seu amigo compartilhou."
        : `Seu amigo cavou ${goal} ${goal === 1 ? "bloco" : "blocos"}. Jogue as mesmas perguntas, com as mesmas regras, para tentar superar a marca.`]
    };
    [inPanel("#mode-heading").textContent, inPanel("#mode-description").textContent] = headings[mode];
    const chips = statsItems(mode);
    fillChips(inPanel("#home-stats"), chips);
    inPanel("#home-stats").hidden = !chips.length;
    inPanel("#daily-countdown").hidden = mode !== "daily";
    tickCountdown();
    editor.hidden = !editable();
    setEditorDuel(editor, duel);
    fixed.hidden = editable() || joining;
    if (!fixed.hidden) {
      const rules = currentRules();
      showFixedRules(fixed, rules, { rounds: plannedRounds(rules) }, mode === "daily"
        ? "Regras fixas: todo mundo joga a mesma partida."
        : "As mesmas regras de quem enviou o desafio.");
    }
    describeHome();
    renderDepths();
  }
  emit("screen", { phase: "home" });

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
    const rules = currentRules();
    if (!joining && questionCount(rules) === 0) {
      error("Não há perguntas com essas regras. Marque outros temas ou mude a dificuldade.");
      editor.querySelector("details").open = true;
      return;
    }
    error();
    pending = true;
    submit.disabled = true;
    toggle.disabled = true;
    const ticket = generation;
    const token = joining ? storage.get(storagePrefix + code) ?? playerKey() : playerKey();
    if (joining) storage.set(storagePrefix + code, token);
    const details = joining ? { name } : { name, mode, challenge, settings: mode === "daily" ? undefined : rules };
    try {
      const data = await request(joining ? "join" : "create", code, token, details);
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
        const search = inPanel("#search");
        if (search && !search.disabled && document.activeElement === document.body) search.focus();
      } else if (view?.phase === "reveal" && document.activeElement === document.body) {
        inPanel("#continue")?.focus({ preventScroll: true });
      }
    }
  }
}

function queueConfigure(rules) {
  queuedRules = rules;
  flushConfigure();
}

async function flushConfigure() {
  if (!queuedRules || pending || !view) return;
  const settings = queuedRules;
  queuedRules = null;
  await act("configure", { settings });
  flushConfigure();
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
  paintMiners();
  const depths = Array.from(miners.children, (_, index) => view?.players[index]?.depth ?? 0);
  setMineDepths(depths, {
    solo,
    guides: view?.phase === "question",
    tags: !solo && view?.phase === "reveal",
    player: view?.you ?? 0
  });
}

// Cartões dos mineradores: profundidade ao vivo durante a escavação e coroa para quem lidera sozinho.
function paintMiners() {
  const solo = game.dataset.play === "solo";
  const asking = !solo && view?.phase === "question";
  const shown = Array.from(miners.children, (card, index) => {
    const player = view?.players[index];
    const name = solo ? "Você" : player?.name ?? "Vaga livre";
    const label = card.querySelector(".player-name");
    setText(label, name);
    label.title = name;
    card.querySelector(".miner-self").hidden = solo || !player || view.you !== index;
    const live = dig?.seats[index];
    const depth = live ? live.from + live.gained : player?.depth ?? 0;
    setText(card.querySelector("strong"), String(depth));
    const altitude = card.querySelector(".altitude");
    const state = asking && player ? (view.answered[index] ? "answered" : "waiting") : "";
    setText(altitude, state === "answered" ? "Respondeu" : state ? "Pensando…" : `Y ${64 - depth}`);
    altitude.dataset.state = state;
    return player ? depth : -1;
  });
  const best = Math.max(...shown);
  const unique = shown.filter(depth => depth === best).length === 1;
  Array.from(miners.children).forEach((card, index) => {
    const lead = !solo && unique && best > 0 && shown[index] === best;
    card.querySelector(".miner-lead").hidden = !lead;
    card.toggleAttribute("data-lead", lead);
  });
  setText($("#layer"), layerName(Math.max(0, best)));
}

// Marcadores das rodadas (raridade de cada uma) e a sequência de acertos; revealed = rodadas já mostradas.
function paintProgress(revealed) {
  const track = inHud("[data-track]");
  if (!track) return 0;
  const results = ownResults().slice(0, revealed);
  if (track.children.length !== view.rounds) {
    track.replaceChildren(...Array.from({ length: view.rounds }, () => document.createElement("li")));
  }
  Array.from(track.children).forEach((marker, index) => {
    const result = results[index];
    marker.dataset.tier = index >= results.length ? "" : result?.blocks ? normalized(rarityName(result.blocks)) : "erro";
    marker.toggleAttribute("data-current", index === view.round);
  });
  const streak = results.length - 1 - results.findLastIndex(result => !result?.blocks);
  const combo = inHud("[data-combo]");
  combo.hidden = streak < 2;
  setText(combo, `${streak} seguidas`);
  return streak;
}

function startDig(fresh) {
  const live = fresh && !calm.matches;
  const seats = view.results.map((result, seat) => ({
    blocks: result.blocks,
    from: Math.max(0, (view.players[seat]?.depth ?? 0) - result.blocks),
    gained: 0,
    done: !live || !result.blocks
  }));
  dig = { seats, own: Math.max(0, view.you), live, fresh, tier: "", ownShown: false, listShown: false, timer: 0 };
  // Se mine.js não avisar o fim (filao:dug), a revelação termina sozinha.
  if (live) dig.timer = setTimeout(() => seats.forEach((_, seat) => dug(seat)), Math.max(...seats.map(seat => seat.blocks)) * 450 + 1_500);
  syncDig();
}

function dug(seat) {
  const state = dig?.seats[seat];
  if (!state || state.done) return;
  state.done = true;
  syncDig();
  if (dig?.live) pop(view.mode === "duel" ? tags.children[seat] : reward, 1.22);
}

function syncDig() {
  if (!dig) return;
  for (const state of dig.seats) if (state.done) state.gained = state.blocks;
  const own = dig.seats[dig.own];
  const ownResult = view.results[dig.own];
  const tier = own?.gained >= 8 ? normalized(rarityName(own.gained)) : "";
  if (tier !== dig.tier) {
    dig.tier = tier;
    if (dig.live && tier) {
      if (view.mode !== "duel" && !own.done) pop(reward);
      emit("rarity", { rarity: tier });
    }
  }
  if (view.mode === "duel") {
    for (const tag of tags.children) {
      const state = dig.seats[tag.dataset.seat];
      setText(tag.firstChild, `+${state.gained}`);
      tag.dataset.state = state.done ? "done" : "digging";
    }
  } else if (ownResult) {
    paintReward(ownResult, own);
  }
  paintMiners();
  if (own?.done && !dig.ownShown) {
    dig.ownShown = true;
    const streak = paintProgress(view.history.length);
    if (dig.fresh && ownResult?.blocks && streak >= 2) {
      pop(inHud("[data-combo]"), 1.3);
      emit("combo", { count: streak });
    }
    checkAchievements({ results: ownResults(), depth: view.players[dig.own]?.depth ?? 0 });
  }
  if (!dig.listShown && dig.seats.every(state => state.done)) {
    dig.listShown = true;
    inPanel("#reveal-details").hidden = false;
    inPanel("#dig-status").hidden = true;
  }
}

function paintReward(result, state) {
  const [headline, label] = reward.children;
  reward.dataset.state = state.done ? "done" : "digging";
  reward.dataset.tier = state.gained ? normalized(rarityName(state.gained)) : "";
  if (!result.blocks) {
    setText(headline, result.kind === "timeout" ? "Tempo esgotado" : "Resposta incorreta");
    setText(label, "0 blocos");
    label.dataset.rarity = "sem blocos";
    return;
  }
  setText(headline, `+${state.gained} ${state.gained === 1 ? "bloco" : "blocos"}`);
  const name = !state.done ? (state.gained ? rarityName(state.gained) : "Cavando…")
    : result.kind === "duplicate" ? "Resposta repetida" : rarityName(result.blocks);
  setText(label, name);
  if (state.gained) label.dataset.rarity = normalized(state.done ? rarityOf(result) : name);
  else delete label.dataset.rarity;
}

function render() {
  game.dataset.phase = view.phase;
  game.dataset.play = view.mode === "duel" ? "duel" : "solo";
  $("#leave").hidden = false;
  const screen = `${view.phase}/${view.round}`;
  if (rendered !== screen) {
    // Só conta a partida quando o fim acontece nesta aba: recarregar a tela final não conta de novo.
    const ended = view.phase === "finished" && rendered.startsWith("reveal/");
    // A escavação só é ao vivo quando a revelação vem da pergunta, nesta aba (recarregar mostra o final na hora).
    const fresh = rendered === `question/${view.round}`;
    rendered = screen;
    error();
    clearOverlays();
    if (match.room !== room || (view.phase === "question" && view.round === 0)) match = { room, unlocked: [], items: new Map() };
    if (view.phase === "lobby") renderLobby();
    if (view.phase === "question" || view.phase === "reveal") renderRound(fresh);
    if (view.phase === "finished") renderFinish(ended);
    const target = view.phase === "question"
      ? matchMedia("(pointer: fine)").matches ? inPanel("#search") : inHud("[data-heading]")
      : view.phase === "reveal" ? inPanel("#continue") : inPanel("[data-heading]");
    // Tela nova começa do topo; o campo de resposta continua visível em telas baixas.
    scrollTo({ top: 0 });
    target?.focus({ preventScroll: true });
    if (target?.id === "search") target.scrollIntoView({ block: "nearest" });
    emit("screen", { phase: view.phase, round: view.round, rounds: view.rounds, mode: view.mode });
    if (view.phase === "reveal") emit("result", outcomeDetail());
    if (view.phase === "finished") emit("finish", finishDetail());
  }
  const seated = view.players.filter(Boolean).length;
  if (view.phase === "lobby" && lobbySeats && seated > lobbySeats) emit("join", { count: seated });
  lobbySeats = view.phase === "lobby" ? seated : 0;
  setFooter(rulesOf(view), view.rounds);
  renderDepths();
  syncControls();
  updateTimer();
}

function template(id) {
  panel.replaceChildren($(`#${id}-template`).content.cloneNode(true));
}

function renderLobby() {
  template("lobby");
  const host = view.you === 0;
  inPanel("[data-code]").textContent = view.code;
  inPanel("[data-description]").textContent = host
    ? `Envie o link para até ${view.capacity - 1} amigos e ajuste as regras. Comece quando pelo menos duas pessoas estiverem na sala.`
    : "Quem criou a sala ajusta as regras e dá o sinal de início.";
  const invite = inPanel("#invite-url");
  invite.value = urlFor(view.code).href;
  inPanel("#copy-link").addEventListener("click", async () => {
    const status = inPanel("#copy-status");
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
  if (host) {
    const editor = rulesEditor(rulesOf(view), { duel: true, onChange: queueConfigure });
    editor.querySelector("details").open = true;
    inPanel("#lobby-rules").append(editor);
  } else {
    inPanel("#lobby-rules").append(fixedRules());
  }
  inPanel("#start").addEventListener("click", () => act("start"));
}

function normalized(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim();
}

function optionsFor() {
  return view.question.options ?? categories[view.question.category] ?? [];
}

function rebuildOptions() {
  const input = inPanel("#search");
  const search = normalized(input.value);
  const terms = search.split(" ").filter(Boolean);
  const found = search ? optionsFor().filter(option => {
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
  const list = inPanel("#suggestions");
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
  if (search && !matches.length) searchStatus("Nenhuma opção com esse texto.");
  else if (found.length > matches.length) searchStatus(`${found.length} opções. Continue digitando para refinar.`);
  else searchStatus();
  input.removeAttribute("aria-activedescendant");
  input.setAttribute("aria-expanded", String(matches.length > 0));
  list.scrollTop = 0;
}

function searchStatus(message = "", problem = false) {
  const status = inPanel("#search-status");
  setText(status, message);
  status.hidden = !message;
  status.classList.toggle("problem", problem);
}

function selectOption(name) {
  if (pending || roomEnded || view.answered[view.you]) return;
  selected = name;
  inPanel("#search").value = name;
  dismissSuggestions();
  syncControls();
}

function dismissSuggestions() {
  activeIndex = -1;
  const input = inPanel("#search");
  inPanel("#suggestions").hidden = true;
  inPanel("#search-status").hidden = true;
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}

function setupAnswer(hints) {
  selected = "";
  matches = [];
  activeIndex = -1;
  const input = inPanel("#search");
  input.setAttribute("aria-describedby", "search-status");
  if (hints) {
    input.placeholder = "Digite para buscar…";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", "suggestions");
    input.setAttribute("aria-expanded", "false");
    rebuildOptions();
  } else {
    input.placeholder = "Digite o nome exato…";
  }
  input.addEventListener("input", () => {
    selected = "";
    if (hints) rebuildOptions();
    else searchStatus();
    syncControls();
  });
  input.addEventListener("keydown", event => {
    const list = inPanel("#suggestions");
    if (event.key === "Escape" && !list.hidden) {
      event.preventDefault();
      dismissSuggestions();
      syncControls();
      return;
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key) || !matches.length || list.hidden) return;
    event.preventDefault();
    input.removeAttribute("aria-activedescendant");
    list.querySelector(".suggestion.active")?.classList.remove("active");
    activeIndex = event.key === "ArrowDown"
      ? Math.min(matches.length - 1, activeIndex + 1)
      : activeIndex <= 0 ? matches.length - 1 : activeIndex - 1;
    const option = list.querySelector(`#option-${activeIndex}`);
    option.classList.add("active");
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
    syncControls();
  });
  inPanel("#answer-form").addEventListener("submit", event => {
    event.preventDefault();
    const name = answerChoice();
    if (name) {
      sentAnswer = { room, round: view.round, name };
      if (!calm.matches) {
        inPanel("#dig").animate([{ transform: "scale(.9)" }, { transform: "scale(1.06)" }, { transform: "none" }], { duration: 260, easing: "ease-out" });
      }
      emit("answer", { name });
      act("answer", { answer: name });
    } else if (!hints && normalized(input.value)) {
      searchStatus("Esse nome não está no jogo. Confira a grafia.", true);
    }
  });
}

function answerChoice() {
  const input = inPanel("#search");
  if (!input) return "";
  const search = normalized(input.value);
  if (!rulesOf(view).hints) return search ? optionsFor().find(option => normalized(option) === search) ?? "" : "";
  return matches[activeIndex] || selected || matches.find(option => normalized(option) === search)
    || (search && matches.length === 1 ? matches[0] : "");
}

function playerLabel(seat) {
  if (view.mode !== "duel") return "Sua resposta";
  const name = view.players[seat]?.name ?? `Jogador ${seat + 1}`;
  return seat === view.you ? `${name} (você)` : name;
}

function rarityOf(result) {
  if (result.kind === "duplicate") return "Repetida";
  return result.blocks ? rarityName(result.blocks) : "Sem blocos";
}

function resultNote(result, rules) {
  const share = result.percent == null ? "" : `${result.percent}% dos jogadores deram essa resposta.`;
  if (result.kind === "timeout") return "O tempo acabou antes da resposta.";
  if (result.kind === "wrong") return "Essa resposta não atende à pergunta.";
  if (result.kind === "duplicate") {
    return [rules.split ? "Repetida na sala: os blocos foram divididos." : "Repetida na sala.", share].filter(Boolean).join(" ");
  }
  return share;
}

function blocksText(blocks) {
  const text = document.createElement("b");
  text.append(`+${blocks}`);
  const unit = document.createElement("span");
  unit.className = "sr-only";
  unit.textContent = blocks === 1 ? " bloco" : " blocos";
  text.append(unit);
  return text;
}

function outcomeItem(seat, result, rules) {
  const item = document.createElement("li");
  item.className = "outcome";
  item.dataset.seat = seat;
  item.dataset.kind = result.kind;
  item.style.setProperty("--i", seat);
  if (view.mode === "duel" && seat === view.you) item.dataset.self = "";
  const main = document.createElement("div");
  const who = document.createElement("span");
  who.className = "outcome-who";
  const marker = document.createElement("i");
  marker.setAttribute("aria-hidden", "true");
  who.append(marker, playerLabel(seat));
  const answer = document.createElement("strong");
  answer.className = "outcome-answer";
  answer.textContent = result.kind === "timeout" ? "Sem resposta" : result.name;
  main.append(who, answer);
  const note = resultNote(result, rules);
  if (note) {
    const meta = document.createElement("span");
    meta.className = "outcome-meta";
    meta.textContent = note;
    main.append(meta);
  }
  const score = document.createElement("div");
  score.className = "outcome-score";
  const rarity = document.createElement("small");
  rarity.textContent = rarityOf(result);
  rarity.dataset.rarity = normalized(rarity.textContent);
  score.append(blocksText(result.blocks), rarity);
  item.append(main, score);
  return item;
}

function showReward(result) {
  reward.hidden = false;
  reward.className = `round-reward ${result.blocks ? "gain" : "no-gain"}`;
  reward.replaceChildren(document.createElement("strong"), document.createElement("span"));
}

function renderTags() {
  tags.style.setProperty("--seats", view.results.length);
  tags.replaceChildren(...view.results.map((result, seat) => {
    const tag = document.createElement("div");
    tag.className = "miner-tag";
    tag.dataset.seat = seat;
    tag.dataset.kind = result.kind;
    tag.style.setProperty("--i", seat);
    if (seat === view.you) tag.dataset.self = "";
    tag.style.setProperty("--x", `var(--miner-${seat}-x)`);
    tag.style.setProperty("--y", `var(--miner-${seat}-y)`);
    const blocks = document.createElement("b");
    const answer = document.createElement("span");
    answer.textContent = result.kind === "timeout" ? "Sem resposta" : result.name;
    tag.append(blocks, answer);
    return tag;
  }));
  tags.hidden = false;
}

function renderInsights() {
  const box = inPanel("#insights");
  const note = inPanel("#examples");
  if (!view.insights) {
    box.hidden = true;
    note.hidden = true;
    return;
  }
  const { common, rare, estimated, sampled } = view.insights;
  const visibleAnswers = new Set([...common, ...rare].map(entry => entry.name));
  const frequent = common.slice(0, Math.ceil(visibleAnswers.size / 2));
  const lessFrequent = rare.filter(entry => !frequent.some(known => known.name === entry.name));
  inPanel("#common-heading").textContent = estimated ? "Mais óbvias" : "Mais escolhidas";
  inPanel("#rare-heading").textContent = estimated ? "Menos óbvias" : "Pouco lembradas";
  for (const [selector, entries] of [["#common-answers", frequent], ["#rare-answers", lessFrequent]]) {
    const list = inPanel(selector);
    list.parentElement.hidden = !entries.length;
    for (const entry of entries) {
      const item = document.createElement("li");
      item.textContent = entry.percent == null ? entry.name : `${entry.name} · ${entry.percent}%`;
      list.append(item);
    }
  }
  note.textContent = estimated ? "Raridade estimada enquanto há poucas respostas."
    : `Raridade calculada com ${sampled} respostas válidas do dia.`;
}

function renderRound(fresh = false) {
  template("round");
  hud.replaceChildren($("#hud-template").content.cloneNode(true));
  hud.hidden = false;
  const rules = rulesOf(view);
  inHud("[data-round]").textContent = `Rodada ${view.round + 1} de ${view.rounds}`;
  inHud("[data-category]").textContent = [view.question.category, levels[view.question.level]?.name].filter(Boolean).join(" · ");
  inHud("[data-heading]").textContent = view.question.prompt;
  inHud("#time-bar").max = rules.seconds;
  if (view.phase === "question") {
    paintProgress(view.history.length);
    setupAnswer(rules.hints);
    return;
  }
  paintProgress(view.history.length - 1);
  inPanel("#answer-form").hidden = true;
  inPanel("#reveal").hidden = false;
  if (view.mode === "duel") renderTags();
  else showReward(view.results[view.you]);
  inPanel("#reveal .section-title").hidden = view.mode !== "duel";
  inPanel("#outcomes").append(...view.results.map((result, seat) => outcomeItem(seat, result, rules)));
  renderInsights();
  inPanel("#reveal-details").hidden = true;
  inPanel("#dig-status").hidden = false;
  startDig(fresh);
  inPanel("#continue").addEventListener("click", () => act("ready"));
}

function rankingItem(seat, depth, place) {
  const row = document.createElement("li");
  row.className = "ranking-row";
  row.dataset.seat = seat;
  if (place) {
    const position = document.createElement("span");
    position.className = "outcome-place";
    position.textContent = `${place}º`;
    row.append(position);
  }
  const label = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = view.mode === "duel" ? playerLabel(seat) : "Você";
  const layer = document.createElement("small");
  layer.textContent = `Y ${64 - depth} · ${layerName(depth)}`;
  label.append(name, layer);
  const score = document.createElement("b");
  score.textContent = `${depth} ${depth === 1 ? "bloco" : "blocos"}`;
  row.append(label, score);
  return row;
}

function renderHistory(duel) {
  const rounds = view.history.filter(entry => Array.isArray(entry?.results));
  inPanel("#history-section").hidden = !rounds.length;
  const list = inPanel("#history");
  for (const [index, entry] of rounds.entries()) {
    const item = document.createElement("li");
    item.className = "history-round";
    const meta = document.createElement("p");
    meta.className = "history-meta";
    meta.textContent = `Rodada ${index + 1} · ${entry.category}`;
    const prompt = document.createElement("p");
    prompt.className = "history-prompt";
    prompt.textContent = entry.prompt;
    const answers = document.createElement("ul");
    answers.className = "history-answers";
    const seats = duel ? entry.results.map((_, seat) => seat) : [Math.max(0, view.you)];
    for (const seat of seats) {
      const result = entry.results[seat];
      if (!result) continue;
      const row = document.createElement("li");
      row.dataset.seat = seat;
      row.dataset.kind = result.kind;
      row.style.setProperty("--fill", `${Math.min(100, result.blocks * 4)}%`);
      if (duel) {
        const who = document.createElement("span");
        who.className = "history-player";
        who.textContent = view.players[seat]?.name ?? `Jogador ${seat + 1}`;
        row.append(who);
      }
      const answer = document.createElement("span");
      answer.className = "history-answer";
      answer.textContent = result.kind === "timeout" ? "Sem resposta" : result.name;
      row.append(answer, blocksText(result.blocks));
      answers.append(row);
    }
    item.append(meta, prompt, answers);
    list.append(item);
  }
}

function renderFinish(ended) {
  template("finish");
  const duel = view.mode === "duel";
  const ranking = view.players.map((player, seat) => ({ ...player, seat })).sort((a, b) => b.depth - a.depth);
  const best = ranking[0].depth;
  const heading = inPanel("[data-heading]");
  const description = inPanel("[data-description]");
  if (duel) {
    const winners = ranking.filter(player => player.depth === best);
    const winner = winners[0];
    const names = listFormat.format(winners.map(player => player.name));
    heading.textContent = winners.length > 1 ? "Empate na mina!" :
      winner.seat === view.you ? "Você venceu!" : `${winner.name} venceu!`;
    const verb = winners.length > 1 ? "cavaram" : "cavou";
    description.textContent = `${names} ${verb} ${best} ${best === 1 ? "bloco" : "blocos"} e ${winners.length > 1 ? "chegaram" : "chegou"} mais fundo.`;
  } else {
    // Número na fonte --display: na fonte pixel os dígitos ficam ambíguos.
    heading.replaceChildren(Object.assign(document.createElement("span"), { className: "title-number", textContent: best }),
      ` ${best === 1 ? "bloco cavado" : "blocos cavados"}`);
    description.textContent = `Você terminou em Y ${64 - best}, na camada ${layerName(best).toLowerCase()}.`;
    if (challengeGoal !== null) {
      const comparison = best === challengeGoal ? "Você igualou a marca." :
        best > challengeGoal ? "Você superou a marca." : "A marca ficou com seu amigo.";
      description.textContent += ` ${comparison} A meta era ${challengeGoal} ${challengeGoal === 1 ? "bloco" : "blocos"}.`;
    }
    const share = inPanel("#share-result");
    share.hidden = false;
    share.addEventListener("click", shareResult);
  }
  const day = /^dia-(\d{8})$/.exec(view.challenge ?? "")?.[1];
  // Um desafio recebido com a edição de hoje vale como o desafio do dia.
  const mode = view.mode === "challenge" && day === dayKey() ? "daily" : view.mode;
  if (ended) {
    const blocks = view.players[Math.max(0, view.you)]?.depth ?? 0;
    const { stats, record } = recordGame(loadStats(), { mode, day, blocks });
    local.set(statsKey, stats);
    inPanel("#record-badge").hidden = !record;
    if (record) emit("record", { mode, blocks });
    const { won, tie, players } = finishDetail();
    checkAchievements({ results: ownResults(), depth: blocks, finished: true, mode: view.mode, won, tie, players, streak: mode === "daily" ? stats.streak : 0 });
  }
  const earned = achievements.filter(({ id }) => match.unlocked.includes(id));
  inPanel("#finish-achievements").hidden = !earned.length;
  inPanel("#finish-achievements ul").append(...earned.map(entry => achievementItem(entry)));
  const items = [...match.items].sort((a, b) => b[1] - a[1]).map(([label, count]) => `${count} ${label}`);
  inPanel("#finish-items").hidden = !items.length;
  inPanel("#finish-items").textContent = `Itens coletados: ${items.join(", ")}`;
  const chips = duel ? [] : statsItems(mode);
  fillChips(inPanel("#finish-stats"), chips);
  inPanel("#finish-stats").hidden = !chips.length;
  const list = inPanel("#final-depths");
  for (const { depth, seat } of ranking) {
    list.append(rankingItem(seat, depth, duel ? ranking.findIndex(player => player.depth === depth) + 1 : 0));
  }
  inPanel("#rematch").addEventListener("click", () => act("start"));
  const adjust = inPanel("#adjust");
  if (duel) {
    adjust.addEventListener("click", () => act("configure", { settings: rulesOf(view) }));
  } else {
    adjust.textContent = "Mudar regras";
    adjust.addEventListener("click", () => leave({ open: true }));
  }
  renderHistory(duel);
}

// Uma ação só: o resultado leva o link do desafio, e quem abrir joga as mesmas perguntas com as mesmas regras.
async function shareResult() {
  const url = urlFor(view.challenge, "desafio");
  url.searchParams.set("meta", view.players[0].depth);
  if (view.challenge?.startsWith("livre-")) url.searchParams.set("regras", encodeRules(rulesOf(view)));
  const seat = Math.max(0, view.you);
  const text = shareText({
    challenge: view.challenge,
    blocks: view.players[seat].depth,
    results: view.history.filter(entry => Array.isArray(entry?.results)).map(entry => entry.results[seat]),
    url: url.href
  });
  const status = inPanel("#share-status");
  status.hidden = false;
  // A folha de compartilhamento só aparece em telas de toque; no computador, copiar é o esperado.
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ text });
      status.textContent = "Resultado compartilhado!";
      return;
    } catch (failure) {
      if (failure.name === "AbortError") {
        status.hidden = true;
        return;
      }
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = "Resultado copiado! Quem abrir o link joga as mesmas perguntas com as mesmas regras.";
  } catch {
    const box = Object.assign(document.createElement("textarea"), { value: text, readOnly: true, rows: 3 });
    box.setAttribute("aria-label", "Resultado para copiar");
    status.replaceChildren("Copie o resultado:", box);
    box.select();
  }
}

function syncControls() {
  if (!view) return;
  const busy = pending || roomEnded;
  const host = view.you === 0;
  const rules = rulesOf(view);
  if (view.phase === "lobby") {
    const count = view.players.filter(Boolean).length;
    setText(inPanel("#room-count"), `${count} de ${view.capacity} jogadores`);
    const editor = inPanel(".rules-editor");
    if (editor && !queuedRules && !pending) {
      writeRules(editor, rules);
      editor.dataset.rounds = view.rounds;
      describeRules(editor, rules);
    }
    const fixed = inPanel(".rules-fixed");
    if (fixed) {
      showFixedRules(fixed, rules, { duel: true, rounds: view.rounds },
        `Definidas por ${view.players[0]?.name ?? "quem criou a sala"}.`);
    }
    const start = inPanel("#start");
    start.disabled = busy || !host || count < 2 || questionCount(rules) === 0;
    setText(start, count < 2 ? "Aguardando jogadores…" : !host ? "Aguardando o início…" : "Começar duelo");
  }
  if (view.phase === "question") {
    const answered = view.answered[view.you];
    inPanel("#answer-form").hidden = answered;
    const search = inPanel("#search");
    search.disabled = roomEnded;
    const ready = rules.hints ? Boolean(answerChoice()) : Boolean(normalized(search.value));
    inPanel("#dig").disabled = busy || answered || !ready;
    const status = inPanel("#answer-status");
    status.hidden = !answered;
    if (answered) {
      const waiting = view.players.filter((_, seat) => !view.answered[seat]).map(player => player.name);
      const mine = sentAnswer?.room === room && sentAnswer.round === view.round
        ? `Você respondeu ${sentAnswer.name}.` : "Resposta enviada.";
      setText(status, `${mine} ${waiting.length ? `Aguardando ${listFormat.format(waiting)}.` : "Revelando as respostas…"}`);
    }
  }
  if (view.phase === "reveal") {
    const button = inPanel("#continue");
    const ready = view.ready[view.you];
    button.disabled = busy || ready;
    const readied = view.ready.filter(Boolean).length;
    setText(button, ready ? `Aguardando jogadores… ${readied}/${view.players.length}` :
      view.round + 1 === view.rounds ? "Ver resultado" : "Próxima rodada");
  }
  if (view.phase === "finished") {
    const duel = view.mode === "duel";
    const rematch = inPanel("#rematch");
    rematch.disabled = busy || !host;
    setText(rematch, !host ? "Aguardando quem criou a sala…" : view.mode === "random" ? "Sortear nova partida" : "Jogar de novo");
    const adjust = inPanel("#adjust");
    adjust.hidden = !host || !(duel || view.mode === "random");
    adjust.disabled = busy;
  }
}

function updateTimer() {
  tickCountdown();
  if (!view) return;
  const timer = hud.hidden ? null : inHud("#seconds");
  if (timer) {
    const total = rulesOf(view).seconds;
    const remaining = view.phase === "question"
      ? Math.min(total, Math.max(0, view.deadline + clockOffset - Date.now()) / 1_000)
      : 0;
    const seconds = Math.ceil(remaining);
    const tick = `${room}/${view.round}/${seconds}`;
    if (view.phase === "question" && tick !== lastTick) {
      lastTick = tick;
      emit("tick", { seconds, total });
      if (seconds > 0 && seconds <= 5 && !calm.matches) {
        timer.animate([{ transform: "scale(1.4)" }, { transform: "none" }], { duration: 450, easing: "cubic-bezier(.2, .8, .3, 1)" });
      }
    }
    setText(timer, String(seconds));
    const bar = inHud("#time-bar");
    bar.value = remaining;
    for (const element of [timer.parentElement, bar]) {
      element.classList.toggle("urgent", seconds <= 5);
      element.classList.toggle("warn", seconds > 5 && seconds <= 10);
    }
  }
  const countdown = inPanel("#reveal-timer");
  if (countdown) {
    countdown.hidden = view.phase !== "reveal" || view.deadline == null;
    if (!countdown.hidden) {
      const left = Math.max(0, Math.ceil((view.deadline + clockOffset - Date.now()) / 1_000));
      const next = view.round + 1 === view.rounds ? "O resultado aparece" : "A próxima rodada começa";
      setText(countdown, `${next} em ${left} s ou quando todos estiverem prontos.`);
    }
  }
}

function leave(options = {}) {
  const mode = view?.mode;
  const nickname = mode === "duel" ? view.players[view.you]?.name ?? "" : "";
  history.replaceState(null, "", urlFor(""));
  showHome({ nickname, mode: mode === "random" || mode === "duel" ? mode : "daily", ...options });
  (options.open ? inPanel(".rules-editor summary") : inPanel("#enter"))?.focus();
}

if (catalog.game) {
  for (const element of document.querySelectorAll("[data-game-version]")) element.textContent = catalog.game;
}
$("#help").addEventListener("click", () => {
  const context = view ? { rules: rulesOf(view), rounds: view.rounds, duel: view.mode === "duel" } : homeState;
  if (context) fillChips($("#help-rules"), ruleItems(context.rules, context));
  $("#instructions").showModal();
});
$("#leave").addEventListener("click", () => leave());
// Teclado virtual aberto: a mina encolhe para a pergunta e o campo de resposta caberem juntos na tela.
function fitKeyboard() {
  const screen = window.visualViewport;
  const open = Boolean(screen) && game.dataset.phase === "question" && document.activeElement?.id === "search"
    && innerHeight - screen.height * screen.scale > 120;
  if (game.hasAttribute("data-keyboard") !== open) game.toggleAttribute("data-keyboard", open);
  if (!open) return;
  game.style.setProperty("--visible", `${Math.round(screen.height)}px`);
  window.scrollBy(0, $(".mine-viewport").getBoundingClientRect().top - screen.offsetTop);
}
window.visualViewport?.addEventListener("resize", fitKeyboard);
// Escavação bloco a bloco (mine.js): o placar da revelação acompanha cada bloco quebrado.
document.addEventListener("filao:dig", ({ detail }) => {
  const state = dig?.seats[detail?.seat];
  if (!state || state.done) return;
  state.gained = Math.min(state.blocks, Math.max(state.gained, Number(detail.gained) || 0));
  syncDig();
});
document.addEventListener("filao:dug", ({ detail }) => dug(detail?.seat));
document.addEventListener("filao:drop", ({ detail }) => {
  if (!detail?.self || !view) return;
  const label = detail.label ?? detail.item;
  if (label) match.items.set(label, (match.items.get(label) ?? 0) + 1);
  if (detail.item === "diamante") checkAchievements({ diamond: true });
});
document.addEventListener("focusin", fitKeyboard);
document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
setInterval(poll, 950);
setInterval(updateTimer, 150);

showHome({
  code: inviteCode,
  challenge: initialChallenge,
  goal: initialChallenge ? validGoal(params.get("meta")) : null,
  rules: initialChallenge.startsWith("livre-") ? decodeRules(params.get("regras")) : defaults
});
const rememberedKey = validCode.test(resumeCode) && storage.get(storagePrefix + resumeCode);
if (rememberedKey) {
  const ticket = generation;
  request("state", resumeCode, rememberedKey).then(data => {
    if (ticket === generation && !pending) connect(data, rememberedKey);
  }).catch(failure => {
    if (ticket === generation && !pending && failure.status === 404) error(failure.message);
  });
}
