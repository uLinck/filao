import craftingCatalog from "./catalog/crafting.json" with { type: "json" };
import { MAX_ATTEMPTS, MAX_ROUNDS, createCraftingChallenge, gradeGuess, recipeLookup, secretGrid } from "./public/crafting-rules.js";

const findCraft = recipeLookup(craftingCatalog.recipes);
const recentCrafts = new Map();

function craftForRound(run, round) {
  if (!recentCrafts.has(run)) {
    if (recentCrafts.size === 24) recentCrafts.delete(recentCrafts.keys().next().value);
    recentCrafts.set(run, []);
  }
  const rounds = recentCrafts.get(run);
  while (rounds.length < round) {
    const excluded = new Set(rounds.map(({ recipe }) => recipe[0]));
    const seed = `${run}/${rounds.length + 1}`;
    rounds.push(createCraftingChallenge(craftingCatalog, seed, excluded));
  }
  return rounds[round - 1];
}

function craftResponse(data, status) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function craftingRequest(request) {
  const method = request.method;
  const params = new URL(request.url).searchParams;
  if (method !== "GET" && method !== "POST") return craftResponse({ error: "Método inválido." }, 405);
  const input = method === "GET"
    ? { run: params.get("run"), round: Number(params.get("round")), guesses: [] }
    : await request.json().catch(() => null);
  const { run, round, guesses } = input ?? {};
  if (typeof run !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(run)
      || !Number.isInteger(round) || round < 1 || round > MAX_ROUNDS) {
    return craftResponse({ error: "Partida ou rodada inválida." }, 400);
  }
  const challenge = craftForRound(run, round);
  const { recipe, pattern, palette } = challenge;
  if (method === "GET") return craftResponse({ palette });

  const available = new Set(palette);
  if (!Array.isArray(guesses) || guesses.length > MAX_ATTEMPTS || guesses.some(cells =>
    !Array.isArray(cells) || cells.length !== 9 || cells.some(item => item !== null && !available.has(item))
  )) return craftResponse({ error: "Confira os itens da mesa." }, 400);

  const [result, count, , width] = recipe;
  const attempts = [];
  let winningGrid;
  for (const cells of guesses) {
    const preview = findCraft(cells);
    if (!preview) return craftResponse({ error: "Essa combinação não forma uma receita." }, 422);
    const { marks, won } = gradeGuess(cells, challenge);
    attempts.push({ result: won ? result : preview[0], marks });
    if (won) {
      winningGrid = cells;
      break;
    }
  }
  const won = Boolean(winningGrid);
  const finished = won || attempts.length === MAX_ATTEMPTS;
  return craftResponse({
    attempts, won, finished,
    ...(finished && { solution: { result, count, cells: winningGrid ?? secretGrid(pattern, width) } })
  });
}
