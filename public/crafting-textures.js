const zipSignature = { end: 0x06054b50, directory: 0x02014b50, entry: 0x04034b50 };
const pngLimit = 2_000_000;

async function view(file, start, length) {
  return new DataView(await file.slice(start, start + length).arrayBuffer());
}

export async function openTextures(file, paths) {
  const start = Math.max(0, file.size - 65_557);
  const tail = await view(file, start, file.size - start);
  let end = tail.byteLength - 22;
  while (end >= 0 && (tail.getUint32(end, true) !== zipSignature.end
      || end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)) end--;
  if (end < 0) throw new Error("Arquivo JAR inválido.");

  const length = tail.getUint32(end + 12, true);
  const offset = tail.getUint32(end + 16, true);
  const count = tail.getUint16(end + 10, true);
  if (length > 16_000_000 || offset + length > start + end) throw new Error("Arquivo JAR inválido.");
  const central = await view(file, offset, length);
  const decoder = new TextDecoder();
  const entries = new Map();
  for (let pos = 0, index = 0; index < count; index++) {
    if (pos + 46 > length || central.getUint32(pos, true) !== zipSignature.directory) throw new Error("Arquivo JAR inválido.");
    const flags = central.getUint16(pos + 8, true);
    const method = central.getUint16(pos + 10, true);
    const size = central.getUint32(pos + 20, true);
    const unpacked = central.getUint32(pos + 24, true);
    const nameLength = central.getUint16(pos + 28, true);
    const extra = central.getUint16(pos + 30, true);
    const comment = central.getUint16(pos + 32, true);
    const entryOffset = central.getUint32(pos + 42, true);
    const name = decoder.decode(central.buffer.slice(pos + 46, pos + 46 + nameLength));
    if (paths.has(name) && !(flags & 1) && (method === 0 || method === 8)
        && size <= pngLimit && unpacked <= pngLimit && entryOffset + 30 + size <= offset) {
      entries.set(name, { method, size, entryOffset });
    }
    pos += 46 + nameLength + extra + comment;
  }
  if (!entries.size) throw new Error("O arquivo não contém as texturas esperadas.");

  const cache = new Map();
  async function extract({ entryOffset, method, size }) {
    const header = await view(file, entryOffset, 30);
    if (header.getUint32(0, true) !== zipSignature.entry) return null;
    const start = entryOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    if (start + size > offset) return null;
    const blob = file.slice(start, start + size, "image/png");
    if (method === 0) return URL.createObjectURL(blob);
    const reader = blob.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const chunks = [];
    let unpacked = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      unpacked += value.length;
      if (unpacked > pngLimit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return URL.createObjectURL(new Blob(chunks, { type: "image/png" }));
  }

  return {
    size: entries.size,
    get(path) {
      if (!entries.has(path)) return null;
      if (!cache.has(path)) cache.set(path, extract(entries.get(path)).catch(() => null));
      return cache.get(path);
    },
    dispose() {
      for (const promise of cache.values()) promise.then(url => { if (url) URL.revokeObjectURL(url); });
      cache.clear();
    }
  };
}
