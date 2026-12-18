import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";

import catalog from "./catalog/crafting.json" with { type: "json" };

const prefix = "assets/minecraft/";
const route = "/crafting-texture/";
const limit = 2_000_000;

function jarFilename() {
  const home = homedir();
  const root = process.platform === "win32" ? join(process.env.APPDATA ?? join(home, "AppData", "Roaming"), ".minecraft")
    : process.platform === "darwin" ? join(home, "Library", "Application Support", "minecraft")
    : join(home, ".minecraft");
  return process.env.FILAO_MINECRAFT_JAR ?? join(root, "versions", "1.21.11", "1.21.11.jar");
}

function readArchive(zip) {
  const entries = new Map();
  let end = zip.length - 22;
  const min = Math.max(0, zip.length - 65_557);
  while (end >= min && (zip.readUInt32LE(end) !== 0x06054b50
      || end + 22 + zip.readUInt16LE(end + 20) !== zip.length)) end--;
  if (end < min) throw new Error("Arquivo JAR inválido.");
  const count = zip.readUInt16LE(end + 10);
  const start = zip.readUInt32LE(end + 16);
  if (start + zip.readUInt32LE(end + 12) > end) throw new Error("Diretório do JAR inválido.");
  let pos = start;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || zip.readUInt32LE(pos) !== 0x02014b50) throw new Error("Entrada do JAR inválida.");
    const nameLength = zip.readUInt16LE(pos + 28);
    const next = pos + 46 + nameLength + zip.readUInt16LE(pos + 30) + zip.readUInt16LE(pos + 32);
    if (next > end) throw new Error("Entrada do JAR incompleta.");
    const name = zip.toString("utf8", pos + 46, pos + 46 + nameLength);
    const method = zip.readUInt16LE(pos + 10);
    const compressed = zip.readUInt32LE(pos + 20);
    const size = zip.readUInt32LE(pos + 24);
    const offset = zip.readUInt32LE(pos + 42);
    if (name.startsWith(prefix) && !(zip.readUInt16LE(pos + 8) & 1) && (method === 0 || method === 8)
        && size <= limit && compressed <= limit && offset + 30 <= start && zip.readUInt32LE(offset) === 0x04034b50) {
      const content = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
      if (content + compressed <= start) entries.set(name, { method, size, content, compressed });
    }
    pos = next;
  }
  return {
    has: name => entries.has(name),
    get(name) {
      const entry = entries.get(name);
      if (!entry) return null;
      const { method, size, content, compressed } = entry;
      const source = zip.subarray(content, content + compressed);
      const bytes = method === 0 ? source : inflateRawSync(source, { maxOutputLength: limit });
      return bytes.length === size ? bytes : null;
    }
  };
}

const strip = path => path.replace(/^minecraft:/, "");

function mapTextures(jar) {
  function json(path) {
    const bytes = jar.get(prefix + path);
    return bytes ? JSON.parse(bytes.toString("utf8")) : null;
  }

  const models = new Map();
  function layers(name, level = 0) {
    if (!name || level > 16) return {};
    if (!models.has(name)) {
      const model = json(`models/${strip(name)}.json`);
      models.set(name, { ...layers(model?.parent, level + 1), ...model?.textures });
    }
    return models.get(name);
  }

  function modelName(model) {
    if (!model) return null;
    if (typeof model.model === "string") return model.model;
    return model.base ?? modelName(model.fallback ?? model.on_false ?? model.default ?? model.models?.[0]);
  }

  const paths = new Map();
  for (const item of Object.keys(catalog.names)) {
    const id = item.split(":")[0];
    const model = modelName(json(`items/${id}.json`)?.model);
    const texture = layers(model);
    const candidates = [`item/${id}`, texture.layer0, texture.side, texture.all, texture.front, texture.top,
      texture.end, texture.block, texture.particle, `block/${id}`, `item/${id}_16`, ...Object.values(texture)];
    const path = candidates.filter(value => typeof value === "string")
      .map(value => `${prefix}textures/${strip(value)}.png`).find(file => jar.has(file));
    if (path) paths.set(item, path);
  }
  return paths;
}

export function loadLocalTextures() {
  let jar;
  let paths;
  try {
    jar = readArchive(readFileSync(jarFilename()));
    paths = mapTextures(jar);
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("Texturas locais do Minecraft indisponíveis:", error.message);
    return null;
  }
  const urls = new Map([...paths].map(([item, path]) => [route + encodeURIComponent(item) + ".png", path]));
  const module = `export default new Set(${JSON.stringify([...paths.keys()])});`;
  const headers = {
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-cache"
  };

  return {
    size: paths.size,
    fetch(request, remoteAddress) {
      if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remoteAddress)) return null;
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      const path = new URL(request.url).pathname;
      if (path === "/crafting-textures.js") return new Response(request.method === "HEAD" ? null : module, {
        headers: { ...headers, "Content-Type": "text/javascript; charset=utf-8" }
      });
      const entry = urls.get(path);
      if (!entry) return null;
      const png = jar.get(entry);
      if (!png) return null;
      return new Response(request.method === "HEAD" ? null : png, { headers: { ...headers, "Content-Type": "image/png" } });
    }
  };
}
