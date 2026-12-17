const categories = {
  "Blocos": [
    "Areia", "Areia das almas", "Areia vermelha", "Argila", "Barro", "Basalto",
    "Bloco de ametista", "Bloco de cobre", "Bloco de favo de mel", "Bloco de ferro",
    "Bloco de mel", "Bloco de ouro", "Bloco de quartzo", "Calcita", "Minério de carvão",
    "Cascalho", "Cobre cortado", "Coral", "Detritos ancestrais", "Diorito",
    "Esponja", "Gelo", "Gelo azul", "Gelo compactado", "Granito", "Lã",
    "Laje de pedra", "Madeira de carvalho", "Magma", "Micélio", "Minério de cobre",
    "Minério de diamante", "Minério de esmeralda", "Minério de ferro",
    "Minério de lápis-lazúli", "Minério de ouro", "Minério de ouro do Nether",
    "Minério de quartzo do Nether", "Minério de redstone", "Musgo", "Neve em pó",
    "Netherrack", "Obsidiana", "Obsidiana chorosa", "Pedra", "Pedra das profundezas",
    "Pedra luminosa", "Pedra-negra", "Pedregulho", "Prismarinho", "Prismarinho escuro",
    "Purpur", "Raízes pendentes", "Rocha-mãe", "Sedimento das almas", "Terracota",
    "Terracota vitrificada", "Terra", "Terra estéril", "Tijolos de pedra",
    "Tijolos do Nether", "Tronco de bétula", "Tronco de cerejeira", "Tufo", "Vidro",
    "Vidro fosco", "Vidro tingido"
  ],
  "Comidas": [
    "Abóbora", "Alga seca", "Bacalhau assado", "Bacalhau cru", "Baiacu", "Batata",
    "Batata assada", "Batata venenosa", "Beterraba", "Bife", "Biscoito", "Bolo",
    "Carne de coelho assada", "Carne de carneiro assada", "Carne de porco assada",
    "Carne podre", "Cenoura", "Cenoura dourada", "Ensopado de coelho",
    "Ensopado de cogumelos", "Ensopado suspeito", "Fatia de melancia", "Frango assado",
    "Frango cru", "Fruta do coro", "Frutas doces", "Frutas brilhantes", "Maçã",
    "Maçã dourada", "Maçã dourada encantada", "Mel", "Peixe tropical", "Pão",
    "Salmão assado", "Salmão cru", "Sopa de beterraba", "Torta de abóbora"
  ],
  "Itens": [
    "Açúcar", "Arco", "Areia", "Balde de água", "Balde de lava", "Besta", "Bigorna",
    "Bloco de ferro", "Bola de neve", "Braseiro", "Bússola", "Bússola de recuperação",
    "Carvão", "Carvão vegetal", "Corante azul", "Corante branco", "Corante ciano",
    "Corante lilás", "Corante magenta", "Corante preto", "Corante verde", "Corante vermelho",
    "Cristal do End", "Diamante", "Escudo", "Esmeralda", "Estrela do Nether", "Farol",
    "Flecha", "Foguete", "Fornalha", "Fragmento de ametista", "Garrafa de vidro",
    "Gancho de armadilha", "Graveto", "Lã", "Lanterna", "Linha", "Lingote de cobre",
    "Lingote de ferro", "Lingote de netherita", "Lingote de ouro", "Livro", "Luneta",
    "Maçã", "Mapa em branco", "Mesa de encantamentos", "Obsidiana", "Olho do Ender",
    "Papel", "Pérola de Ender", "Picareta de diamante", "Pó de blaze", "Pó de redstone",
    "Pó de pedra luminosa", "Pólvora", "Porta de ferro", "Quartzo do Nether", "Relógio",
    "Sucata de netherita", "Tesoura", "TNT", "Tocha", "Tocha das almas",
    "Totem da imortalidade", "Tridente", "Vara de blaze", "Vara de pescar", "Vidro"
  ],
  "Encantamentos": [
    "Afinidade aquática", "Afiada", "Aspecto flamejante", "Canalização",
    "Carga rápida", "Chama", "Correnteza", "Densidade", "Durabilidade",
    "Eficiência", "Espinhos", "Fortuna", "Impacto", "Infinidade", "Julgamento",
    "Lealdade", "Maldição do desaparecimento", "Maldição da ligação", "Passos gelados",
    "Perfuração", "Peso-pena", "Pilhagem", "Poder", "Proteção", "Proteção contra explosões",
    "Proteção contra fogo", "Proteção contra projéteis", "Rajada de vento",
    "Remendo", "Repulsão", "Respiração", "Ruína dos artrópodes", "Sorte do mar",
    "Toque suave", "Tiro múltiplo"
  ],
  "Biomas": [
    "Badlands", "Badlands arborizadas", "Bosque", "Campos de cogumelos",
    "Cavernas exuberantes", "Cavernas de espeleotemas", "Colinas de cascalho",
    "Deserto", "Ermo do Nether", "Floresta", "Floresta carmesim", "Floresta de bétulas",
    "Floresta distorcida", "Floresta sombria", "Manguezal", "Oceano congelado",
    "Oceano frio", "Oceano morno", "Oceano quente", "Pântano", "Picos congelados",
    "Picos pontiagudos", "Planície", "Planície de girassóis", "Planície nevada",
    "Praia", "Praia nevada", "Pradaria", "Profundezas sombrias", "Rio", "Rio congelado",
    "Savana", "Selva", "Selva de bambu", "Taiga", "Taiga nevada",
    "Vale das almas", "Deltas de basalto"
  ]
};

const prompts = [
  ["Blocos", "Escolha um minério do mundo normal que aparece na pedra.",
    ["Minério de diamante", "Minério de ferro", "Minério de ouro", "Minério de cobre", "Minério de redstone", "Minério de carvão", "Minério de lápis-lazúli", "Minério de esmeralda"]],
  ["Blocos", "Qual bloco desaba quando você tira o chão debaixo dele?",
    ["Areia", "Cascalho", "Areia vermelha"]],
  ["Blocos", "Escolha um bloco encontrado naturalmente no Nether.",
    ["Netherrack", "Areia das almas", "Pedra luminosa", "Detritos ancestrais", "Magma", "Minério de quartzo do Nether", "Minério de ouro do Nether", "Basalto", "Pedra-negra", "Sedimento das almas", "Obsidiana chorosa", "Tijolos do Nether", "Cascalho", "Obsidiana", "Rocha-mãe"]],
  ["Blocos", "Escolha algo que pode aparecer em um monumento oceânico.",
    ["Prismarinho", "Prismarinho escuro", "Esponja", "Bloco de ouro"]],
  ["Blocos", "Escolha um bloco de gelo que pode ser encontrado em icebergs.",
    ["Gelo compactado", "Gelo azul"]],
  ["Comidas", "Qual alimento você pode assar usando peixe cru?",
    ["Salmão assado", "Bacalhau assado"]],
  ["Comidas", "Escolha uma comida que leva cenoura na receita.",
    ["Cenoura dourada", "Ensopado de coelho"]],
  ["Comidas", "O que você pode colocar em uma tigela na bancada?",
    ["Ensopado de cogumelos", "Sopa de beterraba", "Ensopado suspeito", "Ensopado de coelho"]],
  ["Comidas", "Escolha algo que você consegue comer e colher diretamente de uma planta.",
    ["Maçã", "Cenoura", "Batata", "Fatia de melancia", "Frutas doces", "Beterraba", "Frutas brilhantes", "Fruta do coro", "Batata venenosa"]],
  ["Comidas", "Escolha algo comestível que sai pronto de uma fornalha.",
    ["Batata assada", "Bife", "Frango assado", "Salmão assado", "Bacalhau assado", "Carne de porco assada", "Carne de carneiro assada", "Carne de coelho assada", "Alga seca"]],
  ["Itens", "Escolha um equipamento fabricado com linha.",
    ["Arco", "Vara de pescar", "Besta"]],
  ["Itens", "Escolha algo que usa lingote de ferro na receita da bancada.",
    ["Bússola", "Tesoura", "Escudo", "Bigorna", "Porta de ferro", "Besta", "Bloco de ferro"]],
  ["Itens", "Qual item é feito usando papel como ingrediente?",
    ["Livro", "Mapa em branco", "Foguete"]],
  ["Itens", "Escolha algo que usa vidro na receita.",
    ["Garrafa de vidro", "Farol", "Cristal do End"]],
  ["Itens", "Escolha algo fabricado com pólvora.",
    ["TNT", "Foguete"]],
  ["Itens", "Escolha algo que cai quando você derrota um enderman ou um blaze.",
    ["Pérola de Ender", "Vara de blaze"]],
  ["Encantamentos", "Escolha um encantamento exclusivo do tridente.",
    ["Lealdade", "Correnteza", "Canalização"]],
  ["Encantamentos", "Escolha um encantamento exclusivo da besta.",
    ["Tiro múltiplo", "Perfuração", "Carga rápida"]],
  ["Encantamentos", "O que você pode aplicar a um arco no modo sobrevivência?",
    ["Poder", "Infinidade", "Chama", "Impacto", "Remendo", "Durabilidade", "Maldição do desaparecimento"]],
  ["Encantamentos", "Qual encantamento você pode aplicar a uma picareta no modo sobrevivência?",
    ["Fortuna", "Eficiência", "Toque suave", "Durabilidade", "Remendo", "Maldição do desaparecimento"]],
  ["Biomas", "Escolha um bioma que só existe no Nether.",
    ["Floresta carmesim", "Ermo do Nether", "Floresta distorcida", "Vale das almas", "Deltas de basalto"]],
  ["Biomas", "Qual bioma tem neve, gelo ou água congelada aparecendo naturalmente?",
    ["Planície nevada", "Taiga nevada", "Oceano congelado", "Picos congelados", "Rio congelado", "Picos pontiagudos", "Praia nevada", "Bosque"]],
  ["Biomas", "Escolha um bioma subterrâneo.",
    ["Cavernas exuberantes", "Cavernas de espeleotemas", "Profundezas sombrias"]],
  ["Biomas", "Escolha um bioma que tem uma planta ou um fungo no nome.",
    ["Floresta de bétulas", "Selva de bambu", "Planície de girassóis", "Campos de cogumelos"]]
];

const order = new Intl.Collator("pt-BR");
const rarityScores = [4, 8, 12, 16, 19, 21, 22, 23, 24];

export const questions = prompts.map(([category, prompt, answers]) => ({
  category,
  prompt,
  options: [...categories[category]].sort(order.compare),
  scores: Object.fromEntries(answers.map((name, index) => {
    const slot = answers.length === 1 ? 4 : Math.round(index * 8 / (answers.length - 1));
    return [name, rarityScores[slot]];
  }))
}));
