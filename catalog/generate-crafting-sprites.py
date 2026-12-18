"""Generate the public sprite atlas from the credited Pixel Perfection Legacy release."""

import argparse
import hashlib
import io
import json
import math
import zipfile
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance


PACK_SHA512 = "cf21aef22ccd0516905ed5c7b2089d7a205b2359dd4ece8d7ecbe9dfdbe20345bdeafe245af34372cb9ddcf86a0dba06198f8afa7dd8dd3f1b30a4e92e54bdb2"
ROOT = Path(__file__).resolve().parents[1]
ASSETS = "assets/minecraft/"
SIZE = 32
COLUMNS = 32
NEAREST = Image.Resampling.NEAREST
HEAD_SKINS = {
    "creeper_head": "entity/creeper/creeper",
    "piglin_head": "entity/piglin/piglin",
    "player_head": "entity/player/wide/steve",
    "skeleton_skull": "entity/skeleton/skeleton",
    "wither_skeleton_skull": "entity/skeleton/wither_skeleton",
    "zombie_head": "entity/zombie/zombie",
}


def read_png(archive, path):
    with Image.open(io.BytesIO(archive.read(path))) as image:
        return image.convert("RGBA")


def frame(image):
    side = min(image.size)
    return image.crop((0, 0, side, side))


def tint(image, rgb):
    red, green, blue, alpha = image.split()
    return Image.merge("RGBA", (*[
        band.point(lambda pixel: round(pixel * color / 255))
        for band, color in zip((red, green, blue), rgb)
    ], alpha))


def face(texture, origin, u, v, light=1):
    """Project a square tile onto one face of an isometric block."""
    side = texture.width
    x, y = origin
    a, b = u
    c, d = v
    scale = side / (a * d - b * c)
    projection = (d * scale, -c * scale, (c * y - d * x) * scale,
                  -b * scale, a * scale, (b * x - a * y) * scale)
    return ImageEnhance.Brightness(texture).enhance(light).transform(
        (SIZE, SIZE), Image.Transform.AFFINE, projection, resample=NEAREST
    )


def block(side, top, flat=False):
    sprite = Image.new("RGBA", (SIZE, SIZE))
    y, height = (10, 6) if flat else (3, 12)
    sprite.alpha_composite(face(side, (4, y + 6), (12, 6), (0, height), 0.87))
    sprite.alpha_composite(face(side, (16, y + 12), (12, -6), (0, height), 0.68))
    sprite.alpha_composite(face(top, (16, y), (12, 6), (-12, 6)))
    return sprite


def banner(wool, patterned):
    sprite = Image.new("RGBA", (SIZE, SIZE))
    draw = ImageDraw.Draw(sprite)
    draw.rectangle((5, 4, 26, 6), fill="#774c2b")
    draw.rectangle((7, 4, 24, 4), fill="#c8925e")
    draw.rectangle((15, 5, 16, 28), fill="#986235")
    sprite.alpha_composite(wool.resize((14, 18), NEAREST), (9, 6))
    draw.rectangle((9, 22, 22, 23), fill=(19, 11, 9, 74))
    if patterned:
        draw.polygon(((16, 10), (20, 14), (16, 19), (12, 14)), fill="#f6e1ab")
    return sprite


def default_model(model):
    while model and model["type"] not in ("minecraft:model", "minecraft:special"):
        entries = model.get("entries") or model.get("cases") or []
        models = model.get("models") or []
        model = model.get("on_false") or model.get("fallback") or (models[0] if models else None) \
            or (entries[0].get("model") if entries else None)
    return model or {}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pack", type=Path)
    parser.add_argument("vanilla_model_reference", type=Path)
    args = parser.parse_args()
    if hashlib.sha512(args.pack.read_bytes()).hexdigest() != PACK_SHA512:
        parser.error("use the pinned Pixel Perfection Legacy 25.4-75.1 release")

    with zipfile.ZipFile(args.pack) as pack, zipfile.ZipFile(args.vanilla_model_reference) as vanilla:
        vanilla_pixels = {
            (image.size, hashlib.sha256(image.tobytes()).digest())
            for name in vanilla.namelist()
            if name.startswith(f"{ASSETS}textures/") and name.endswith(".png")
            for image in [read_png(vanilla, name)]
        }

        @lru_cache(None)
        def texture(name):
            path = f"{ASSETS}textures/{name.removeprefix('minecraft:')}.png"
            try:
                image = read_png(pack, path)
            except KeyError:
                return None
            if (image.size, hashlib.sha256(image.tobytes()).digest()) in vanilla_pixels:
                return None
            return image

        @lru_cache(None)
        def model_json(path):
            for archive in (pack, vanilla):
                try:
                    return json.loads(archive.read(f"{ASSETS}{path}.json"))
                except KeyError:
                    continue
            return {}

        @lru_cache(None)
        def model_textures(name):
            if not name:
                return {}
            model = model_json("models/" + name.removeprefix("minecraft:"))
            return {**model_textures(model.get("parent")), **model.get("textures", {})}

        def inventory_icon(item):
            key, _, variant = item.partition(":")
            selected = default_model(model_json(f"items/{key}").get("model"))
            model = selected.get("base") or selected.get("model")
            values = model_textures(model if isinstance(model, str) else None)

            def resolve(value):
                while value and value.startswith("#"):
                    value = values.get(value[1:])
                return texture(value) if value else None

            if key.endswith("_banner"):
                cloth = texture(f"block/{key.removesuffix('_banner')}_wool")
                if cloth is not None:
                    return banner(frame(cloth), variant == "patterned")

            special = selected.get("model")
            special = special if isinstance(special, dict) else {}
            if special.get("type") == "minecraft:shulker_box":
                skin = texture("entity/shulker/" + special["texture"].removeprefix("minecraft:"))
                if skin is not None:
                    rim = skin.crop((16, 16, 32, 28))
                    side = Image.new("RGBA", (16, 16))
                    side.paste(rim, (0, 0))
                    side.paste(skin.crop((16, 44, 32, 48)), (0, 12))
                    return block(side, skin.crop((16, 0, 32, 16)))
            if special.get("type") == "minecraft:conduit":
                skin = texture("entity/conduit/base")
                if skin is not None:
                    sprite = block(skin.crop((6, 6, 12, 12)), skin.crop((6, 0, 12, 6)))
                    return sprite
            if key in HEAD_SKINS:
                skin = texture(HEAD_SKINS[key])
                if skin is not None:
                    return block(skin.crop((8, 8, 16, 16)), skin.crop((8, 0, 16, 8)))

            layer_keys = sorted((name for name in values if name.startswith("layer") and name[5:].isdigit()),
                                key=lambda layer: int(layer[5:]))
            layers = [(name, resolve(values[name])) for name in layer_keys]
            if layers and layers[0][1] is not None:
                sprite = Image.new("RGBA", (SIZE, SIZE))
                sources = selected.get("tints", [])
                for name, image in layers:
                    if image is None:
                        continue
                    index = int(name[5:])
                    image = frame(image).resize((SIZE, SIZE), NEAREST)
                    if index < len(sources):
                        source = sources[index]
                        color = source.get("value", source.get("default"))
                        if isinstance(color, int):
                            rgb = tuple((color >> shift) & 255 for shift in (16, 8, 0))
                            image = tint(image, rgb)
                        elif isinstance(color, list):
                            image = tint(image, tuple(round(channel * 255) for channel in color))
                    sprite.alpha_composite(image)
                if sprite.getbbox():
                    return sprite

            item_texture = texture(f"item/{key}") or texture(f"item/{key}_16")
            if item_texture is not None:
                return frame(item_texture).resize((SIZE, SIZE), NEAREST)

            side = next((image for value in (
                values.get("side"), values.get("all"), values.get("front"), f"block/{key}",
                values.get("top"), values.get("end"), values.get("texture"),
                values.get("block"), values.get("particle"),
            ) if (image := resolve(value)) is not None), None)
            if side is None:
                return None
            top = resolve(values.get("top")) or resolve(values.get("end")) or side
            return block(frame(side), frame(top), key.endswith(("_slab", "_carpet", "_pressure_plate")))

        catalog = json.loads((ROOT / "catalog/crafting.json").read_text(encoding="utf8"))
        tiles, indexes, sprites, missing = {}, {}, [], []
        for item in sorted(catalog["names"]):
            sprite = inventory_icon(item)
            if sprite is None or not sprite.getbbox():
                missing.append(item)
                continue
            pixels = sprite.tobytes()
            if pixels not in indexes:
                indexes[pixels] = len(sprites)
                sprites.append(sprite)
            tiles[item] = indexes[pixels]

    atlas = Image.new("RGBA", (COLUMNS * SIZE, math.ceil(len(sprites) / COLUMNS) * SIZE))
    for index, sprite in enumerate(sprites):
        atlas.paste(sprite, (index % COLUMNS * SIZE, index // COLUMNS * SIZE))
    atlas.save(ROOT / "public/crafting-sprites.png", optimize=True)
    manifest = {"size": SIZE, "columns": COLUMNS, "tiles": tiles}
    (ROOT / "catalog/crafting-sprites.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf8", newline="\n"
    )
    print(f"{len(tiles)} items, {len(sprites)} distinct sprites, {len(missing)} fallbacks")
    print(", ".join(missing))


if __name__ == "__main__":
    main()
