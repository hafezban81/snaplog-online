// Checks Suggest SOR matching against sql/snaplog-sor.sql.
// Run: node tools/suggest-sor-test.js
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const {execFileSync} = require("child_process");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");

const inline = html.match(/<script>\n([\s\S]*?)\n<\/script>/);
if (!inline) throw new Error("inline script not found");
const scriptPath = path.join("/tmp", "snaplog-inline.js");
fs.writeFileSync(scriptPath, inline[1]);
execFileSync(process.execPath, ["--check", scriptPath], {stdio: "inherit"});

const block = html.match(/\/\* sor-suggest:start \*\/([\s\S]*?)\/\* sor-suggest:end \*\//);
if (!block) throw new Error("sor-suggest block not found");
if (!/const APP_VER="2026-12-06\.25"/.test(html)) throw new Error("APP_VER was not bumped");

function parseSor(sql) {
  const rows = [];
  const re = /^\('((?:[^']|'')*)','((?:[^']|'')*)','((?:[^']|'')*)','((?:[^']|'')*)',(-?[0-9.]+)\)/gm;
  let m;
  while ((m = re.exec(sql))) {
    const un = s => s.replace(/''/g, "'");
    rows.push({section: un(m[1]), ref: un(m[2]), description: un(m[3]), uom: un(m[4]), rate: +m[5]});
  }
  return rows;
}
const sorRows = parseSor(fs.readFileSync(path.join(root, "sql/snaplog-sor.sql"), "utf8"));
if (sorRows.length !== 12016) throw new Error("expected 12016 SOR rows, parsed " + sorRows.length);

const ctx = {sorRows, console};
vm.createContext(ctx);
vm.runInContext(block[1] + "\n;globalThis.sorSuggest=sorSuggest;globalThis.sorSynCount=()=>Object.keys(SOR_SYN).length;", ctx);
if (ctx.sorSynCount() !== 121) throw new Error("expected 121 synonym entries, got " + ctx.sorSynCount());

const hay = r => (r.ref + " " + r.description).toLowerCase();
function suggest(text) {
  const out = ctx.sorSuggest(text);
  return out;
}
function allMatches(text) {
  const groups = suggest(text).groups;
  if (!groups.length) return [];
  return sorRows.filter(r => groups.every(terms => terms.some(w => hay(r).includes(w))));
}
function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exitCode = 1;
  }
}
function refs(text) { return suggest(text).hits.map(h => h.ref); }
function everyHit(text, pred) { return suggest(text).hits.every(pred); }

const windowText = ["Window leak", "water seepage, glass panes, silicone"].filter(Boolean).join(" ");
assert(refs(windowText).includes("SB-10-50"), "window leak should suggest SB-10-50, got " + refs(windowText).join(","));
assert(refs(windowText.toUpperCase()).includes("SB-10-50"), "matching should be case-insensitive");

const choke = suggest("toilet bowl choke").hits;
assert(choke.some(h => h.ref === "SS-19-17"), "toilet bowl choke should include SS-19-17");
assert(!choke.some(h => h.ref === "SBBA-02-8301"), "choke must not match the name Choken");
assert(choke.every(h => /obstruction|rodding|jetting/i.test(h.description)), "choke hits should be clearing work");

const air = suggest("aircon spoilt").hits;
assert(air.some(h => h.ref === "SAC-57-81"), "aircon spoilt should include SAC-57-81");
assert(air.every(h => /air-conditioner|\bfcu\b|aircon/i.test(hay(h))), "aircon hits should be air-con or FCU");

const tube = suggest("tube light rosak").hits;
assert(tube.length > 0 && tube.every(h => /fluorescent/i.test(h.description)), "tube light rosak should be fluorescent lamps, got " + refs("tube light rosak").join(","));
assert(suggest("tube-light rosak").hits.every(h => /fluorescent/i.test(h.description)), "tube-light hyphen should match the phrase");

const doorLock = suggest("door lock spoil").hits;
assert(doorLock.some(h => h.ref === "SB-7-328"), "door lock spoil should include SB-7-328");
assert(doorLock.every(h => /lockset|door lock/i.test(hay(h))), "door lock hits should be locksets");
assert(!refs("lock").includes("SB-1-5"), "plain lock must not match interlocking piles");

const peel = suggest("peeling paint wall").hits;
assert(peel.length > 0 && peel.every(h => /paint|emulsion/i.test(hay(h)) && /wall/i.test(hay(h))), "peeling paint wall should be a painted wall");

const roof = suggest("roof leak").hits;
assert(roof.some(h => h.ref === "SB-3-108"), "roof leak should include SB-3-108");
assert(roof.every(h => /leaking|waterproofing/i.test(hay(h))), "roof leak hits should be leaking or waterproofing");

const closer = suggest("door closer").hits;
assert(closer.some(h => h.ref === "SB-7-226"), "door closer should include SB-7-226");
assert(closer.every(h => /door/i.test(hay(h)) && /closer/i.test(hay(h))), "door closer hits should say door closer");
assert(allMatches("door closer").some(h => h.ref === "SB-14-328"), "SB-14-328 Door closer should match, even if it is past the first 8");

assert(suggest("xyz").hits.length === 0, "unknown words should find nothing");
assert(suggest("spoilt").hits.length > 0 && suggest("spoilt").hits.every(h => /faulty|defective|damaged/i.test(h.description)), "spoilt on its own should search faulty/defective/damaged");

assert(suggest("rust").hits.every(h => /rusty|corroded/i.test(h.description)) && !suggest("rust").hits.some(h => /thrust/i.test(h.description)), "rust must not match thrust");
assert(!refs("wc").includes("SAC-94-3") && suggest("wc").hits.every(h => /toilet|cistern/i.test(hay(h))), "wc must not match model HWC8");
assert(suggest("rat").hits.every(h => /rats|rodent/i.test(h.description)) && !suggest("rat").hits.some(h => /rating/i.test(h.description)), "rat must not match rating");
assert(suggest("db").hits.every(h => /mcb/i.test(h.description)) && !suggest("db").hits.some(h => /hardboard|padbolt/i.test(h.description)), "db must not match hardboard or padbolt");

const notes = [
  ["Window leak / water seepage, glass panes, silicone", windowText],
  ["toilet bowl choke", "toilet bowl choke"],
  ["aircon spoilt", "aircon spoilt"],
  ["tube light rosak", "tube light rosak"],
  ["door lock spoil", "door lock spoil"],
  ["peeling paint wall", "peeling paint wall"],
  ["roof leak", "roof leak"],
  ["door closer", "door closer"]
];
console.log("\nNote | Top suggestions");
console.log("--- | ---");
for (const [label, text] of notes) {
  const hits = suggest(text).hits;
  const top = hits.slice(0, 5).map(h => h.ref + " " + h.description.replace(/\s+/g, " ").trim()).join("; ");
  console.log(label + " | " + (top || "(nothing)"));
}
if (process.exitCode) process.exit(process.exitCode);
console.log("\nAll checks passed. SOR rows " + sorRows.length + ", synonym entries " + ctx.sorSynCount() + ".");
