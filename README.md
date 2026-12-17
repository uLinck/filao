# Filão

Jogo de perguntas de Minecraft para o navegador, inspirado no "Cave Fundo" do MinePuzzle, com visual e perguntas próprios. Cada resposta certa cava blocos: quanto menos óbvia a resposta, mais fundo você chega. Dá para jogar sozinho (desafio do dia, partida livre ou desafio de um amigo) ou em duelo ao vivo de 2 a 4 pessoas.

No ar em https://filao-duelo.prime-busine-6023.chatgpt.site

## Rodar localmente

Precisa do Node 22.13 ou mais novo (testado no 25). Não há dependências para instalar.

```sh
npm test        # testes das regras das salas
npm run build   # gera dist/ com o servidor, as páginas e o catálogo
npm start       # http://127.0.0.1:4173, com banco SQLite em memória
```

Depois de mudar `public/`, `rooms.js` ou `catalog/catalog.json`, rode `npm run build` e reinicie o `npm start`. A variável `FILAO_PORT` muda a porta.

## Estrutura

| Caminho | O que tem |
|---|---|
| `public/` | Interface: `index.html`, `style.css`, `game.js` (telas e fluxo) e `mine.js` (mina desenhada em canvas) |
| `rooms.js` | Regras e API das salas (`POST /api/salas`): configurações, sorteio das perguntas, pontuação e raridade |
| `rooms.test.js` | Testes, com `node --test` |
| `build.mjs` | Junta páginas, catálogo e API em `dist/server/index.js` e copia as migrações |
| `local.mjs` | Roda o servidor gerado com SQLite em memória |
| `drizzle/` | Migrações do banco: salas e frequência das respostas |
| `catalog/` | Banco de perguntas: `generate.mjs` gera `catalog.json`, e `revisao.md` mostra cada pergunta com as respostas por nível |
| `.openai/hosting.json` | Projeto de hospedagem no ChatGPT Sites |

## Perguntas e raridade

Cada pergunta de `catalog/catalog.json` tem `id`, `category`, `level` (`facil` ou `dificil`), `prompt` e `answers`. Em `answers`, cada resposta certa tem um nível de 1 (a mais óbvia) a 5 (obscura). Sem respostas reais, o nível vira a estimativa de blocos: 1→3, 2→7, 3→12, 4→18 e 5→24. Conforme o pessoal joga, a pontuação se aproxima da frequência real das respostas dos últimos 30 dias, guardada na tabela `answer_frequency`.

Para mudar as perguntas, edite `catalog/generate.mjs`, aumente a constante `VERSION` e gere o catálogo de novo:

```sh
node catalog/generate.mjs <pasta com os dados do Minecraft Java 1.21.11>
```

A pasta precisa ter o conteúdo do `client.jar` da versão 1.21.11 extraído (`data/` e `assets/`) e o `pt_br.json` da mesma versão. Os links estão no começo do gerador. Esses arquivos são da Mojang e não ficam no repositório. O gerador confere o catálogo e para com a lista de erros se encontrar algum problema.

## Publicar

O site é publicado no ChatGPT Sites a partir da `main`. Quem publica é o dono do projeto, pedindo a um agente do Codex que rode `npm test` e `npm run build` e publique pelo fluxo de Sites no projeto de `.openai/hosting.json`. Uma mudança no banco entra como um novo arquivo numerado em `drizzle/`.

## Contribuir

1. Crie uma branch a partir da `main`.
2. Rode `npm test` e jogue uma partida local com `npm start`.
3. Abra um pull request para a `main`.
