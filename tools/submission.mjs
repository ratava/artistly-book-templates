// The issue form route. Run by .github/workflows/submission.yml.
//   MODE=check    a submission issue was opened or edited: download its files, check them, comment the result
//   MODE=approve  the maintainer added the "approved" label: check again, then open a pull request adding the folder
// Everything from the issue is data: it is parsed here, never put into a shell command.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checkTemplate, checkPreview, checkEntry, slugify, BOOK_TYPES, BOOK_TYPE_NAMES, MAX_FILE, MAX_PREVIEW } from "./check.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { GITHUB_TOKEN, GITHUB_REPOSITORY, ISSUE_NUMBER, ISSUE_AUTHOR, MODE } = process.env;
const ISSUE_BODY = process.env.ISSUE_BODY || "";
const API = `https://api.github.com/repos/${GITHUB_REPOSITORY}`;
const MARK = "<!-- template-check -->";
const LABEL_OK = "checks passed", LABEL_BAD = "needs changes";

async function gh(method, path, body) {
  const r = await fetch(path.startsWith("http") ? path : API + path, {
    method, headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "artistly-book-templates" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok && r.status !== 404) throw new Error(`GitHub API ${method} ${path}: ${r.status} ${await r.text()}`);
  return r.status === 204 || r.status === 404 ? null : r.json();
}

// the issue form's answers: "### Label\n\nanswer" sections
function formFields(body) {
  const out = {};
  for (const part of body.replace(/\r\n/g, "\n").split(/^### /m).slice(1)) {
    const nl = part.indexOf("\n"), label = part.slice(0, nl).trim(), val = part.slice(nl + 1).trim();
    out[label] = val === "_No response_" ? "" : val;
  }
  return out;
}
const FILE_LINK = /https:\/\/github\.com\/(?:user-attachments\/files\/\d+|[\w.-]+\/[\w.-]+\/files\/\d+)\/[^\s)"'<>\]]+/g;
const IMAGE_LINK = /https:\/\/(?:github\.com\/user-attachments\/assets\/[0-9a-f-]{36}|user-images\.githubusercontent\.com\/[^\s)"'<>\]]+)/gi;

async function download(url, max) {
  const r = await fetch(url, { redirect: "follow", headers: { "User-Agent": "artistly-book-templates" } });
  if (!r.ok) throw new Error(`downloading ${url} gave ${r.status}`);
  const len = +r.headers.get("content-length") || 0;
  if (len > max) throw new Error(`${url} is larger than ${Math.round(max / 1048576)} MB`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > max) throw new Error(`${url} is larger than ${Math.round(max / 1048576)} MB`);
  return buf;
}

async function examine() {
  const f = formFields(ISSUE_BODY), errors = [];
  const name = (f["Template name"] || "").split("\n")[0].trim();
  const typeName = (f["Book type"] || "").trim();
  const bookType = Object.keys(BOOK_TYPE_NAMES).find(k => BOOK_TYPE_NAMES[k] === typeName);
  const description = (f["Description"] || "").replace(/\s+/g, " ").trim();
  const author = ((f["Credit as"] || "").split("\n")[0].trim()) || ISSUE_AUTHOR;
  let authorUrl = (f["Credit link"] || "").split("\n")[0].trim() || `https://github.com/${ISSUE_AUTHOR}`;
  const agree = f["Agreement"] || "";
  if (!bookType) errors.push("Choose the book type.");
  if ((agree.match(/- \[x\]/gi) || []).length < 3) errors.push("Tick all three boxes under Agreement.");
  const files = [...new Set((f["Template file"] || "").match(FILE_LINK) || [])].filter(u => /\.json$/i.test(u));
  const images = [...new Set((f["Preview picture"] || "").match(IMAGE_LINK) || [])];
  let tpl = null, prev = null, check = null, pv = null;
  if (files.length !== 1) errors.push(files.length ? "Attach only one template file." : "Attach the .book-template.json file under Template file (drag it into the box).");
  else { try { tpl = await download(files[0], MAX_FILE); } catch (e) { errors.push(`The template file couldn't be downloaded: ${e.message}.`); } }
  if (images.length !== 1) errors.push(images.length ? "Attach only one preview picture." : "Attach the preview picture under Preview picture (drag the .preview.png the builder made into the box).");
  else { try { prev = await download(images[0], MAX_PREVIEW + 1); } catch (e) { errors.push(`The preview couldn't be downloaded: ${e.message}.`); } }
  if (tpl) { check = checkTemplate(tpl); errors.push(...check.errors); }
  if (prev) { pv = checkPreview(prev); errors.push(...pv.errors); }
  const entry = { name, book_type: bookType, description, author, author_url: authorUrl, licence: "CC0-1.0", added: new Date().toISOString().slice(0, 10), issue: +ISSUE_NUMBER };
  errors.push(...checkEntry(entry, check && check.kind).errors.map(e => e.replace(/^entry\.json: /, "").replace(/"name"/, "Template name").replace(/"description"/, "Description").replace(/"author"/, "Credit as").replace(/"author_url"/, "Credit link")));
  // the name must be new to the library
  try {
    const idx = JSON.parse(readFileSync(join(ROOT, "index.json"), "utf8"));
    if (name && idx.templates.some(t => t.name.toLowerCase() === name.toLowerCase())) errors.push(`The library already has a template called "${name}": choose another name.`);
  } catch (e) { /* no index yet */ }
  return { errors: [...new Set(errors)], entry, tpl, prev, check, pv };
}

const esc = s => String(s).replace(/[<>&`]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "`": "'" }[c]));

async function comment(text) {
  const list = await gh("GET", `/issues/${ISSUE_NUMBER}/comments?per_page=100`) || [];
  const mine = list.find(c => c.user && c.user.type === "Bot" && (c.body || "").includes(MARK));
  const body = `${MARK}\n${text}`;
  if (mine) await gh("PATCH", `/issues/comments/${mine.id}`, { body }); else await gh("POST", `/issues/${ISSUE_NUMBER}/comments`, { body });
}
async function setLabel(ok) {
  await gh("DELETE", `/issues/${ISSUE_NUMBER}/labels/${encodeURIComponent(ok ? LABEL_BAD : LABEL_OK)}`);
  await gh("POST", `/issues/${ISSUE_NUMBER}/labels`, { labels: [ok ? LABEL_OK : LABEL_BAD] });
}

function summary(r) {
  const c = r.check, fonts = [...c.google.map(g => `${esc(g)} (Google Fonts)`), ...c.embedded.map(e => `${esc(e.file)} (${e.licence}, inside the file)`)];
  return `**Checks passed.**\n\n- Name: ${esc(r.entry.name)}\n- Book type: ${BOOK_TYPE_NAMES[r.entry.book_type]} (a ${c.kind} template, language ${esc(c.language)})\n- Fonts: ${fonts.length ? fonts.join(", ") : "the builder's own"}\n- Preview: ${r.pv.width} x ${r.pv.height} pixels\n- Credit: ${esc(r.entry.author)}\n\nThe maintainer will look at it and publish it. Editing the issue runs the checks again.`;
}

async function main() {
  const r = await examine();
  if (MODE === "check") {
    if (r.errors.length) await comment(`**This submission needs a change before it can go in the library:**\n\n${r.errors.map(e => `- ${esc(e)}`).join("\n")}\n\nEdit the issue to fix it (the checks run again), or ask a question here.`);
    else await comment(summary(r));
    await setLabel(!r.errors.length);
    return;
  }
  if (MODE === "approve") {
    if (r.errors.length) { await comment(`**Not published: the checks no longer pass.**\n\n${r.errors.map(e => `- ${esc(e)}`).join("\n")}`); await setLabel(false); process.exitCode = 1; return; }
    let slug = slugify(r.entry.name), n = 2;
    while (existsSync(join(ROOT, "templates", slug))) slug = `${slugify(r.entry.name)}-${n++}`;
    const dir = join(ROOT, "templates", slug); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "template.book-template.json"), r.tpl);
    writeFileSync(join(dir, "preview.png"), r.prev);
    writeFileSync(join(dir, "entry.json"), JSON.stringify(r.entry, null, 2) + "\n");
    const branch = `submission/${ISSUE_NUMBER}-${slug}`;
    const git = (...a) => execFileSync("git", a, { cwd: ROOT, stdio: "inherit" });
    git("config", "user.name", "github-actions[bot]");
    git("config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com");
    git("checkout", "-b", branch);
    git("add", `templates/${slug}`);
    git("commit", "-m", `Add template: ${r.entry.name} (#${ISSUE_NUMBER})`);
    git("push", "origin", branch);
    const pr = await gh("POST", "/pulls", { title: `Add template: ${r.entry.name}`, head: branch, base: "main",
      body: `Adds \`templates/${slug}/\` from issue #${ISSUE_NUMBER}, checked by the submission check.\n\n${summary(r).replace(/\n\nThe maintainer[\s\S]*$/, "")}\n\nMerging publishes it: index.json is rebuilt on main.\n\nCloses #${ISSUE_NUMBER}` });
    await comment(`**Approved.** Pull request: ${pr.html_url}. It goes live in the library when that is merged.`);
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
