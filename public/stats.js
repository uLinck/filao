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
