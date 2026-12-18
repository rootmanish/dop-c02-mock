// CI gate: every bank file listed in the manifest must pass the schema, ids must be unique across the bank,
// and no .json file may sit in the bank folder without being listed.
import { readFileSync, readdirSync } from "node:fs";
import { validateSet } from "../public/validate.js";

const dir = new URL("../public/bank/", import.meta.url);
const errors = [];
let manifest;
try { manifest = JSON.parse(readFileSync(new URL("manifest.json", dir), "utf8")); }
catch (e) { console.error(`manifest.json: ${e.message}`); process.exit(1); }
if (!Array.isArray(manifest.files) || !manifest.files.length) errors.push('manifest.json: "files" must be a non-empty array.');

const listed = new Set(manifest.files || []);
for (const f of readdirSync(dir)) if (f.endsWith(".json") && f !== "manifest.json" && !listed.has(f)) errors.push(`${f}: not listed in manifest.json`);

const seen = new Map(), perDomain = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
let total = 0, multi = 0;
for (const f of listed) {
  let set;
  try { set = JSON.parse(readFileSync(new URL(f, dir), "utf8")); }
  catch (e) { errors.push(`${f}: ${e.message}`); continue; }
  for (const m of validateSet(set)) errors.push(`${f}: ${m}`);
  for (const q of set.questions || []) {
    if (seen.has(q.id)) errors.push(`${f}: id "${q.id}" already used in ${seen.get(q.id)}`);
    seen.set(q.id, f);
    total++; if (q.choose > 1) multi++; if (perDomain[q.domain] !== undefined) perDomain[q.domain]++;
  }
}
if (errors.length) { console.error(errors.join("\n")); console.error(`\n${errors.length} problem(s).`); process.exit(1); }
console.log(`Bank OK: ${total} questions in ${listed.size} files, ${multi} multi-response.`);
console.log("By domain: " + Object.entries(perDomain).map(([d, n]) => `D${d}=${n}`).join(" "));
