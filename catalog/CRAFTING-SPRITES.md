# Sprites públicos do Crafting

O arquivo `public/crafting-sprites.png` adapta texturas do **Pixel Perfection Legacy 25.4-75.1**, mantido por **Nova_Wostra** a partir do **Pixel Perfection** de **XSSheep**. O pacote também credita **freejusticehere** e **HexaBlu** por contribuições às texturas.

- [Edição usada e download original](https://modrinth.com/resourcepack/pixel-perfection-legacy/version/M282MZlX)
- [Repositório do pacote](https://github.com/NovaWostra/Pixel-Perfection-Chorus-Eddit)
- [Licença CC BY-SA 4.0 do atlas adaptado](https://creativecommons.org/licenses/by-sa/4.0/)

O atlas reúne as imagens de inventário e ajusta escala, cores, camadas e perspectiva dos blocos para a bancada do Filão. O gerador filtra texturas que coincidem em pixels com as do jogo original.

## Regenerar

Com Python e Pillow, use o ZIP publicado da edição acima e o JAR local do Minecraft Java 1.21.11. O JAR é consultado para obter metadados de modelo e identificar texturas iguais às do jogo original.

```sh
python catalog/generate-crafting-sprites.py <pixel-perfection-legacy.zip> <1.21.11.jar>
```

O comando gera o PNG e `catalog/crafting-sprites.json`. O build serve o atlas com uma URL baseada no hash do arquivo, permitindo cache em navegadores e atualização quando os sprites mudam.
