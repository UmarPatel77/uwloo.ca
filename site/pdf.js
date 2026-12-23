// The words of a PDF, a line to a line, read in the browser: enough of the format for the ones Quest makes (an
// unofficial transcript: plain fonts, compressed pages, encrypted with no password to open it). The file never leaves
// the device. Anything it can't read throws, and the page asks for the text pasted instead.

const latin = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
};
const bytesOf = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

// ---------------- the pieces of the file ----------------

const ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
/** The string starting at s[i] ("(…)" or "<…>") → [its characters, where it ends]. */
function readString(s, i) {
  let out = '';
  if (s[i] === '<') {
    const end = s.indexOf('>', i);
    const hex = s.slice(i + 1, end).replace(/\s+/g, '');
    for (let k = 0; k < hex.length; k += 2) out += String.fromCharCode(Number.parseInt(hex.slice(k, k + 2).padEnd(2, '0'), 16));
    return [out, end + 1];
  }
  let depth = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      const oct = /^[0-7]{1,3}/.exec(s.slice(i + 1, i + 4));
      if (oct) {
        out += String.fromCharCode(Number.parseInt(oct[0], 8) & 255);
        i += oct[0].length;
      } else {
        i++;
        if (s[i] === '\r' && s[i + 1] === '\n') i++;
        else if (s[i] !== '\n' && s[i] !== '\r') out += ESCAPES[s[i]] ?? s[i];
      }
    } else if (c === '(' && depth++ === 0) continue;
    else if (c === ')' && --depth === 0) return [out, i + 1];
    else out += c;
  }
  return [out, i];
}
/** A dictionary's string value ("/O (…)" or "/O <…>"), as bytes. */
function stringOf(dict, key) {
  const m = new RegExp(`/${key}\\s*(?=[(<])`).exec(dict);
  return m ? bytesOf(readString(dict, m.index + m[0].length)[0]) : new Uint8Array();
}
const refOf = (dict, key) => new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R`).exec(dict)?.[1] ?? null;
const numberOf = (dict, key) => {
  const m = new RegExp(`/${key}\\s+(-?\\d+)`).exec(dict);
  return m ? Number(m[1]) : null;
};

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------------- opening it: the standard password handler, with the empty password ----------------

/** MD5 (older PDFs' keys are made with it, and the browser's own crypto hasn't got it). */
function md5(bytes) {
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
  const R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const size = ((bytes.length + 8) >> 6) + 1;
  const words = new Int32Array(size * 16);
  bytes.forEach((b, i) => (words[i >> 2] |= b << ((i % 4) * 8)));
  words[bytes.length >> 2] |= 0x80 << ((bytes.length % 4) * 8);
  words[size * 16 - 2] = bytes.length * 8;
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (let at = 0; at < words.length; at += 16) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      const q = i >> 4;
      const f = q === 0 ? (b & c) | (~b & d) : q === 1 ? (d & b) | (~d & c) : q === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = q === 0 ? i : q === 1 ? (5 * i + 1) % 16 : q === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
      const x = (a + f + K[i] + words[at + g]) | 0;
      const r = R[q * 4 + (i % 4)];
      [a, d, c, b] = [d, c, b, (b + ((x << r) | (x >>> (32 - r)))) | 0];
    }
    [a0, b0, c0, d0] = [(a0 + a) | 0, (b0 + b) | 0, (c0 + c) | 0, (d0 + d) | 0];
  }
  return new Uint8Array(new Int32Array([a0, b0, c0, d0]).buffer);
}

function rc4(key, data) {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  let i = 0;
  let j = 0;
  return data.map((b) => {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    return b ^ s[(s[i] + s[j]) & 255];
  });
}

const aesKey = (key, use) => crypto.subtle.importKey('raw', key, 'AES-CBC', false, [use]);
async function aesOpen(key, data) {
  if (data.length < 32) return new Uint8Array();
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: data.slice(0, 16) }, await aesKey(key, 'decrypt'), data.slice(16)));
}
/** AES-CBC over whole blocks with no padding either way, which the browser's own always adds or expects. */
async function aesPlain(key, iv, data, use) {
  if (use === 'encrypt') return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, await aesKey(key, use), data)).slice(0, data.length);
  // A block of padding that decrypts to 16 bytes of 16: encrypt it, chained to the last block.
  const pad = (await aesPlain(key, data.slice(-16), new Uint8Array(16).fill(16), 'encrypt')).slice(0, 16);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, await aesKey(key, use), join(data, pad)));
}

const PAD = [0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a];
/** How to open the file's streams: (object number, generation, bytes) → bytes. dict: its /Encrypt. */
async function opener(dict, id) {
  const v = numberOf(dict, 'V') ?? 0;
  const r = numberOf(dict, 'R') ?? 0;
  const aes = /\/CFM\s*\/AESV[23]/.test(dict);
  if (v >= 5) {
    // AES-256: the file's key is in /UE, under a hash of the password (none) and a salt in /U.
    const U = stringOf(dict, 'U');
    const salt = U.slice(40, 48);
    let k = new Uint8Array(await crypto.subtle.digest('SHA-256', salt));
    if (r >= 6)
      for (let i = 0, last = 0; i < 64 || last > i - 32; i++) {
        const e = await aesPlain(k.slice(0, 16), k.slice(16, 32), join(...Array(64).fill(k)), 'encrypt');
        const mod = e.slice(0, 16).reduce((n, b) => n + b, 0) % 3;
        last = e.at(-1);
        k = new Uint8Array(await crypto.subtle.digest(['SHA-256', 'SHA-384', 'SHA-512'][mod], e));
      }
    const key = await aesPlain(k.slice(0, 32), new Uint8Array(16), stringOf(dict, 'UE').slice(0, 32), 'decrypt');
    return (_, __, data) => aesOpen(key, data);
  }
  const n = v === 1 ? 5 : v === 4 ? 16 : (numberOf(dict, 'Length') ?? 40) / 8;
  const P = numberOf(dict, 'P') | 0;
  const meta = r >= 4 && /\/EncryptMetadata\s+false/.test(dict) ? [255, 255, 255, 255] : [];
  let key = md5(join(PAD, stringOf(dict, 'O').slice(0, 32), [P & 255, (P >> 8) & 255, (P >> 16) & 255, (P >> 24) & 255], id, meta));
  if (r >= 3) for (let i = 0; i < 50; i++) key = md5(key.slice(0, n));
  key = key.slice(0, n);
  return (num, gen, data) => {
    const own = md5(join(key, [num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255], aes ? bytesOf('sAlT') : [])).slice(0, Math.min(n + 5, 16));
    return aes ? aesOpen(own, data) : rc4(own, data);
  };
}

// ---------------- a page's words ----------------

const times = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
/** A page's drawing instructions → [{x, y, s}], each run of text with where it starts. */
function runsOf(src) {
  const out = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  let line = ctm;
  let lead = 0;
  const kept = [];
  let args = [];
  const words = new TextDecoder('windows-1252');
  const show = (s) => {
    const m = times(line, ctm);
    const text = words.decode(bytesOf(s));
    if (text.trim()) out.push({ x: m[4], y: m[5], s: text });
  };
  const move = (x, y) => (line = times([1, 0, 0, 1, x, y], line));
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === '(' || (c === '<' && src[i + 1] !== '<')) {
      const [s, end] = readString(src, i);
      args.push(s);
      i = end;
      continue;
    }
    const word = /^[^\s()<>[\]/%]+/.exec(src.slice(i, i + 64))?.[0];
    if (!word) {
      if (c === '%') while (i < src.length && src[i] !== '\n' && src[i] !== '\r') i++;
      else i++;
      continue;
    }
    i += word.length;
    if (/^[-+.\d]/.test(word)) {
      args.push(Number(word));
      continue;
    }
    const nums = args.filter((x) => typeof x === 'number');
    const text = args.filter((x) => typeof x === 'string').join('');
    if (word === 'q') kept.push(ctm);
    else if (word === 'Q') ctm = kept.pop() ?? ctm;
    else if (word === 'cm') ctm = times(nums.slice(-6), ctm);
    else if (word === 'BT') line = [1, 0, 0, 1, 0, 0];
    else if (word === 'Tm') line = nums.slice(-6);
    else if (word === 'TL') lead = nums.at(-1);
    else if (word === 'Td') move(...nums.slice(-2));
    else if (word === 'TD') {
      lead = -nums.at(-1);
      move(...nums.slice(-2));
    } else if (word === 'T*') move(0, -lead);
    else if (word === 'Tj' || word === 'TJ') show(text);
    else if (word === "'" || word === '"') {
      move(0, -lead);
      show(text);
    }
    args = [];
  }
  return out;
}

/** A PDF's text, top to bottom and left to right, page after page, two spaces between the pieces of a line. */
export async function pdfText(buffer) {
  const bytes = new Uint8Array(buffer);
  const src = latin(bytes);
  if (!src.slice(0, 1024).includes('%PDF-')) throw new Error('not a PDF');
  const objects = new Map(); // number → {gen, dict, at: where its stream starts, or -1}
  for (const m of src.matchAll(/(?:^|[\r\n\s])(\d+)\s+(\d+)\s+obj\b/g)) {
    const from = m.index + m[0].length;
    const end = /\bstream\r?\n|\bendobj\b/g;
    end.lastIndex = from;
    const e = end.exec(src);
    if (!e) continue;
    objects.set(m[1], { gen: Number(m[2]), dict: src.slice(from, e.index), at: e[0].startsWith('stream') ? e.index + e[0].length : -1 });
  }
  const trailer = [...src.matchAll(/\btrailer\b/g)].map((m) => src.slice(m.index, m.index + 4096)).join('\n') + [...objects.values()].filter((o) => /\/Type\s*\/XRef\b/.test(o.dict)).map((o) => o.dict).join('\n');
  const locked = refOf(trailer, 'Encrypt');
  const lock = locked ? objects.get(locked)?.dict : /\/Encrypt\s*(<<[\s\S]*)/.exec(trailer)?.[1];
  const id = /\/ID\s*\[\s*(?=[(<])/.exec(trailer);
  const open = lock ? await opener(lock, id ? bytesOf(readString(trailer, id.index + id[0].length)[0]) : []) : null;

  /** An object's stream, opened and decompressed. */
  const streamOf = async (num) => {
    const o = objects.get(num);
    if (!o || o.at < 0) return '';
    const size = refOf(o.dict, 'Length') ? Number(objects.get(refOf(o.dict, 'Length'))?.dict) : numberOf(o.dict, 'Length');
    let data = bytes.slice(o.at, Number.isFinite(size) ? o.at + size : src.indexOf('endstream', o.at));
    if (open) data = await open(Number(num), o.gen, data);
    return latin(/\/FlateDecode\b|\/Fl\b/.test(o.dict) ? await inflate(data) : data);
  };
  // Newer files keep small objects together in compressed streams.
  for (const [num, o] of [...objects]) {
    if (!/\/Type\s*\/ObjStm\b/.test(o.dict)) continue;
    const s = await streamOf(num);
    const first = numberOf(o.dict, 'First');
    const heads = s.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < heads.length; i += 2) if (!objects.has(String(heads[i]))) objects.set(String(heads[i]), { gen: 0, dict: s.slice(first + heads[i + 1], first + (heads[i + 3] ?? Number.POSITIVE_INFINITY)), at: -1 });
  }

  // The pages in their order: the catalogue's tree of them.
  const pages = [];
  const walk = (num, depth = 0) => {
    const d = objects.get(num)?.dict;
    if (!d || depth > 30) return;
    const kids = /\/Kids\s*\[([^\]]*)\]/.exec(d)?.[1];
    if (kids) for (const k of kids.matchAll(/(\d+)\s+\d+\s+R/g)) walk(k[1], depth + 1);
    else pages.push(d);
  };
  const root = objects.get(refOf(trailer, 'Root'))?.dict ?? '';
  walk(refOf(root, 'Pages'));
  if (!pages.length) throw new Error('no pages');

  const lines = [];
  for (const d of pages) {
    const list = /\/Contents\s*\[([^\]]*)\]/.exec(d)?.[1];
    const parts = [];
    for (const n of list ? [...list.matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => m[1]) : [refOf(d, 'Contents')]) if (n) parts.push(await streamOf(n));
    const runs = runsOf(parts.join('\n')).sort((a, b) => b.y - a.y || a.x - b.x);
    let row = [];
    const put = () => row.length && lines.push(row.sort((a, b) => a.x - b.x).map((r) => r.s.trim()).join('  '));
    for (const r of runs) {
      if (row.length && Math.abs(row[0].y - r.y) > 2) {
        put();
        row = [];
      }
      row.push(r);
    }
    put();
  }
  return lines.join('\n');
}
