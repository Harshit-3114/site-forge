// Minimal ZIP writer (stored entries, no compression).
//
// Dependency-free and synchronous: enough for exporting a handful of
// text files, and it produces archives every unzip tool accepts.
// Sizes are trivially small next to a deflate implementation's value.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** DOS date/time fields for a zip entry header. */
function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  return { dosDate, dosTime };
}

/**
 * Build a ZIP archive (Uint8Array) from a { name: text } file map.
 * `now` is injectable for deterministic tests.
 */
export function createZip(files, now = new Date()) {
  const encoder = new TextEncoder();
  const { dosDate, dosTime } = dosDateTime(now);
  const parts = [];
  const central = [];
  let offset = 0;

  const push = (bytes) => {
    parts.push(bytes);
    offset += bytes.length;
  };
  const u16 = (v) => new Uint8Array([v & 0xff, (v >>> 8) & 0xff]);
  const u32 = (v) => new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);
  const concat = (...chunks) => {
    const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  };

  for (const [name, text] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(String(text));
    const crc = crc32(data);
    const headerOffset = offset;

    push(concat(
      u32(0x04034b50), // local file header signature
      u16(20), // version needed
      u16(0x0800), // UTF-8 filename flag
      u16(0), // stored (no compression)
      u16(dosTime),
      u16(dosDate),
      u32(crc),
      u32(data.length), // compressed size (stored = same)
      u32(data.length), // uncompressed size
      u16(nameBytes.length),
      u16(0), // extra length
      nameBytes,
      data,
    ));

    central.push(concat(
      u32(0x02014b50), // central directory signature
      u16(20), // version made by
      u16(20), // version needed
      u16(0x0800),
      u16(0),
      u16(dosTime),
      u16(dosDate),
      u32(crc),
      u32(data.length),
      u32(data.length),
      u16(nameBytes.length),
      u16(0), // extra
      u16(0), // comment
      u16(0), // disk start
      u16(0), // internal attrs
      u32(0), // external attrs
      u32(headerOffset),
      nameBytes,
    ));
  }

  const centralStart = offset;
  for (const entry of central) push(entry);
  const centralSize = offset - centralStart;

  push(concat(
    u32(0x06054b50), // end of central directory
    u16(0),
    u16(0),
    u16(central.length),
    u16(central.length),
    u32(centralSize),
    u32(centralStart),
    u16(0), // comment length
  ));

  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
