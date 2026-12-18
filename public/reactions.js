// Reações com emoji no duelo. Ouve "filao:state" (game.js) e chama a API da sala.
import { version } from "./catalog.js";

// Mesma lista e ordem de REACTIONS em rooms.js.
const reactions = [
  ["👏", "aplausos"],
  ["😂", "risada"],
  ["😱", "susto"],
  ["🔥", "fogo"],
  ["😭", "choro"],
  ["🤯", "cabeça explodindo"],
  ["💎", "diamante"],
  ["\u26CF\uFE0F", "picareta"]
];
// Um pouco acima dos 700 ms do servidor, para a oscilação da rede não virar 429.
const GAP = 800;
const SHOW = 2_200;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const viewport = document.querySelector(".mine-viewport");
const bar = document.createElement("div");
const layer = document.createElement("div");
let current = null;
let seen = [];
let turns = [];
let lastSent = 0;

bar.className = "reaction-bar";
bar.setAttribute("role", "group");
bar.setAttribute("aria-label", "Reações");
bar.hidden = true;
bar.append(...reactions.map(([emoji, name], index) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = emoji;
  button.title = `Reagir com ${name} (tecla ${index + 1})`;
  button.setAttribute("aria-label", `Reagir com ${name}`);
  button.setAttribute("aria-keyshortcuts", String(index + 1));
  button.addEventListener("click", () => send(emoji));
  return button;
}));
document.querySelector(".miners").after(bar);
layer.className = "reaction-layer";
layer.setAttribute("aria-hidden", "true");

function show(seat, emoji, self) {
  if (!layer.isConnected) viewport.append(layer);
  const bubble = document.createElement("span");
  bubble.className = "reaction-float";
  bubble.dataset.seat = seat;
  bubble.textContent = emoji;
  const lane = `${(seat + 1) * 100 / (current.players + 1)}%`;
  bubble.style.setProperty("--x", `var(--miner-${seat}-x, ${lane})`);
  bubble.style.setProperty("--y", `var(--miner-${seat}-y, 50%)`);
  // Na revelação, a etiqueta da resposta ocupa o espaço sobre o minerador: o emoji nasce acima dela.
  const tag = document.querySelector(`#miner-tags:not([hidden]) [data-seat="${seat}"]`);
  bubble.style.setProperty("--lift", `${tag ? tag.offsetHeight + 8 : 0}px`);
  // Reações seguidas do mesmo assento alternam de lado e desviam um pouco para não se cobrirem.
  turns[seat] = ((turns[seat] ?? -1) + 1) % 3;
  bubble.style.setProperty("--dx", `${[0, 16, -16][turns[seat]]}px`);
  bubble.style.setProperty("--drift", `${Math.round(Math.random() * 24 - 12)}px`);
  if (calm.matches) layer.querySelectorAll(`[data-seat="${seat}"]`).forEach(old => old.remove());
  layer.append(bubble);
  setTimeout(() => bubble.remove(), SHOW);
  document.dispatchEvent(new CustomEvent("filao:reaction", { detail: { seat, self, emoji } }));
}

async function send(emoji) {
  if (!current || bar.hidden || Date.now() - lastSent < GAP) return;
  lastSent = Date.now();
  bar.dataset.wait = "";
  setTimeout(() => delete bar.dataset.wait, GAP);
  show(current.you, emoji, true);
  try {
    // Reação é passageira: limite (429) ou falha de rede não interrompem a partida.
    await fetch(`/api/salas/${current.room}/react`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: current.key, emoji, catalogVersion: version }),
      signal: AbortSignal.timeout(6_000)
    });
  } catch { /* A próxima reação tenta de novo. */ }
}

document.addEventListener("filao:state", ({ detail: { view, room, key } }) => {
  bar.hidden = view.mode !== "duel";
  if (bar.hidden) return;
  const fresh = room !== current?.room;
  if (fresh) seen = [];
  current = { room, key, you: view.you, players: view.players.length };
  (view.reactions ?? []).forEach((reaction, seat) => {
    if (!reaction || seen[seat] === reaction.at) return;
    seen[seat] = reaction.at;
    // A própria reação já apareceu no clique; ao entrar na sala, as antigas não reaparecem.
    if (!fresh && seat !== view.you) show(seat, reaction.emoji, false);
  });
});

document.addEventListener("filao:screen", ({ detail }) => {
  if (detail.phase !== "home") return;
  bar.hidden = true;
  current = null;
  layer.replaceChildren();
});

document.addEventListener("keydown", event => {
  if (bar.hidden || !/^[1-8]$/.test(event.key) || event.repeat || event.ctrlKey || event.metaKey || event.altKey
    || event.isComposing || event.target.closest?.("input, textarea, select, [contenteditable]")
    || document.querySelector("dialog[open]")) return;
  send(reactions[event.key - 1][0]);
});
