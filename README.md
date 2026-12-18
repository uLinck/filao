# Filão

Jogo de perguntas de Minecraft para o navegador, inspirado no "Cave Fundo" do MinePuzzle, com visual e perguntas próprios. Cada resposta certa cava blocos: quanto menos óbvia a resposta, mais fundo você chega. Dá para jogar sozinho (desafio do dia, partida livre ou desafio de um amigo) ou em duelo ao vivo de 2 a 4 pessoas.

No ar em https://filao-duelo.prime-busine-6023.chatgpt.site

## Rodar localmente

Precisa do Node 22.13 ou mais novo (testado no 25). Não há dependências para instalar.

```sh
npm test        # testes das salas, do áudio e das estatísticas
npm run build   # gera dist/ com o servidor, as páginas e o catálogo
npm start       # http://127.0.0.1:4173, com banco SQLite em memória
```

Depois de mudar `public/`, `rooms.js` ou `catalog/catalog.json`, rode `npm run build` e reinicie o `npm start`. A variável `FILAO_PORT` muda a porta.

## Estrutura

O menu em `/` abre a Escavação em `/escavacao` e o Crafting em `/crafting`.
No Crafting, o modo Do dia compartilha uma receita por dia, o Livre permite escolher de 1 a 20 rodadas e o Duelo recebe de 2 a 4 jogadores por convite. Cada rodada tem uma receita, uma paleta de 36 ingredientes e até 10 tentativas válidas. No duelo, cada rodada também tem um limite de 3 minutos.
Ao rodar localmente, o Crafting carrega as texturas originais da instalação do Minecraft Java 1.21.11. Se você usa um diretório de instalação personalizado, a variável `FILAO_MINECRAFT_JAR` aponta para o arquivo local. Em ambientes sem esse arquivo, o jogo usa os ícones próprios do Filão.

| Caminho | O que tem |
|---|---|
| `public/` | Interface: `index.html`, `style.css`, `game.js` (telas e fluxo), `mine.js` (mina em canvas, partículas, tremor e confete), `audio.js` + `audio.css` (trilha e efeitos sintetizados com Web Audio, botão Som) e `stats.js` (sequência diária, recordes e texto de compartilhamento) |
| `rooms.js` | Regras e API das salas (`POST /api/salas`): configurações, sorteio das perguntas, pontuação e raridade |
| `*.test.js` | Testes, com `node --test` |
| `build.mjs` | Junta páginas, catálogo e API em `dist/server/index.js` e copia as migrações. Arquivo novo em `public/` precisa entrar no mapa `files` |
| `local.mjs` | Roda o servidor gerado com SQLite em memória |
| `drizzle/` | Migrações do banco: salas e frequência das respostas |
| `catalog/` | Banco de perguntas: `generate.mjs` gera `catalog.json`, e `revisao.md` mostra cada pergunta com as respostas por nível |
| `catalog/crafting.json` | Catálogo de receitas e ingredientes do Minecraft Java 1.21.11 |
| `.openai/hosting.json` | Projeto de hospedagem no ChatGPT Sites |

## Som e efeitos

`game.js` avisa o resto da página por eventos em `document`: `filao:screen` (troca de tela), `filao:answer`, `filao:result` (resultado da rodada, com raridade), `filao:tick` (cada segundo da pergunta), `filao:finish`, `filao:record` (recorde pessoal) e `filao:join` (alguém entrou na sala). `audio.js` e `mine.js` só escutam esses eventos, então dá para mexer no som ou nos efeitos sem tocar na lógica do jogo.

A escavação é bloco a bloco: `mine.js` racha e quebra um bloco por vez e avisa com `filao:dig` (cada bloco), `filao:dug` (fim da escavação de um jogador), `filao:layer` (camada nova) e `filao:drop` (item que caiu). A revelação em `game.js` e o som esperam esses eventos. O ritmo fica em `blockTime()`, no topo de `mine.js`. `game.js` também emite `filao:rarity`, `filao:combo` e `filao:achievement`, e `reactions.js` emite `filao:reaction` (emojis no duelo).

A trilha é original e gerada na hora (ré dórico, sem arquivos de áudio). O som só começa depois do primeiro toque na página, como os navegadores exigem; a tecla M liga e desliga tudo. Animações respeitam o "reduzir movimento" do sistema.

## Perguntas e raridade

Cada pergunta de `catalog/catalog.json` tem `id`, `category`, `level` (`facil` ou `dificil`), `prompt` e `answers`. Em `answers`, cada resposta certa tem um nível de 1 (a mais óbvia) a 5 (obscura). Sem respostas reais, o nível vira a estimativa de blocos: 1→3, 2→7, 3→12, 4→18 e 5→24. Conforme o pessoal joga, a pontuação se aproxima da frequência real das respostas dos últimos 30 dias, guardada na tabela `answer_frequency`.

Para mudar as perguntas, edite `catalog/generate.mjs`, aumente a constante `VERSION` e gere o catálogo de novo:

```sh
node catalog/generate.mjs <pasta com os dados do Minecraft Java 1.21.11>
```

A pasta precisa ter o conteúdo do `client.jar` da versão 1.21.11 extraído (`data/` e `assets/`) e o `pt_br.json` da mesma versão. Os links estão no começo do gerador. Esses arquivos são da Mojang e não ficam no repositório. O gerador confere o catálogo e para com a lista de erros se encontrar algum problema.

## Atualizar o catálogo de Crafting

Use o mesmo diretório extraído do Minecraft Java exigido pelo gerador de perguntas e rode `node catalog/generate-crafting.mjs <diretório>`.

## Publicar

O site é publicado no ChatGPT Sites a partir da `main`. Quem publica é o dono do projeto, pedindo a um agente do Codex que rode `npm test` e `npm run build` e publique pelo fluxo de Sites no projeto de `.openai/hosting.json`. Uma mudança no banco entra como um novo arquivo numerado em `drizzle/`.

## Contribuir

1. Atualize as referências com `git fetch origin` e crie uma branch nova a partir de `origin/main`.
2. Rode `npm test` e `npm run build`, depois jogue uma partida local com `npm start`.
3. Quando for integrar, atualize a `main` local com `git pull --ff-only origin main` antes de fazer o merge da branch.
