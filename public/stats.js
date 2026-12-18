// Regras puras de raridade, estatísticas e texto de compartilhamento (sem DOM; testadas em stats.test.js).
const brazilDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
});
const squares = { Comum: "🟫", Incomum: "🟩", Rara: "🟦", Épica: "🟪", Lendária: "🟨" };

export function rarityName(blocks) {
  if (blocks >= 25) return "Lendária";
  if (blocks >= 16) return "Épica";
  if (blocks >= 12) return "Rara";
  if (blocks >= 8) return "Incomum";
  return "Comum";
}

// Mesmo "dia" do servidor (dayKey em rooms.js): AAAAMMDD no horário de Brasília.
export function dayKey(now = new Date()) {
  const { year, month, day } = Object.fromEntries(brazilDay.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${year}${month}${day}`;
}

function nextDay(key) {
  const date = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6)) + 1));
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}

// A sequência continua viva se o último desafio do dia foi hoje ou ontem.
export function streakOn(stats, today) {
  return stats.day === today || (stats.day && nextDay(stats.day) === today) ? stats.streak ?? 0 : 0;
}

// mode "daily" conta a sequência (day = edição AAAAMMDD); "daily" e "random" têm recorde; os demais só contam a partida.
export function recordGame(stats, { mode, day, blocks }) {
  const next = { ...stats, played: (stats.played ?? 0) + 1, best: { ...stats.best } };
  if (mode === "daily" && day && !(stats.day >= day)) {
    next.streak = stats.day && nextDay(stats.day) === day ? (stats.streak ?? 0) + 1 : 1;
    next.day = day;
  }
  const ranked = mode === "daily" || mode === "random";
  const previous = stats.best?.[mode];
  if (ranked) next.best[mode] = Math.max(previous ?? 0, blocks);
  return { stats: next, record: ranked && previous != null && blocks > previous };
}

export function shareText({ challenge, blocks, results, url }) {
  const day = /^dia-\d{4}(\d\d)(\d\d)$/.exec(challenge ?? "");
  const label = day ? `${day[2]}/${day[1]}` : "Livre";
  const row = results.map(result => result?.blocks ? squares[rarityName(result.blocks)] : "⬛").join("");
  return `Filão · ${label} · ${blocks} ${blocks === 1 ? "bloco" : "blocos"}\n${row}\n${url}`;
}

// Brasília não tem horário de verão desde 2019: o desafio novo sai às 03:00 UTC.
// ponytail: fuso fixo; se o horário de verão voltar, calcule com Intl como em dayKey.
export function untilNextDay(now = Date.now()) {
  const day = 86_400_000;
  return day - ((now - 10_800_000) % day + day) % day;
}

const hit = result => result?.blocks > 0;
// Cada conquista olha os fatos do momento: results (resultados próprios da partida até agora), depth,
// finished, mode, won, tie, players, streak (sequência diária) e diamond.
export const achievements = [
  ["primeira-escavacao", "Primeira escavação", "Acerte uma resposta e cave seus primeiros blocos.", f => f.results.some(hit)],
  ["primeira-lendaria", "Achado lendário", "Dê uma resposta Lendária (25 blocos).", f => f.results.some(r => r?.blocks >= 25)],
  ["tres-raras", "Faro de minerador", "Três respostas Raras ou melhores numa partida.", f => f.results.filter(r => r?.blocks >= 12).length >= 3],
  ["sem-erros", "Picareta afiada", "Acerte todas as rodadas de uma partida de 5 ou mais rodadas.", f => f.finished && f.results.length >= 5 && f.results.every(hit)],
  ["cem-blocos", "Cem blocos", "Cave 100 blocos numa partida.", f => f.depth >= 100],
  ["magma", "Chegou ao magma", "Desça até a camada de magma (120 blocos).", f => f.depth >= 120],
  ["tres-dias", "Três dias seguidos", "Jogue o desafio do dia por 3 dias seguidos.", f => f.streak >= 3],
  ["sete-dias", "Uma semana na mina", "Jogue o desafio do dia por 7 dias seguidos.", f => f.streak >= 7],
  ["duelo", "Rei da mina", "Vença um duelo sem empate.", f => f.finished && f.mode === "duel" && f.won && !f.tie],
  ["sala-cheia", "Sala cheia", "Termine um duelo com 4 pessoas.", f => f.finished && f.mode === "duel" && f.players >= 4],
  ["diamante", "Diamantes!", "Encontre um diamante cavando.", f => f.diamond]
].map(([id, title, description, test]) => ({ id, title, description, test }));

// Devolve as conquistas novas e as estatísticas com elas; não repete o que já foi desbloqueado.
export function unlock(stats, facts) {
  const owned = stats.achievements ?? [];
  const known = { results: [], depth: 0, ...facts };
  const unlocked = achievements.filter(({ id, test }) => !owned.includes(id) && test(known));
  return {
    stats: unlocked.length ? { ...stats, achievements: [...owned, ...unlocked.map(({ id }) => id)] } : stats,
    unlocked
  };
}
