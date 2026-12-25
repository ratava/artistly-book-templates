// Checks for the community template library: a template file (.book-template.json), its preview picture and its
// entry.json. Used by the pull request check, the issue form check and the index builder. Plain Node (20+), no
// packages. The book builder runs the same template rules again before it applies a template from the library.

import { createHash } from "node:crypto";

export const FORMAT = "wesdev-book-template";
export const FORMAT_VERSION = 1;
export const MAX_FILE = 25 * 1024 * 1024;      // a whole template file
export const MAX_FONT = 20 * 1024 * 1024;      // one embedded font
export const MAX_FONTS = 12;
export const MAX_PREVIEW = 3 * 1024 * 1024;
export const BOOK_TYPES = { "picture-book": "picture", "cookbook": "picture", "chapter-book": "prose", "comic": "comic" };
export const BOOK_TYPE_NAMES = { "picture-book": "Picture book", "cookbook": "Cookbook", "chapter-book": "Chapter book or novel", "comic": "Comic or manga" };

const COMMON = ["format", "format_version", "kind", "name", "made", "builder", "language", "embedded_fonts", "missing_fonts"];
const KIND_KEYS = {
  picture: ["font", "fonts", "text_margin_in", "groups"],
  comic: ["font", "fonts", "text_margin_in", "groups", "comic", "comic_fonts"],
  prose: ["base", "print", "fonts_by_language", "weights"],
};
// keys that would carry a book's words, pictures or page list, or anything a page could load or run
const BANNED_KEYS = new Set(["pages", "page", "chapters", "chapter", "cover", "covers", "image", "images", "picture", "pictures",
  "words", "manuscript", "recipes", "recipe", "story", "html", "script", "scripts", "src", "href", "url", "link", "onload", "style"]);
const GOOGLE_REF = /^(google:|https:\/\/(fonts\.google\.com\/specimen\/|github\.com\/google\/fonts\/|raw\.githubusercontent\.com\/google\/fonts\/))/i;
const FONT_FILE = /^[^\\/:*?"<>|\x00-\x1f]{1,120}\.(ttf|otf)$/i;
const isPlain = v => v !== null && typeof v === "object" && !Array.isArray(v);
export const isFontFileName = f => typeof f === "string" && FONT_FILE.test(f) && !/^\.+/.test(f);
export const isGoogleRef = v => typeof v === "string" && GOOGLE_REF.test(v.trim());

// A font's licence from its name table (13: licence description, 14: licence URL): "OFL", "Apache" or null.
// The same test as the book builder's fontLicence.
export function fontLicence(u8) {
  const out = { kind: null, text: "", url: "", sfnt: false };
  try {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), tag = v.getUint32(0);
    if (tag !== 0x00010000 && tag !== 0x4F54544F && tag !== 0x74727565) return out;
    out.sfnt = true;
    const n = v.getUint16(4);
    for (let i = 0; i < n; i++) {
      const r = 12 + i * 16;
      if (String.fromCharCode(v.getUint8(r), v.getUint8(r + 1), v.getUint8(r + 2), v.getUint8(r + 3)) !== "name") continue;
      const off = v.getUint32(r + 8), count = v.getUint16(off + 2), strings = off + v.getUint16(off + 4);
      for (let j = 0; j < count; j++) {
        const e = off + 6 + j * 12, plat = v.getUint16(e), id = v.getUint16(e + 6), len = v.getUint16(e + 8), so = strings + v.getUint16(e + 10);
        if (id !== 13 && id !== 14) continue;
        let s = "";
        if (plat === 3 || plat === 0) for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(v.getUint16(so + k));
        else if (plat === 1) for (let k = 0; k < len; k++) s += String.fromCharCode(v.getUint8(so + k));
        if (id === 13 && s.length > out.text.length) out.text = s;
        if (id === 14 && !out.url) out.url = s;
      }
    }
  } catch (e) { return out; }
  const s = `${out.text} ${out.url}`;
  out.kind = /SIL Open Font License|\bOFL\b|scripts\.sil\.org\/OFL|openfontlicense\.org/i.test(s) ? "OFL" : /Apache License|apache\.org\/licenses/i.test(s) ? "Apache" : null;
  return out;
}

export const sha256 = buf => createHash("sha256").update(buf).digest("hex");

// The template rules. `buf` is the file's bytes. Returns { errors, template, kind, language, google, embedded, files }.
export function checkTemplate(buf) {
  const errors = [], res = { errors, template: null, kind: null, language: null, google: [], embedded: [], files: [] };
  if (buf.length > MAX_FILE) { errors.push(`The file is ${(buf.length / 1048576).toFixed(1)} MB; the most a template may be is 25 MB.`); return res; }
  let t;
  try { t = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buf)); } catch (e) { errors.push(`It isn't a JSON file the builder can read (${e.message}).`); return res; }
  if (!isPlain(t)) { errors.push("It isn't a Book text template."); return res; }
  res.template = t;
  if (t.format !== FORMAT) errors.push(`"format" must be "${FORMAT}": make the file with the book builder's Share template file button.`);
  if (t.format_version !== FORMAT_VERSION) errors.push(`"format_version" must be ${FORMAT_VERSION}.`);
  if (!KIND_KEYS[t.kind]) { errors.push(`"kind" must be "picture", "prose" or "comic".`); return res; }
  res.kind = t.kind;
  if (typeof t.name !== "string" || !t.name.trim() || t.name.length > 80 || /[\\/:*?"<>|\x00-\x1f]/.test(t.name)) errors.push(`"name" must be a name of up to 80 characters without \\ / : * ? " < > |.`);
  const allowed = new Set([...COMMON, ...KIND_KEYS[t.kind]]);
  for (const k of Object.keys(t)) if (!allowed.has(k)) errors.push(`"${k}" doesn't belong in a ${t.kind} template.`);
  if (!KIND_KEYS[t.kind].some(k => t[k] !== undefined)) errors.push("It has no text settings.");
  if (t.language !== undefined && (typeof t.language !== "string" || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(t.language))) errors.push(`"language" must be a language code such as "en".`);
  res.language = typeof t.language === "string" ? t.language : "en";
  for (const k of ["made", "builder"]) if (t[k] !== undefined && (typeof t[k] !== "string" || t[k].length > 80)) errors.push(`"${k}" must be a short piece of text.`);

  // every setting: short values only (no words), no links except Google Fonts, no markup
  const files = new Set(), google = new Set(); let strings = 0;
  const walk = (o, path, depth) => {
    if (depth > 8) { errors.push(`${path} is nested too deeply.`); return; }
    if (Array.isArray(o)) { if (o.length > 50) errors.push(`${path} has too many items.`); o.forEach((v, i) => walk(v, `${path}[${i}]`, depth + 1)); return; }
    if (isPlain(o) && typeof o.google === "string") {   // a Google Fonts file named by its file: { file, google }
      if (Object.keys(o).some(k => k !== "file" && k !== "google")) errors.push(`${path} has keys a font reference doesn't use.`);
      if (o.google.length > 80 || /[<>:/\\\x00-\x1f]/.test(o.google)) errors.push(`${path}.google isn't a Google Fonts family name.`); else google.add(o.google);
      if (o.file !== undefined && !isFontFileName(o.file)) errors.push(`${path}.file isn't a plain font file name.`);
      return;
    }
    if (isPlain(o)) {
      for (const [k, v] of Object.entries(o)) {
        if (!/^[A-Za-z0-9_:-]{1,40}$/.test(k)) { errors.push(`${path} has a key the builder doesn't use ("${String(k).slice(0, 40)}").`); continue; }
        if (BANNED_KEYS.has(k.toLowerCase())) { errors.push(`${path}.${k}: a template holds text settings only, never a book's words, pictures, pages or links.`); continue; }
        if (k === "google" && typeof v === "string") { if (v.length > 80 || /[<>:/\\]/.test(v)) errors.push(`${path}.google isn't a Google Fonts family name.`); else google.add(v); continue; }
        walk(v, `${path}.${k}`, depth + 1);
      }
      return;
    }
    if (typeof o === "string") {
      strings++;
      if (/[\x00-\x08\x0b-\x1f\x7f<>]/.test(o)) { errors.push(`${path} contains characters a setting can't have.`); return; }
      if (isGoogleRef(o)) { if (o.length > 200) errors.push(`${path} is too long.`); else google.add(o.replace(/^google:\s*/i, "").trim()); return; }
      if (/:\/\/|^\/\/|^\s*(javascript|data|vbscript|file):/i.test(o)) { errors.push(`${path} is a link; the only links a template may hold are Google Fonts references.`); return; }
      if (/\.(ttf|otf)$/i.test(o)) { if (!isFontFileName(o)) errors.push(`${path} isn't a plain font file name.`); else files.add(o); return; }
      if (o.length > 80) errors.push(`${path} is ${o.length} characters long: settings are short values, and a template never carries a book's words.`);
      return;
    }
    if (typeof o === "number") { if (!Number.isFinite(o)) errors.push(`${path} isn't a number the builder can use.`); return; }
    if (typeof o === "boolean" || o === null) return;
    errors.push(`${path} has a value the builder doesn't use.`);
  };
  for (const k of KIND_KEYS[t.kind]) if (t[k] !== undefined) walk(t[k], k, 1);
  if (strings > 2000) errors.push("It has far more settings than a template uses.");

  // embedded fonts: plain font file names, open licence by the font's own name table, each one used by a setting
  const emb = t.embedded_fonts;
  if (emb !== undefined) {
    if (!isPlain(emb)) errors.push(`"embedded_fonts" must be an object of fonts.`);
    else {
      const names = Object.keys(emb);
      if (names.length > MAX_FONTS) errors.push(`It carries ${names.length} fonts; the most is ${MAX_FONTS}.`);
      for (const file of names) {
        const e = emb[file];
        if (!isFontFileName(file)) { errors.push(`Embedded font "${String(file).slice(0, 60)}" isn't a plain .ttf or .otf file name.`); continue; }
        if (!isPlain(e)) { errors.push(`Embedded font ${file} is damaged.`); continue; }
        for (const k of Object.keys(e)) if (!["licence", "licence_text", "licence_url", "data"].includes(k)) errors.push(`Embedded font ${file} has "${k}", which doesn't belong there.`);
        if (typeof e.licence_text !== "undefined" && (typeof e.licence_text !== "string" || e.licence_text.length > 4000)) errors.push(`Embedded font ${file}: licence_text is too long.`);
        if (typeof e.licence_url !== "undefined" && (typeof e.licence_url !== "string" || e.licence_url.length > 300 || /[<>"\s]/.test(e.licence_url))) errors.push(`Embedded font ${file}: licence_url isn't a plain link.`);
        if (typeof e.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(e.data)) { errors.push(`Embedded font ${file} is damaged (its data isn't base64).`); continue; }
        const bytes = Buffer.from(e.data, "base64");
        if (bytes.length > MAX_FONT) { errors.push(`Embedded font ${file} is larger than 20 MB.`); continue; }
        const lic = fontLicence(new Uint8Array(bytes));
        if (!lic.sfnt) { errors.push(`Embedded font ${file} isn't a TrueType or OpenType font.`); continue; }
        if (!lic.kind) { errors.push(`Embedded font ${file}: its name table doesn't give the SIL Open Font License or the Apache License, so it can't be shared.`); continue; }
        if (e.licence !== lic.kind) errors.push(`Embedded font ${file} says "${e.licence}" but the font itself says ${lic.kind}.`);
        if (!files.has(file)) errors.push(`Embedded font ${file} isn't used by any setting.`);
        res.embedded.push({ file, licence: lic.kind, size: bytes.length });
      }
    }
  }
  // the library's own rule: everyone who uses the template must get every font, so nothing may be left out
  if (t.missing_fonts !== undefined && !(Array.isArray(t.missing_fonts) && t.missing_fonts.length === 0)) errors.push(`It leaves out fonts (${Array.isArray(t.missing_fonts) ? t.missing_fonts.map(String).join(", ").slice(0, 200) : "missing_fonts"}): a library template must carry every font file it names, under the SIL Open Font License or the Apache License, or use Google Fonts.`);
  const have = new Set(res.embedded.map(x => x.file));
  for (const f of files) if (!have.has(f) && !(Array.isArray(t.missing_fonts) && t.missing_fonts.includes(f))) errors.push(`It names the font file ${f} but doesn't carry it.`);
  res.google = [...google].sort();
  res.files = [...files].sort();
  return res;
}

// A preview picture: a PNG between 200 and 2400 pixels a side, up to 3 MB.
export function checkPreview(buf) {
  const errors = [];
  if (buf.length > MAX_PREVIEW) errors.push(`The preview is ${(buf.length / 1048576).toFixed(1)} MB; the most is 3 MB.`);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 33 || sig.some((b, i) => buf[i] !== b) || buf.toString("latin1", 12, 16) !== "IHDR") { errors.push("The preview must be a PNG picture (the builder's Share template file makes one)."); return { errors }; }
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  if (w < 200 || h < 200 || w > 2400 || h > 2400) errors.push(`The preview is ${w} x ${h} pixels; it must be 200 to 2400 pixels a side.`);
  return { errors, width: w, height: h };
}

// entry.json: what the library shows about a template. `kind` is the template file's kind.
export function checkEntry(e, kind) {
  const errors = [];
  if (!isPlain(e)) return { errors: ["entry.json isn't an object."] };
  const allowed = ["name", "book_type", "description", "author", "author_url", "licence", "added", "issue"];
  for (const k of Object.keys(e)) if (!allowed.includes(k)) errors.push(`entry.json: "${k}" doesn't belong there.`);
  const plain = (v, max) => typeof v === "string" && v.trim() && v.length <= max && !/[\x00-\x08\x0b-\x1f\x7f<>]/.test(v);
  if (!plain(e.name, 80) || /[\\/:*?"|]/.test(e.name)) errors.push(`entry.json: "name" must be up to 80 characters without \\ / : * ? " |.`);
  if (!BOOK_TYPES[e.book_type]) errors.push(`entry.json: "book_type" must be one of ${Object.keys(BOOK_TYPES).join(", ")}.`);
  else if (kind && BOOK_TYPES[e.book_type] !== kind) errors.push(`entry.json says it's a ${BOOK_TYPE_NAMES[e.book_type].toLowerCase()} template, but the file is a ${kind} template.`);
  if (!plain(e.description, 400)) errors.push(`entry.json: "description" must be 1 to 400 characters of plain text.`);
  if (!plain(e.author, 60)) errors.push(`entry.json: "author" must be 1 to 60 characters.`);
  if (e.author_url !== undefined && !(typeof e.author_url === "string" && /^https:\/\/[^\s<>"']{1,200}$/.test(e.author_url))) errors.push(`entry.json: "author_url" must be an https link.`);
  if (e.licence !== "CC0-1.0") errors.push(`entry.json: "licence" must be "CC0-1.0".`);
  if (e.added !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(e.added))) errors.push(`entry.json: "added" must be a date like 2026-12-26.`);
  if (e.issue !== undefined && !Number.isInteger(e.issue)) errors.push(`entry.json: "issue" must be an issue number.`);
  return { errors };
}

export const slugify = s => String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "template";
export const FOLDER_FILES = ["entry.json", "preview.png", "template.book-template.json"];
