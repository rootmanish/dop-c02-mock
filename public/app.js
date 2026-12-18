import { validateSet } from "./validate.js";

const DOM = { 1: "SDLC Automation", 2: "Configuration Management & IaC", 3: "Resilient Cloud Solutions", 4: "Monitoring & Logging", 5: "Incident & Event Response", 6: "Security & Compliance" };
const WT = { 1: 22, 2: 17, 3: 15, 4: 15, 5: 14, 6: 17 };
const LET = "ABCDE", SIZES = [10, 20, 40, 65, 75];
const REASONS = [["wrong-answer", "The marked answer is wrong"], ["unclear", "The question or options are unclear"], ["outdated", "AWS has changed since this was written"], ["typo", "Typo or formatting"], ["other", "Something else"]];

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmt = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
const dur = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + "h " : "") + (h || m ? m + "m " : "") + x + "s"; };
const day = t => new Date(t).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const suggest = n => Math.max(5, Math.round(180 * n / 75));
const same = (a, b) => a.slice().sort().join() === b.slice().sort().join();

/* ---------- browser storage (IndexedDB: plenty of room for a big bank and long history) ---------- */
const IDB = {
  db: null,
  open() { return new Promise((res, rej) => { const r = indexedDB.open("dop-c02", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(this.db = r.result); r.onerror = () => rej(r.error); }); },
  get(k) { return new Promise(res => { try { const r = this.db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); } catch { res(undefined); } }); },
  set(k, v) { try { const s = this.db.transaction("kv", "readwrite").objectStore("kv"); v == null ? s.delete(k) : s.put(v, k); } catch { } }
};

let BANK = [], bankErr = "", sets = [], hist = [], QS = {}, A = null, storeOK = true;
let prefs = { src: "bank", size: 20, focus: 0, smart: true, mode: "exam", shq: true, sho: true };
let me = null, providers = [], syncMsg = "", view = "home", navOpen = false, impMsg = "", rv = { f: "all", i: 0 }, rsF = "wrong";

const save = () => IDB.set("cur", A);
const saveProgress = () => { IDB.set("hist", hist); IDB.set("qs", QS); };
const cq = () => A.qs[A.order[A.cur]];
const isAns = q => (A.ans[q.id] || []).length === q.choose;

function toast(m) { const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
let ovFn = null;
function dialog(html, fn) { $("#ovl").innerHTML = `<div class="ov" role="dialog" aria-modal="true"><div>${html}</div></div>`; ovFn = fn; ($("#ovl textarea,#ovl select,#ovl [data-a=ovok]") || $("#ovl button")).focus(); }
function ask(msg, ok, fn) { dialog(`<p>${esc(msg)}</p><div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn" data-a="ovno">Cancel</button><button class="btn pri" data-a="ovok">${esc(ok)}</button></div>`, fn); }
const closeOv = () => { $("#ovl").innerHTML = ""; ovFn = null; };

/* ---------- server ---------- */
async function api(path, opt = {}) {
  const r = await fetch(path, { ...opt, headers: { "content-type": "application/json" }, credentials: "same-origin" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || `HTTP ${r.status}`), { status: r.status });
  return d;
}
const wire = h => ({ id: h.id, date: h.date, title: h.title, mode: h.mode, n: h.n, c: h.c, scaled: h.scaled, used: h.used, dom: h.dom, missed: h.missed, results: h.results || {} });

// Upload attempts made while signed out or offline, then take the server copy as the truth.
async function sync() {
  if (!me) return;
  try {
    const un = hist.filter(h => !h.synced);
    for (let i = 0; i < un.length; i += 20) await api("/api/attempts", { method: "POST", body: JSON.stringify({ attempts: un.slice(i, i + 20).map(wire) }) });
    const d = await api("/api/progress");
    hist = d.attempts.map(a => ({ ...a, date: a.created, pct: a.c / a.n, synced: true }));
    QS = d.qstats; saveProgress(); syncMsg = "";
  } catch (e) {
    if (e.status === 401) me = null;
    syncMsg = `Couldn't sync with your account (${e.message}). Your results are kept in this browser and will sync next time.`;
  }
}

function applyStats(h) {
  for (const [id, ok] of Object.entries(h.results || {})) {
    const s = QS[id] || (QS[id] = { seen: 0, correct: 0, last_ok: 0, last_at: 0 });
    s.seen++; s.correct += ok;
    if (h.date >= s.last_at) { s.last_ok = ok; s.last_at = h.date; }
  }
}

/* ---------- render ---------- */
function render(top) {
  $("#app").innerHTML = { home: rHome, imp: rImport, exam: rExam, pre: rPre, res: rRes, rev: rRev }[view]();
  if (view === "home") drawTrend();
  labelStacks();
  if (top) window.scrollTo({ top: 0, behavior: "instant" });
}
function labelStacks() { for (const c of document.querySelectorAll(".stack td:not([data-l])")) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest("table").rows[0].cells[i]?.textContent || ""; } }

function bar(label, p, sub) { return `<div class="bar"><span>${label}<br><span class="mut">${sub}</span></span><b>${p}%</b><div class="tr"><i class="${p < 75 ? "lo" : ""}" style="width:${p}%"></i><em></em></div></div>`; }
function domBars(d, sortLow) {
  let ks = [1, 2, 3, 4, 5, 6].filter(i => d[i] && d[i][1] > 0);
  if (sortLow) ks.sort((a, b) => d[a][0] / d[a][1] - d[b][0] / d[b][1]);
  return ks.map(i => bar(`D${i} · ${DOM[i]}`, Math.round(100 * d[i][0] / d[i][1]), `${d[i][0]} of ${d[i][1]} correct · ${WT[i]}% of exam`)).join("");
}
function domAgg() { const d = {}; for (let i = 1; i <= 6; i++) d[i] = [0, 0]; hist.forEach(h => { for (let i = 1; i <= 6; i++) { const x = h.dom && h.dom[i]; if (x) { d[i][0] += x[0]; d[i][1] += x[1]; } } }); return d; }
function bankCover() {
  return [1, 2, 3, 4, 5, 6].map(d => {
    const qs = BANK.filter(q => q.domain === d), seen = qs.filter(q => QS[q.id]).length, ok = qs.filter(q => QS[q.id]?.last_ok).length;
    return qs.length ? bar(`D${d} · ${DOM[d]}`, Math.round(100 * ok / qs.length), `${ok} of ${qs.length} right last time · ${qs.length - seen} unseen`) : "";
  }).join("");
}
const bankCount = d => BANK.filter(q => q.domain === d).length;

// Weakest domains below the pass line, each with a one-click practice drill.
function focusHtml(dom) {
  const weak = [1, 2, 3, 4, 5, 6].filter(d => dom[d] && dom[d][1] && bankCount(d)).map(d => ({ d, p: dom[d][0] / dom[d][1] })).sort((a, b) => a.p - b.p).filter(x => x.p < .75).slice(0, 2);
  if (!weak.length) return `<p>You're at 75% or better in every domain you've practised. A full 75-question mock is the best next test.</p><button class="btn pri" data-a="quick" data-n="75" data-m="exam">Start a full mock</button>`;
  return weak.map(({ d, p }) => { const k = Math.min(10, bankCount(d)); return `<div class="focus"><div><b>D${d} · ${DOM[d]}</b><span class="mut sm">${Math.round(p * 100)}% right · ${WT[d]}% of the exam</span></div><button class="btn pri" data-a="drill" data-d="${d}">Practise ${k} questions</button></div>`; }).join("");
}

const LOGO = `<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="8" fill="var(--brand)"/><path d="M8.5 15.5l4.2 4.2 8.8-9.4" fill="none" stroke="var(--on)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const PNAMES = { github: "GitHub", google: "Google", dev: "local test account" };
function acctHtml() {
  if (me) return `<details class="menu"><summary aria-label="Account"><span class="av">${esc((me.name || "?").trim()[0].toUpperCase())}</span><span class="hide-s">${esc(me.name)}</span></summary><div class="pop"><p class="sm mut" style="margin:0 0 4px">Signed in as <b>${esc(me.name)}</b>. Your progress syncs to your account.</p><button class="btn" data-a="logout">Sign out</button><button class="btn danger" data-a="delme">Delete my data</button></div></details>`;
  return providers.length ? `<button class="btn pri" data-a="signin">Sign in</button>` : "";
}
function topbar() { return `<header class="top"><div class="wrap tin"><a class="brand" href="/">${LOGO}<span>DOP-C02 Mock</span></a>${acctHtml()}</div></header>`; }
function notes() {
  const n = [bankErr && `<div class="err">${esc(bankErr)}</div>`, syncMsg && `<div class="note">${esc(syncMsg)}</div>`, !storeOK && `<div class="note">This browser blocks local storage (private mode?), so progress won't be kept after you close the tab.</div>`].filter(Boolean);
  return n.length ? `<div class="wrap" style="padding-top:12px">${n.join("")}</div>` : "";
}
const footerHtml = () => `<footer class="sitefoot"><div class="wrap"><p>Not affiliated with or endorsed by Amazon Web Services. AWS and related marks are trademarks of Amazon.com, Inc. or its affiliates. The questions are original practice material and may contain mistakes. Please use “Report a problem” on any question that looks wrong.</p><p class="row" style="gap:18px"><a href="/privacy">Privacy policy</a><a href="#" data-a="imppage">Use your own questions</a><a href="https://github.com/rootmanish/dop-c02-mock">Source</a></p></div></footer>`;

function rHome() {
  const srcs = [{ id: "bank", title: `Question bank (${BANK.length} questions)` }, ...sets.map(s => ({ id: s.id, title: `${s.title} (${s.questions.length}, imported)` }))];
  if (!srcs.some(s => s.id === prefs.src)) prefs.src = "bank";
  const best = hist.length ? Math.max(...hist.map(h => h.scaled)) : null, last = hist[hist.length - 1];
  const seen = BANK.filter(q => QS[q.id]).length, can = BANK.length > 0;
  const side = last ? `<div class="card"><p class="eyebrow">Your last mock</p><div class="big" style="font-size:56px">${last.scaled}<small> / 1000</small></div>
    <p class="verdict" style="margin-bottom:6px"><span class="pill ${last.scaled >= 750 ? "pass" : "fail"}">${last.scaled >= 750 ? "Pass" : "Not yet"}</span>${esc(last.title)}</p>
    <p class="mut sm" style="margin:0">Best ${best} · ${hist.length} attempt${hist.length > 1 ? "s" : ""} · <a href="#progress">See your progress</a></p></div>`
    : `<div class="card"><ul class="ticks">
      <li><div><b>Scenario questions like the real exam</b><span>Multi-select, long stems, close distractors.</span></div></li>
      <li><div><b>An explanation for every option</b><span>Why the answer is right and why each wrong one is wrong.</span></div></li>
      <li><div><b>Weighted like DOP-C02</b><span>Questions drawn across all six domains in exam proportions.</span></div></li>
      <li><div><b>Finds your weak spots</b><span>Missed questions come back first, and each domain is tracked.</span></div></li></ul></div>`;
  return `${topbar()}${notes()}
  <div class="wrap">
   <section class="hero"><div>
     <p class="eyebrow">AWS Certified DevOps Engineer – Professional</p>
     <h1>Realistic DOP-C02 practice, free.</h1>
     <p class="lead">Timed mocks built from ${BANK.length || "a growing bank of"} original scenario questions, scored like the real exam, with an explanation for every answer.</p>
     <div class="cta"><button class="btn pri lg" data-a="quick" data-n="20" data-m="exam" ${can ? "" : "disabled"}>Start a 20-question mock</button><button class="btn lg" data-a="quick" data-n="10" data-m="practice" ${can ? "" : "disabled"}>Quick 10 · practice mode</button></div>
     <p class="cmeta">Exam mode · ${suggest(20)} minutes · all six domains · <a href="#customise" data-a="cust">Customise</a></p>
    </div>${side}</section>

   <details class="card cust" id="customise" ${prefs.open ? "open" : ""}><summary><div><h2>Customise a mock</h2><p class="mut sm" style="margin:4px 0 0">Number of questions, domains, mode, time limit and your own question sets.</p></div></summary>
    <form id="startF"><div class="formg">
     <div class="full"><label class="lab" for="src">Questions from</label><select class="field" id="src">${srcs.map(s => `<option value="${esc(s.id)}" ${s.id === prefs.src ? "selected" : ""}>${esc(s.title)}</option>`).join("")}</select></div>
     <div><label class="lab" for="size">Questions</label><select class="field" id="size">${SIZES.map(n => `<option value="${n}" ${n === prefs.size ? "selected" : ""}>${n}${n === 75 ? " (full exam)" : ""}</option>`).join("")}</select></div>
     <div><label class="lab" for="focus">Domains</label><select class="field" id="focus"><option value="0">All six, exam weighting</option>${[1, 2, 3, 4, 5, 6].map(d => `<option value="${d}" ${d === prefs.focus ? "selected" : ""}>D${d} · ${DOM[d]}</option>`).join("")}</select></div>
     <div><label class="lab" for="min">Time limit (minutes, 0 = none)</label><input class="field" id="min" type="number" min="0" max="600" value="${suggest(prefs.size)}"></div>
     <div class="full"><span class="lab">Mode</span><div class="seg">
      <label><input type="radio" name="mode" value="exam" ${prefs.mode !== "practice" ? "checked" : ""}><span>Exam mode<small>Answers hidden until you submit, like the real test</small></span></label>
      <label><input type="radio" name="mode" value="practice" ${prefs.mode === "practice" ? "checked" : ""}><span>Practice mode<small>Check each answer and read the explanation as you go</small></span></label></div></div>
     <div class="full row" style="gap:4px 24px;margin-top:8px">
      <label class="chk"><input type="checkbox" id="smart" ${prefs.smart ? "checked" : ""}> Missed and unseen questions first</label>
      <label class="chk"><input type="checkbox" id="shq" ${prefs.shq ? "checked" : ""}> Shuffle questions</label>
      <label class="chk"><input type="checkbox" id="sho" ${prefs.sho ? "checked" : ""}> Shuffle answers</label></div>
    </div>
    <div class="row" style="margin-top:18px;justify-content:space-between"><button class="btn pri lg" type="submit" ${BANK.length || sets.length ? "" : "disabled"}>Start this mock</button><a href="#" data-a="imppage">Use your own questions</a></div>
    <p class="mut sm" style="margin:14px 0 0">Keys during the exam: <kbd>A</kbd>–<kbd>E</kbd> select · <kbd>N</kbd> next · <kbd>P</kbd> previous · <kbd>F</kbd> flag</p>
    </form></details>

   ${hist.length ? `<section id="progress" style="margin-top:44px"><h2 style="font-size:26px">Your progress</h2>
    <div class="kpis"><div class="card"><b>${hist.length}</b><span>attempts</span></div><div class="card"><b>${best}</b><span>best score</span></div><div class="card"><b>${last.scaled}</b><span>last score</span></div><div class="card"><b>${seen}<span style="font-size:15px;color:var(--mut)">/${BANK.length}</span></b><span>questions seen</span></div></div>
    <div class="grid2"><div class="card"><h2>Score trend</h2><svg id="trend" width="100%" height="200" role="img" aria-label="Scaled score across attempts"></svg></div>
     <div class="card"><h2>Focus next</h2>${focusHtml(domAgg())}</div></div>
    <div class="grid2"><div class="card"><h2>By domain, all attempts</h2><div class="bars">${domBars(domAgg(), true)}</div></div>
     <div class="card"><h2>Question bank coverage</h2><p class="mut sm">Right the last time you saw them. The notch marks 75%, roughly the pass level.</p><div class="bars">${bankCover()}</div></div></div>
    <div class="card sec"><h2>Attempt history</h2><table class="tbl stack"><thead><tr><th>Date</th><th>Attempt</th><th>Mode</th><th>Score</th><th>Correct</th><th>Result</th></tr></thead><tbody>
     ${hist.slice().reverse().map(h => `<tr><td>${esc(day(h.date))}</td><td>${esc(h.title)}</td><td>${esc(h.mode)}</td><td><b>${h.scaled}</b></td><td>${h.c}/${h.n} (${Math.round(h.c / h.n * 100)}%)</td><td><span class="pill ${h.scaled >= 750 ? "pass" : "fail"}">${h.scaled >= 750 ? "Pass" : "Not yet"}</span></td></tr>`).join("")}
    </tbody></table></div></section>`
    : can ? `<section class="grid2" style="margin-top:44px"><div class="card"><h2>What's in the bank</h2><ul class="dlist">${[1, 2, 3, 4, 5, 6].map(d => `<li><span>D${d} · ${DOM[d]}</span><span>${bankCount(d)} questions · ${WT[d]}%</span></li>`).join("")}</ul></div>
      <div class="card"><h2>Your progress</h2><p class="mut">After your first mock you'll see your score trend, your weakest domains and one-click drills to fix them.</p>${providers.length && !me ? `<p class="mut">Progress is saved in this browser. <a href="#" data-a="signin">Sign in</a> to keep it across devices.</p>` : ""}</div></section>` : ""}
  </div>
  <div style="margin-top:56px">${footerHtml()}</div>`;
}

function rImport() {
  return `${topbar()}<div class="wrap narrow page"><p><a href="#" data-a="home">← Back</a></p><h1 style="font-size:34px;margin-bottom:10px">Use your own questions</h1>
   <p class="mut">Paste a question set in JSON, or choose a .json file. Imported sets stay in this browser and are never uploaded. Then pick the set under “Customise a mock”.</p>
   <div class="card sec"><label class="lab" for="impT" style="margin-top:0">Question set JSON</label>
    <textarea class="field" id="impT" spellcheck="false" placeholder='{"title":"My set","questions":[...]}'></textarea>
    <div class="row" style="margin-top:12px"><button class="btn pri" data-a="imp">Validate and load</button><label class="btn" style="position:relative">Choose .json file<input type="file" id="impF" accept=".json,application/json" style="position:absolute;opacity:0;width:1px"></label><button class="btn ghost" data-a="tpl">Copy example JSON</button></div>
    <div id="impM">${impMsg}</div></div>
   <div class="card sec"><h2>Imported sets</h2>
    ${sets.length ? `<ul class="sets">${sets.map(s => `<li><span>${esc(s.title)} <span class="mut sm">${esc(day(s.added))} · ${s.questions.length} q</span></span><button class="btn ghost sm danger" data-a="dels" data-id="${esc(s.id)}">Delete</button></li>`).join("")}</ul>` : `<p class="mut sm" style="margin:0">None yet.</p>`}</div>
  </div>`;
}

function drawTrend() {
  const svg = $("#trend"); if (!svg) return;
  const W = svg.clientWidth || 600, H = 190, L = 40, R = 12, T = 12, B = 26, hs = hist.slice(-30);
  const y = v => T + (H - T - B) * (1 - (v - 100) / 900), x = i => hs.length < 2 ? L + (W - L - R) / 2 : L + (W - L - R) * i / (hs.length - 1);
  const pts = hs.map((h, i) => [x(i), y(h.scaled), h]);
  svg.innerHTML = [100, 400, 750, 1000].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)" ${v === 750 ? 'stroke-dasharray="5 4" stroke="var(--mut)"' : ""}/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("")
    + `<text x="${W - R}" y="${y(750) - 6}" text-anchor="end">pass 750</text>`
    + (pts.length > 1 ? `<polyline fill="none" stroke="var(--brand)" stroke-width="2.5" points="${pts.map(p => p[0] + "," + p[1]).join(" ")}"/>` : "")
    + pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="5" fill="${p[2].scaled >= 750 ? "var(--ok)" : "var(--bad)"}"><title>${p[2].scaled} · ${esc(p[2].title)}</title></circle>`).join("")
    + `<text x="${L}" y="${H - 6}">attempt ${hist.length - hs.length + 1}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">attempt ${hist.length}</text>`;
}
new ResizeObserver(() => drawTrend()).observe(document.body);

/* ---------- building an attempt ---------- */
// Smart order: answered wrong last time, then unseen, then by accuracy. Shuffling first makes ties random.
function ranked(pool, smart) {
  const k = q => { const s = QS[q.id]; return !smart ? 0 : !s ? 1 : s.last_ok ? 2 + s.correct / s.seen : 0; };
  return shuffle(pool.slice()).sort((a, b) => k(a) - k(b));
}
function pickQuestions(all, n, focus, smart) {
  const pool = focus ? all.filter(q => q.domain === focus) : all;
  if (focus || n >= pool.length) return ranked(pool, smart).slice(0, n);
  // Per-domain quotas from the official weights (largest remainder), topped up from other domains if one runs short.
  const raw = [1, 2, 3, 4, 5, 6].map(d => ({ d, v: n * WT[d] / 100 }));
  const quota = Object.fromEntries(raw.map(r => [r.d, Math.floor(r.v)]));
  let left = n - Object.values(quota).reduce((a, b) => a + b, 0);
  raw.sort((a, b) => (b.v % 1) - (a.v % 1)).forEach(r => { if (left > 0) { quota[r.d]++; left--; } });
  const picked = [];
  for (let d = 1; d <= 6; d++) picked.push(...ranked(pool.filter(q => q.domain === d), smart).slice(0, quota[d]));
  const ids = new Set(picked.map(q => q.id));
  picked.push(...ranked(pool.filter(q => !ids.has(q.id)), smart).slice(0, n - picked.length));
  return picked;
}
function formCfg() {
  return { src: $("#src").value, size: +$("#size").value, focus: +$("#focus").value, smart: $("#smart").checked, mode: document.querySelector("[name=mode]:checked").value,
    min: Math.max(0, Math.min(600, parseInt($("#min").value) || 0)), shq: $("#shq").checked, sho: $("#sho").checked };
}
function startExam(cfg, remember) {
  const c = { src: "bank", focus: 0, smart: true, shq: true, sho: true, ...cfg };
  if (c.min == null) c.min = c.mode === "practice" ? 0 : suggest(c.size);
  if (remember) { const { min, ...p } = c; prefs = { ...prefs, ...p }; IDB.set("prefs", prefs); }
  const set = c.src === "bank" ? { title: "", questions: BANK } : sets.find(s => s.id === c.src);
  const qs = pickQuestions(set.questions, c.size, c.focus, c.smart).map(q => structuredClone(q));
  if (!qs.length) { toast("No questions match that choice."); return; }
  if (!c.shq) qs.sort((a, b) => a.domain - b.domain);
  const opt = {}; qs.forEach(q => { const k = Object.keys(q.options).sort(); opt[q.id] = c.sho ? shuffle(k) : k; });
  const title = (c.src === "bank" ? `${c.focus ? `D${c.focus} drill` : "Mock"} · ${qs.length} questions` : `${set.title} · ${qs.length} questions`).slice(0, 120);
  A = { title, qs, order: qs.map((_, i) => i), opt, ans: {}, flag: {}, chk: {}, cur: 0, mode: c.mode, dur: c.min * 60, used: 0, ts: Date.now(), done: false };
  navOpen = false; save(); view = "exam"; render(true);
}

/* ---------- exam ---------- */
function timerHtml() { return A.dur ? `<span class="tm ${A.dur - A.used < 300 ? "low" : ""}" id="tm" aria-label="Time remaining">${fmt(A.dur - A.used)}</span>` : `<span class="tm" id="tm" aria-label="Time elapsed">${fmt(A.used)}</span>`; }
function optsHtml(q, reveal, sel) {
  const keys = A.opt[q.id], multi = q.choose > 1;
  return keys.map((k, i) => {
    let c = "opt " + (multi ? "c" : "r"); const on = sel.includes(k);
    if (reveal) { if (q.correct.includes(k)) c += " ok"; else if (on) c += " bad"; } else if (on) c += " on";
    const ww = reveal && q.whyWrong && q.whyWrong[k] && !q.correct.includes(k) ? `<p class="ww">${on ? "<b>Your pick.</b> " : ""}${esc(q.whyWrong[k])}</p>` : "";
    return `<button class="${c}" data-a="pick" data-i="${i}" role="${multi ? "checkbox" : "radio"}" aria-checked="${on}" ${reveal ? "disabled" : ""}><span class="k">${LET[i]}</span><span>${esc(q.options[k])}</span></button>${ww}`;
  }).join("");
}
const letters = (q, ks) => ks.map(k => LET[A.opt[q.id].indexOf(k)]).sort();
const reportBtn = q => q.src === "bank" ? `<button class="btn ghost sm" data-a="report" data-q="${esc(q.id)}">Report a problem with this question</button>` : "";
function fbHtml(q, sel) {
  const ok = same(sel, q.correct);
  return `<div class="fb ${ok ? "good" : "wrong"}"><h3>${ok ? "Correct" : sel.length ? "Incorrect" : "Not answered"} · answer: ${letters(q, q.correct).join(", ")}</h3><p>${esc(q.explanation)}</p>${reportBtn(q)}</div>`;
}
function navHtml(rev) {
  return `<div class="qgrid">${A.order.map((qi, i) => {
    const q = A.qs[qi], s = A.ans[q.id] || []; let c = rev ? (A.res.per[q.id] ? "ok" : "bad") : s.length === q.choose ? "a" : s.length ? "p" : "";
    if (A.flag[q.id]) c += " fl"; if (i === (rev ? rvIdx() : A.cur)) c += " cur";
    return `<button class="btn ${c}" data-a="${rev ? "rjump" : "jump"}" data-i="${i}" aria-label="Question ${i + 1}${A.flag[q.id] ? ", flagged" : ""}">${i + 1}</button>`;
  }).join("")}</div>`;
}
const GRID_ICO = `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="currentColor"><rect x="1" y="1" width="7" height="7" rx="2"/><rect x="10" y="1" width="7" height="7" rx="2"/><rect x="1" y="10" width="7" height="7" rx="2"/><rect x="10" y="10" width="7" height="7" rx="2"/></svg>`;
function asideHtml(rev, sub) {
  return `${navOpen ? '<div class="scrim" data-a="nav"></div>' : ""}<aside class="card ${navOpen ? "open" : ""}"><div class="ah"><h3>Questions</h3><button class="btn ghost x" data-a="nav" aria-label="Close question list">Close</button></div><p class="mut sm" style="margin:4px 0 12px">${sub}</p>${navHtml(rev)}
   ${rev ? `<div class="legend"><span><i style="background:var(--okbg);border-color:var(--ok)"></i>Correct</span><span><i style="background:var(--badbg);border-color:var(--bad)"></i>Incorrect</span></div>` : `<div class="legend"><span><i style="background:var(--brand-soft)"></i>Answered</span><span><i style="border-style:dashed"></i>Partly</span><span><i style="border-color:var(--line)"></i>Unanswered</span><span><i style="background:var(--flag);border-color:var(--flag);border-radius:50%"></i>Flagged</span></div>`}</aside>`;
}
function rExam() {
  const q = cq(), sel = A.ans[q.id] || [], n = A.order.length, pr = A.mode === "practice", rev = pr && A.chk[q.id];
  const answered = A.qs.filter(isAns).length, flags = Object.values(A.flag).filter(Boolean).length;
  return `<div class="xbar"><div class="xin"><span class="t"><span class="hide-s">${esc(A.title)} · </span>${A.cur + 1}<span class="mut"> / ${n}</span></span>${timerHtml()}
   <button id="navT" class="btn ico" data-a="nav" aria-expanded="${navOpen}" aria-label="Question list">${GRID_ICO}</button>
   <button class="btn" data-a="end">${pr ? "Finish" : `<span class="hide-s">Review &amp; submit</span><span class="only-s">Submit</span>`}</button></div>
   <div class="prog" role="progressbar" aria-label="Questions answered" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${answered}"><i style="width:${100 * answered / n}%"></i></div></div>
  <div class="ex"><main>
   <div class="meta"><b>Question ${A.cur + 1} of ${n}</b><span class="tag">D${q.domain} · ${DOM[q.domain]}</span>${pr ? '<span class="tag" style="background:var(--pan);color:var(--mut)">Practice</span>' : ""}${A.flag[q.id] ? '<span class="tag f">Flagged</span>' : ""}</div>
   <div class="qt">${esc(q.question)}</div>
   <p class="hint">${q.choose > 1 ? `Choose ${["", "ONE", "TWO", "THREE", "FOUR"][q.choose] || q.choose} · ${sel.length} of ${q.choose} selected` : "Choose ONE"}</p>
   <div class="opts" role="${q.choose > 1 ? "group" : "radiogroup"}">${optsHtml(q, rev, sel)}</div>
   ${pr && !rev ? `<div class="row" style="margin-top:18px"><button class="btn pri" data-a="check" ${sel.length === q.choose ? "" : "disabled"}>Check answer</button></div>` : ""}
   ${rev ? fbHtml(q, sel) : ""}
   <p class="keys"><kbd>A</kbd>–<kbd>E</kbd> select · <kbd>N</kbd> next · <kbd>P</kbd> previous · <kbd>F</kbd> flag</p>
  </main>${asideHtml(false, `${answered} of ${n} answered · ${flags} flagged`)}</div>
  <div class="foot"><button class="btn" data-a="prev" ${A.cur ? "" : "disabled"}>‹<span class="hide-s"> Previous</span></button><div class="row"><button data-a="flag" class="btn ${A.flag[q.id] ? "flagon" : ""}" aria-pressed="${!!A.flag[q.id]}">${A.flag[q.id] ? "Flagged" : "Flag"}<span class="hide-s">${A.flag[q.id] ? "" : " for review"}</span></button>${A.cur < n - 1 ? `<button class="btn pri" data-a="next">Next ›</button>` : `<button class="btn pri" data-a="end">${pr ? "Finish" : "Review & submit"}</button>`}</div></div>`;
}
function pick(i) {
  const q = cq(); if (A.mode === "practice" && A.chk[q.id]) return;
  const k = A.opt[q.id][i]; if (!k) return;
  let s = (A.ans[q.id] || []).slice();
  if (q.choose === 1) s = [k];
  else if (s.includes(k)) s = s.filter(x => x !== k);
  else if (s.length >= q.choose) { toast(`Choose ${q.choose} only. Unselect one first.`); return; }
  else s.push(k);
  A.ans[q.id] = s; save(); render(false);
}
function go(d) { const n = A.cur + d; if (n < 0 || n >= A.order.length) return; A.cur = n; save(); render(true); }
function toggleFlag() { const q = cq(); A.flag[q.id] = !A.flag[q.id]; save(); render(false); }

function rPre() {
  const list = A.order.map((qi, i) => ({ q: A.qs[qi], i }));
  const un = list.filter(x => !isAns(x.q)), fl = list.filter(x => A.flag[x.q.id]);
  const chips = a => `<div class="chips">${a.map(x => `<button class="btn" data-a="jump" data-i="${x.i}">${x.i + 1}</button>`).join("")}</div>`;
  return `<div class="xbar"><div class="xin"><span class="t">${esc(A.title)}</span>${timerHtml()}</div></div>
  <div class="wrap narrow page">
   <h1 style="font-size:34px;margin-bottom:18px">Ready to submit?</h1>
   <div class="facts"><div><b>${list.length - un.length}</b><span>answered</span></div><div><b>${un.length}</b><span>unanswered</span></div><div><b>${fl.length}</b><span>flagged</span></div></div>
   ${un.length ? `<div class="card sec"><h3>Unanswered</h3><p class="mut sm" style="margin:0">There's no penalty for guessing, so give every question an answer.</p>${chips(un)}</div>` : `<div class="okm sec">Every question has an answer.</div>`}
   ${fl.length ? `<div class="card sec"><h3>Flagged for review</h3><p class="mut sm" style="margin:0">Tap a number to go back to it.</p>${chips(fl)}</div>` : ""}
   <div class="row" style="margin-top:26px"><button class="btn" data-a="back">Back to exam</button><button class="btn pri" data-a="submit">Submit exam</button></div>
  </div>`;
}

/* ---------- results ---------- */
function score() {
  const dom = {}; for (let i = 1; i <= 6; i++) dom[i] = [0, 0]; const per = {}; let c = 0;
  A.qs.forEach(q => { const ok = same(A.ans[q.id] || [], q.correct); per[q.id] = ok; dom[q.domain][1]++; if (ok) { c++; dom[q.domain][0]++; } });
  const n = A.qs.length, pct = n ? c / n : 0; return { c, n, pct, scaled: Math.round(100 + 900 * pct), per, dom };
}
function finish(auto) {
  if (!A || A.done) return; closeOv();
  const r = score(); A.done = true; A.auto = !!auto; A.res = r; A.end = Date.now();
  const results = {}; A.qs.forEach(q => { if (q.src === "bank") results[q.id] = r.per[q.id] ? 1 : 0; });
  const h = { id: crypto.randomUUID(), date: A.end, title: A.title, mode: A.mode, n: r.n, c: r.c, pct: r.pct, scaled: r.scaled, dom: r.dom, used: Math.round(A.used), missed: A.qs.filter(q => !r.per[q.id]).map(q => q.id), results, synced: false };
  hist.push(h); applyStats(h); saveProgress(); save();
  try { localStorage.setItem("dop-returning", "1"); } catch { }
  view = "res"; render(true);
  if (auto) toast("Time's up. Your exam was submitted automatically.");
  if (me) sync();
}
function rRes() {
  const r = A.res, p = r.scaled >= 750, pos = v => Math.max(0, Math.min(100, (v - 100) / 9));
  const all = A.order.map((qi, i) => ({ q: A.qs[qi], i })), wrong = all.filter(x => !r.per[x.q.id]);
  if (!wrong.length) rsF = "all";
  const list = rsF === "all" ? all : wrong;
  const gap = Math.abs(r.scaled - 750);
  return `${topbar()}<div class="wrap page">
   <div class="card scorecard"><div>
     <p class="eyebrow">${esc(A.title)} · ${A.mode === "practice" ? "Practice" : "Exam"} mode${A.auto ? " · submitted at time-out" : ""}</p>
     <div class="big">${r.scaled}<small> / 1000</small></div>
     <p class="verdict"><span class="pill ${p ? "pass" : "fail"}">${p ? "Pass" : "Not yet"}</span>${p ? `${gap} above` : `${gap} below`} the 750 pass mark</p>
     <div class="gauge" aria-hidden="true"><i class="${p ? "ok" : ""}" style="width:${pos(r.scaled)}%"></i><em style="left:${pos(750)}%"><span>pass 750</span></em></div>
     <div class="facts"><div><b>${r.c}/${r.n}</b><span>correct · ${Math.round(r.pct * 100)}%</span></div><div><b>${dur(A.used)}</b><span>total time</span></div><div><b>${dur(A.used / r.n)}</b><span>per question</span></div></div>
    </div>
    <div><h2>By domain</h2><div class="bars">${domBars(r.dom, false)}</div></div></div>
   <div class="row acts"><button class="btn pri" data-a="rev">Review all answers</button><button class="btn" data-a="home">New mock</button><button class="btn ghost" data-a="copy">Copy results summary</button></div>
   <div id="cpy"></div>
   <div class="grid2">
    <section class="card"><h2>Focus next</h2>${A.qs[0]?.src === "bank" ? focusHtml(r.dom) : `<p class="mut">Drills use the main question bank.</p>`}</section>
    <section class="card"><div class="row" style="justify-content:space-between;align-items:baseline"><h2>Questions</h2>
      <div class="tabs" role="group" aria-label="Show"><button data-a="rsf" data-f="wrong" aria-pressed="${rsF === "wrong"}">Missed (${wrong.length})</button><button data-a="rsf" data-f="all" aria-pressed="${rsF === "all"}">All (${all.length})</button></div></div>
     ${list.length ? `<div class="qlist">${list.map(({ q, i }) => `<button class="btn qrow" data-a="open" data-i="${i}"><span class="qn ${r.per[q.id] ? "ok" : "bad"}" aria-label="${r.per[q.id] ? "Correct" : "Incorrect"}">${i + 1}</span><span class="qx">${esc(q.question)}</span><span class="tag hide-s">D${q.domain}</span></button>`).join("")}</div>` : `<p class="mut">Nothing missed. Well done.</p>`}
    </section></div>
   <p class="mut sm" style="margin-top:22px">The score is an estimate: the raw percentage is mapped straight onto 100–1000, so about 72% ≈ 750. AWS uses its own scaling, so treat anything under 800 as borderline.</p>
  </div>`;
}
function summary() {
  const r = A.res, ks = Object.keys(r.dom).filter(i => r.dom[i][1]);
  const L = [`DOP-C02 mock result: ${A.title} (${day(A.end)})`,
    `Mode: ${A.mode} | Score: ${r.scaled}/1000 est. ${r.scaled >= 750 ? "PASS" : "FAIL"} | Raw: ${r.c}/${r.n} (${Math.round(r.pct * 100)}%) | Time: ${dur(A.used)} (${dur(A.used / r.n)}/q)${A.auto ? " | auto-submitted" : ""}`,
    "Domains: " + ks.map(i => `D${i} ${Math.round(100 * r.dom[i][0] / r.dom[i][1])}% (${r.dom[i][0]}/${r.dom[i][1]})`).join(" | ")];
  const miss = A.qs.filter(q => !r.per[q.id]);
  L.push(miss.length ? "Missed:" : "Missed: none");
  miss.forEach(q => L.push(`- ${q.id} [D${q.domain} ${q.topic}] mine: ${(A.ans[q.id] || []).slice().sort().join(",") || "blank"} | correct: ${q.correct.slice().sort().join(",")}`));
  const fl = A.qs.filter(q => A.flag[q.id] && r.per[q.id]).map(q => q.id);
  if (fl.length) L.push("Flagged but correct (unsure): " + fl.join(", "));
  L.push("(Answer letters are the original letters from the question bank, before shuffling.)");
  return L.join("\n");
}

/* ---------- review ---------- */
function rvList() { return A.order.map((qi, i) => ({ q: A.qs[qi], i })).filter(x => rv.f === "all" || (rv.f === "wrong" && !A.res.per[x.q.id]) || (rv.f === "flag" && A.flag[x.q.id]) || (rv.f[0] === "d" && String(x.q.domain) === rv.f.slice(1))); }
function rvIdx() { const l = rvList(); return l.length ? l[Math.min(rv.i, l.length - 1)].i : -1; }
function rRev() {
  const l = rvList(); if (rv.i >= l.length) rv.i = Math.max(0, l.length - 1);
  const x = l[rv.i];
  const fo = [["all", "All"], ["wrong", "Incorrect"], ["flag", "Flagged"], ...[1, 2, 3, 4, 5, 6].map(d => ["d" + d, "D" + d + " · " + DOM[d]])];
  let body = `<p class="mut">No questions match this filter.</p>`;
  if (x) {
    const q = x.q, sel = A.ans[q.id] || [], ok = A.res.per[q.id], cl = letters(q, q.correct);
    body = `<div class="meta"><b>Question ${x.i + 1}</b><span class="tag">D${q.domain} · ${DOM[q.domain]}</span><span class="mut">${esc(q.topic)} · ${esc(q.id)}</span>${A.flag[q.id] ? '<span class="tag f">Flagged</span>' : ""}<span class="pill ${ok ? "pass" : "fail"}">${ok ? "Correct" : "Incorrect"}</span></div>
    <div class="qt">${esc(q.question)}</div>
    <p class="hint">Your answer: ${letters(q, sel).join(", ") || "blank"} · correct: ${cl.join(", ")}</p>
    <div class="opts">${optsHtml(q, true, sel)}</div>
    <div class="fb ${ok ? "good" : "wrong"}"><h3>Why ${cl.join(" and ")} ${cl.length > 1 ? "are" : "is"} right</h3><p>${esc(q.explanation)}</p>${reportBtn(q)}</div>`;
  }
  return `<div class="xbar"><div class="xin"><span class="t" style="flex:none"><span class="hide-s">Answer review · </span>${l.length ? rv.i + 1 : 0}<span class="mut"> / ${l.length}</span></span><select class="field" id="rvf" aria-label="Filter questions" style="flex:1 1 0;width:auto;max-width:320px">${fo.map(o => `<option value="${o[0]}" ${rv.f === o[0] ? "selected" : ""}>${o[1]}</option>`).join("")}</select><button id="navT" class="btn ico" data-a="nav" aria-expanded="${navOpen}" aria-label="Question list">${GRID_ICO}</button><button class="btn" data-a="res"><span class="hide-s">Back to results</span><span class="only-s">Results</span></button></div></div>
  <div class="ex"><main>${body}</main>${asideHtml(true, `${l.length} shown with this filter`)}</div>
  <div class="foot"><button class="btn" data-a="rprev" ${rv.i > 0 ? "" : "disabled"}>‹ Previous</button><span class="mut sm" style="align-self:center">${l.length ? rv.i + 1 : 0} / ${l.length}</span><button class="btn pri" data-a="rnext" ${rv.i < l.length - 1 ? "" : "disabled"}>Next ›</button></div>`;
}

/* ---------- import, copy, report ---------- */
function doImport(txt) {
  let o;
  try { o = JSON.parse(txt); } catch (err) { impMsg = `<div class="err"><b>That isn't valid JSON.</b> ${esc(err.message)}</div>`; render(false); return; }
  const e = validateSet(o);
  if (e.length) { impMsg = `<div class="err"><b>${e.length} problem${e.length > 1 ? "s" : ""} found. Nothing was loaded.</b><ul>${e.slice(0, 25).map(x => `<li>${esc(x)}</li>`).join("")}</ul>${e.length > 25 ? `<p>…and ${e.length - 25} more.</p>` : ""}</div>`; render(false); return; }
  const qs = o.questions.map(q => ({ id: q.id, domain: q.domain, topic: q.topic, question: q.question, options: q.options, correct: q.correct, choose: q.choose, explanation: q.explanation, whyWrong: q.whyWrong || {} }));
  const s = { id: "set-" + Date.now(), title: o.title.trim().slice(0, 100), questions: qs, added: Date.now() };
  sets.push(s); IDB.set("sets", sets); prefs.src = s.id; IDB.set("prefs", prefs);
  impMsg = `<div class="okm">Loaded "${esc(s.title)}" with ${qs.length} questions. It's selected under “Customise a mock” on the home page.</div>`; render(false);
}
async function copy(txt, okMsg) {
  try { await navigator.clipboard.writeText(txt); toast(okMsg); }
  catch {
    const b = $("#cpy") || $("#impM"); if (!b) return;
    b.innerHTML = `<p class="sm mut" style="margin-top:12px">Copying didn't work here. Select the text below and copy it yourself.</p><textarea class="field" readonly id="cpyT"></textarea>`;
    const t = $("#cpyT"); t.value = txt; t.focus(); t.select();
  }
}
function reportDialog(qid) {
  if (!me) { dialog(`<p>${providers.length ? "Sign in to report a problem with a question. It helps us follow up and keeps out spam." : "Question reports need an account, and sign-in isn't set up on this site yet."}</p><div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn" data-a="ovno">Close</button></div>`); return; }
  dialog(`<h3>Report a problem</h3><p class="mut sm">Question ${esc(qid)}</p>
   <label class="lab" for="rr">What's wrong?</label><select class="field" id="rr">${REASONS.map(r => `<option value="${r[0]}">${r[1]}</option>`).join("")}</select>
   <label class="lab" for="rt">Details (optional). A link to the AWS docs helps.</label><textarea class="field" id="rt" maxlength="1000"></textarea>
   <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn" data-a="ovno">Cancel</button><button class="btn pri" data-a="ovok">Send report</button></div>`,
    async () => {
      try { await api("/api/reports", { method: "POST", body: JSON.stringify({ qid, reason: $("#rr").value, text: $("#rt").value }) }); closeOv(); toast("Thanks, your report was sent."); }
      catch (e) { toast(`Couldn't send the report: ${e.message}`); }
    });
}

/* ---------- events ---------- */
const actions = {
  // The report dialog reads its own fields before closing; every other dialog closes first.
  ovok() { const f = ovFn; if (f && $("#rr")) return f(); closeOv(); f && f(); },
  ovno: closeOv,
  pick(b) { pick(+b.dataset.i); }, next() { go(1); }, prev() { go(-1); }, flag: toggleFlag,
  jump(b) { A.cur = +b.dataset.i; view = "exam"; navOpen = false; save(); render(true); },
  quick(b) { startExam({ size: +b.dataset.n, mode: b.dataset.m }); },
  drill(b) { const d = +b.dataset.d; startExam({ focus: d, size: Math.min(10, bankCount(d)), mode: "practice" }); },
  cust() { const d = $("#customise"); if (d) { d.open = true; prefs.open = true; d.scrollIntoView(); } },
  imppage() { view = "imp"; render(true); },
  rsf(b) { rsF = b.dataset.f; render(false); },
  open(b) { rv = { f: "all", i: +b.dataset.i }; navOpen = false; view = "rev"; render(true); },
  signin() { dialog(`<h3 style="font-size:20px">Sign in</h3><p class="mut">Keep your scores and weak spots across devices. We only receive your name, never your email or contacts.</p><div class="stackv" style="margin:18px 0 6px">${providers.map(p => `<a class="btn lg" href="/api/auth/login/${esc(p)}">Continue with ${PNAMES[p] || esc(p)}</a>`).join("")}</div><div class="row end"><button class="btn ghost" data-a="ovno">Not now</button></div>`); },
  nav() { navOpen = !navOpen; render(false); },
  check() { A.chk[cq().id] = true; save(); render(false); },
  end() {
    if (A.mode === "practice") { const un = A.qs.filter(q => !isAns(q)).length; ask(un ? `${un} question(s) unanswered. Finish practice now and see results?` : "Finish practice and see results?", "Finish", () => finish(false)); }
    else { view = "pre"; render(true); }
  },
  back() { view = "exam"; render(true); },
  submit() { const un = A.qs.filter(q => !isAns(q)).length; ask(un ? `You have ${un} unanswered question(s). Submit anyway? You can't change answers after submitting.` : "Submit your exam? You can't change answers after submitting.", "Submit", () => finish(false)); },
  rev() { rv = { f: "all", i: 0 }; view = "rev"; render(true); },
  res() { navOpen = false; view = "res"; render(true); },
  rnext() { rv.i++; render(true); }, rprev() { rv.i = Math.max(0, rv.i - 1); render(true); },
  rjump(b) { const i = +b.dataset.i, l = rvList(), k = l.findIndex(x => x.i === i); if (k < 0) { rv.f = "all"; rv.i = i; } else rv.i = k; navOpen = false; render(true); },
  copy() { copy(summary(), "Results copied."); },
  home() { if (A && !A.done) { view = "exam"; render(true); return; } A = null; navOpen = false; save(); view = "home"; render(true); },
  imp() { doImport($("#impT").value); },
  tpl() { const q = BANK[0] ? { ...BANK[0] } : null; if (q) delete q.src; copy(JSON.stringify({ title: "My question set", questions: q ? [q] : [] }, null, 2), "Example JSON copied."); },
  dels(b) { const id = b.dataset.id, s = sets.find(x => x.id === id); ask(`Delete the imported set "${s ? s.title : ""}"? Your attempt history is kept.`, "Delete", () => { sets = sets.filter(x => x.id !== id); IDB.set("sets", sets); if (prefs.src === id) prefs.src = "bank"; render(false); }); },
  report(b) { reportDialog(b.dataset.q); },
  async logout() {
    try { await api("/api/auth/logout", { method: "POST" }); } catch { }
    me = null; hist = []; QS = {}; saveProgress(); syncMsg = ""; render(false); toast("Signed out. Your progress stays in your account.");
  },
  delme() {
    ask("Delete your account and all your saved results? This can't be undone.", "Delete everything", async () => {
      try { await api("/api/me", { method: "DELETE" }); me = null; hist = []; QS = {}; saveProgress(); render(false); toast("Your account and results were deleted."); }
      catch (e) { toast(`Couldn't delete: ${e.message}`); }
    });
  }
};
document.addEventListener("click", e => {
  const m = document.querySelector("details.menu[open]"); if (m && !m.contains(e.target)) m.open = false;
  const b = e.target.closest("[data-a]"); if (!b) return;
  if (b.tagName === "A") e.preventDefault();
  actions[b.dataset.a]?.(b);
});
document.addEventListener("submit", e => { if (e.target.id === "startF") { e.preventDefault(); startExam(formCfg(), true); } });
document.addEventListener("toggle", e => { if (e.target.id === "customise") prefs.open = e.target.open; }, true);
document.addEventListener("change", e => {
  const t = e.target;
  if (t.id === "size") $("#min").value = suggest(+t.value);
  if (t.id === "rvf") { rv.f = t.value; rv.i = 0; render(true); }
  if (t.id === "impF" && t.files[0]) { const r = new FileReader(); r.onload = () => { $("#impT").value = r.result; doImport(r.result); }; r.onerror = () => { impMsg = '<div class="err">Could not read that file.</div>'; render(false); }; r.readAsText(t.files[0]); }
});
document.addEventListener("keydown", e => {
  if ($("#ovl").innerHTML) { if (e.key === "Escape") closeOv(); return; }
  if (e.key === "Escape" && navOpen) { navOpen = false; render(false); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches("input,textarea,select")) return;
  const k = e.key.toLowerCase();
  if (view === "exam") {
    const i = "abcde".indexOf(k);
    if (k.length === 1 && i >= 0) { pick(i); e.preventDefault(); }
    else if (k === "n" || k === "arrowright") go(1); else if (k === "p" || k === "arrowleft") go(-1); else if (k === "f") toggleFlag();
  } else if (view === "rev") {
    const l = rvList();
    if ((k === "n" || k === "arrowright") && rv.i < l.length - 1) { rv.i++; render(true); }
    else if ((k === "p" || k === "arrowleft") && rv.i > 0) { rv.i--; render(true); }
  }
});

/* ---------- timer: counts only while the exam is open ---------- */
setInterval(() => {
  const now = Date.now(); if (!A || A.done) return;
  if (view !== "exam" && view !== "pre") { A.ts = now; return; }
  A.used += Math.max(0, (now - A.ts) / 1000); A.ts = now;
  const t = $("#tm"); if (t) { t.textContent = fmt(A.dur ? A.dur - A.used : A.used); t.classList.toggle("low", !!A.dur && A.dur - A.used < 300); }
  if (A.dur && A.used >= A.dur) { A.used = A.dur; finish(true); return; }
  if (Math.floor(A.used) % 5 === 0) save();
}, 1000);
addEventListener("pagehide", save);

/* ---------- boot ---------- */
async function loadBank() {
  try {
    const m = await (await fetch("/bank/manifest.json")).json();
    const parts = await Promise.all(m.files.map(f => fetch(`/bank/${f}`).then(r => { if (!r.ok) throw new Error(f); return r.json(); })));
    BANK = parts.flatMap(p => p.questions.map(q => ({ ...q, src: "bank" })));
  } catch { bankErr = "Couldn't load the question bank. Check your connection and reload the page."; }
}
async function loadMe() {
  try { const d = await api("/api/me"); me = d.user; providers = d.providers || []; }
  catch { me = null; providers = []; }
  if (me) await sync();
}
async function boot() {
  try { await IDB.open(); } catch { storeOK = false; }
  const [s, h, q, a, p] = await Promise.all(["sets", "hist", "qs", "cur", "prefs"].map(k => IDB.get(k)));
  sets = s || []; hist = h || []; QS = q || {}; A = a || null; prefs = { ...prefs, ...(p || {}) };
  await Promise.all([loadBank(), loadMe()]);
  if (A) { A.ts = Date.now(); view = A.done ? "res" : "exam"; }
  render(true);
  // Returning visitors skip the landing page next time (see landing.js).
  try { if (hist.length || me) localStorage.setItem("dop-returning", "1"); } catch { }
  const qp = new URLSearchParams(location.search);
  if (qp.has("start") && !A && BANK.length) startExam({ size: SIZES.includes(+qp.get("start")) ? +qp.get("start") : 20, mode: "exam" });
  if (location.search) history.replaceState(null, "", "/practice");
  if (qp.has("signed-in") && me) toast(`Signed in as ${me.name}. Your progress is synced.`);
}
boot();
