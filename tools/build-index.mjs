// Checks every folder in templates/ and writes index.json, the list the book builder reads.
//   node tools/build-index.mjs           check and write index.json
//   node tools/build-index.mjs --check   check only; fail if index.json isn't what it would write
import { readFileSync, readdirSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checkTemplate, checkPreview, checkEntry, sha256, FOLDER_FILES } from "./check.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const T = join(ROOT, "templates");
const checkOnly = process.argv.includes("--check");

export function checkFolder(dir, slug) {
  const errors = [], at = m => errors.push(`templates/${slug}: ${m}`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 60) at("folder names are lower-case letters, digits and hyphens.");
  const names = readdirSync(dir);
  for (const n of names) if (!FOLDER_FILES.includes(n)) at(`${n} doesn't belong here (a template folder holds only ${FOLDER_FILES.join(", ")}).`);
  for (const n of FOLDER_FILES) if (!names.includes(n)) at(`${n} is missing.`);
  if (errors.length) return { errors };
  const buf = readFileSync(join(dir, "template.book-template.json"));
  const t = checkTemplate(buf); t.errors.forEach(at);
  checkPreview(readFileSync(join(dir, "preview.png"))).errors.forEach(at);
  let e; try { e = JSON.parse(readFileSync(join(dir, "entry.json"), "utf8")); } catch (err) { at(`entry.json can't be read (${err.message}).`); return { errors }; }
  checkEntry(e, t.kind).errors.forEach(at);
  if (errors.length) return { errors };
  return {
    errors, item: {
      id: slug, name: e.name, kind: t.kind, book_type: e.book_type, description: e.description, author: e.author,
      ...(e.author_url ? { author_url: e.author_url } : {}), licence: e.licence, language: t.language,
      file: `templates/${slug}/template.book-template.json`, preview: `templates/${slug}/preview.png`,
      sha256: sha256(buf), size: buf.length, format_version: t.template.format_version,
      fonts: { google: t.google, embedded: t.embedded.map(({ file, licence }) => ({ file, licence })) },
      ...(t.template.made ? { made: t.template.made } : {}), ...(e.added ? { added: e.added } : {}),
    }
  };
}

export function buildIndex() {
  const errors = [], items = [];
  const slugs = existsSync(T) ? readdirSync(T).filter(n => statSync(join(T, n)).isDirectory()).sort() : [];
  for (const n of existsSync(T) ? readdirSync(T) : []) if (!statSync(join(T, n)).isDirectory() && n !== ".gitkeep") errors.push(`templates/${n}: only template folders go in templates/.`);
  for (const slug of slugs) { const r = checkFolder(join(T, slug), slug); errors.push(...r.errors); if (r.item) items.push(r.item); }
  const names = new Map();
  for (const i of items) { const k = i.name.toLowerCase(); if (names.has(k)) errors.push(`templates/${i.id}: the name "${i.name}" is already used by templates/${names.get(k)}.`); names.set(k, i.id); }
  items.sort((a, b) => a.name.localeCompare(b.name));
  return { errors, index: { format: "wesdev-book-template-index", format_version: 1, library: "https://github.com/ratava/artistly-book-templates", licence: "CC0-1.0", templates: items } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { errors, index } = buildIndex();
  if (errors.length) { console.error(errors.map(e => "- " + e).join("\n")); process.exit(1); }
  const text = JSON.stringify(index, null, 2) + "\n", path = join(ROOT, "index.json");
  if (checkOnly) {
    const cur = existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n/g, "\n") : "";
    console.log(`${index.templates.length} template(s) pass.${cur === text ? "" : " index.json will be regenerated when this is merged."}`);
  } else { writeFileSync(path, text); console.log(`index.json: ${index.templates.length} template(s).`); }
}
