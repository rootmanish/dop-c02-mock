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
let me = null, providers = [], syncMsg = "", view = "home", navOpen = false, impMsg = "", rv = { f: "all", i: 0 };

const save = () => IDB.set("cur", A);
const saveProgress = () => { IDB.set("hist", hist); IDB.set("qs", QS); };
const cq = () => A.qs[A.order[A.cur]];
const isAns = q => (A.ans[q.id] || []).length === q.choose;

function toast(m) { const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
let ovFn = null;
function dialog(html, fn) { $("#ovl").innerHTML = `<div class="ov" role="dialog" aria-modal="true"><div>${html}</div></div>`; ovFn = fn; ($("#ovl textarea,#ovl select,#ovl [data-a=ovok]") || $("#ovl button")).focus(); }
function ask(msg, ok, fn) { dialog(`<p>${esc(msg)}</p><div class="row" style="justify-content:flex-end;margin-top:16px"><button data-a="ovno">Cancel</button><button class="pri" data-a="ovok">${esc(ok)}</button></div>`, fn); }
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
  $("#app").innerHTML = { home: rHome, exam: rExam, pre: rPre, res: rRes, rev: rRev }[view]();
  if (view === "home") drawTrend();
  labelStacks();
  if (top) window.scrollTo(0, 0);
}
function labelStacks() { for (const c of document.querySelectorAll(".stack td:not([data-l])")) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest("table").rows[0].cells[i]?.textContent || ""; } }

function bar(label, p, sub) { return `<div class="bar"><span>${label} <span class="mut">${sub}</span></span><b>${p}%</b><div class="tr"><i class="${p < 75 ? "lo" : ""}" style="width:${p}%"></i><em></em></div></div>`; }
function domBars(d, sortLow) {
  let ks = [1, 2, 3, 4, 5, 6].filter(i => d[i] && d[i][1] > 0);
  if (sortLow) ks.sort((a, b) => d[a][0] / d[a][1] - d[b][0] / d[b][1]);
  return ks.map(i => bar(`D${i} · ${DOM[i]}`, Math.round(100 * d[i][0] / d[i][1]), `· ${d[i][0]}/${d[i][1]} correct · ${WT[i]}% of exam`)).join("");
}
function domAgg() { const d = {}; for (let i = 1; i <= 6; i++) d[i] = [0, 0]; hist.forEach(h => { for (let i = 1; i <= 6; i++) { const x = h.dom && h.dom[i]; if (x) { d[i][0] += x[0]; d[i][1] += x[1]; } } }); return d; }
function bankCover() {
  return [1, 2, 3, 4, 5, 6].map(d => {
    const qs = BANK.filter(q => q.domain === d), seen = qs.filter(q => QS[q.id]).length, ok = qs.filter(q => QS[q.id]?.last_ok).length;
    return qs.length ? bar(`D${d} · ${DOM[d]}`, Math.round(100 * ok / qs.length), `· ${ok} of ${qs.length} last answered right · ${qs.length - seen} unseen`) : "";
  }).join("");
}

function acctHtml() {
  if (me) return `<div class="acct"><span>Signed in as <b>${esc(me.name)}</b> · progress syncs to your account</span><button data-a="logout">Sign out</button><button data-a="delme">Delete my data</button></div>`;
  const names = { github: "GitHub", google: "Google", dev: "local test account" };
  return `<div class="acct">${providers.map(p => `<a class="btn" href="/api/auth/login/${p}">Sign in with ${names[p] || esc(p)}</a>`).join("")}<span class="sm">${providers.length ? "Optional: sign in to keep your progress across devices." : "Your progress is saved in this browser."}</span></div>`;
}

function rHome() {
  const srcs = [{ id: "bank", title: `Question bank (${BANK.length} questions)` }, ...sets.map(s => ({ id: s.id, title: `${s.title} (${s.questions.length}, imported)` }))];
  if (!srcs.some(s => s.id === prefs.src)) prefs.src = "bank";
  const best = hist.length ? Math.max(...hist.map(h => h.scaled)) : null, last = hist[hist.length - 1];
  const seen = BANK.filter(q => QS[q.id]).length;
  return `<div class="band mast"><div class="wrap"><h1>DOP-C02 mock exam</h1>
   <p>Free practice for the AWS Certified DevOps Engineer – Professional exam. Timed, domain-weighted mocks drawn from a growing bank of original scenario questions, with an explanation for every option.</p>${acctHtml()}</div></div>
  ${bankErr ? `<div class="band"><div class="wrap err">${esc(bankErr)}</div></div>` : ""}
  ${syncMsg || !storeOK ? `<div class="band" style="padding-bottom:0"><div class="wrap">${syncMsg ? `<div class="note">${esc(syncMsg)}</div>` : ""}${storeOK ? "" : `<div class="note">This browser blocks local storage (private mode?), so progress won't be kept after you close the tab.</div>`}</div></div>` : ""}
  <div class="band"><div class="wrap cols">
   <form id="startF">
    <h2>Start an attempt</h2>
    <label class="lab" for="src">Questions from</label>
    <select id="src">${srcs.map(s => `<option value="${esc(s.id)}" ${s.id === prefs.src ? "selected" : ""}>${esc(s.title)}</option>`).join("")}</select>
    <div class="two">
     <div><label class="lab" for="size">Number of questions</label><select id="size">${SIZES.map(n => `<option value="${n}" ${n === prefs.size ? "selected" : ""}>${n}${n === 75 ? " (full exam)" : ""}</option>`).join("")}</select></div>
     <div><label class="lab" for="focus">Domains</label><select id="focus"><option value="0">All, weighted like the exam</option>${[1, 2, 3, 4, 5, 6].map(d => `<option value="${d}" ${d === prefs.focus ? "selected" : ""}>D${d} only · ${DOM[d]}</option>`).join("")}</select></div>
    </div>
    <label class="chk"><input type="checkbox" id="smart" ${prefs.smart ? "checked" : ""}> Missed and unseen questions first</label>
    <span class="lab">Mode</span>
    <div class="seg">
     <label><input type="radio" name="mode" value="exam" ${prefs.mode !== "practice" ? "checked" : ""}><span>Exam mode<small>Answers hidden until you submit</small></span></label>
     <label><input type="radio" name="mode" value="practice" ${prefs.mode === "practice" ? "checked" : ""}><span>Practice mode<small>Check each answer as you go</small></span></label>
    </div>
    <label class="lab" for="min">Time limit in minutes (0 = untimed) · real exam: 180 min for 75 questions</label>
    <input id="min" type="number" min="0" max="600" value="${suggest(prefs.size)}">
    <label class="chk"><input type="checkbox" id="shq" ${prefs.shq ? "checked" : ""}> Shuffle question order</label>
    <label class="chk"><input type="checkbox" id="sho" ${prefs.sho ? "checked" : ""}> Shuffle answer options</label>
    <div class="row" style="margin-top:14px"><button class="pri" type="submit" ${BANK.length || sets.length ? "" : "disabled"}>Start attempt</button></div>
    <p class="mut sm" style="margin-top:12px">Keys during the exam: <kbd>A</kbd>–<kbd>E</kbd> select · <kbd>N</kbd> next · <kbd>P</kbd> previous · <kbd>F</kbd> flag</p>
   </form>
   <div>
    <h2>Your progress</h2>
    ${hist.length ? `<div class="kpis"><div><b>${hist.length}</b><span>attempts</span></div><div><b>${best}</b><span>best score</span></div><div><b>${last.scaled}</b><span>last score</span></div></div>
    <svg id="trend" width="100%" height="190" role="img" aria-label="Scaled score across attempts"></svg>
    <h3 style="margin-top:18px">Weakest domains, all attempts</h3><div class="bars">${domBars(domAgg(), true)}</div>` : `<p class="mut">No attempts yet. After your first mock you'll see your score trend and weakest domains here.</p>`}
    ${BANK.length ? `<h3 style="margin-top:22px">Question bank coverage</h3><p class="mut sm">You've seen ${seen} of ${BANK.length} questions. Bars show how many you got right the last time you saw them.</p><div class="bars">${bankCover()}</div><p class="mut sm" style="margin-top:8px">Dashed line = 75%, roughly the pass level.</p>` : ""}
   </div>
  </div></div>
  ${hist.length ? `<div class="band rule"><div class="wrap"><h2>Attempt history</h2>
   <table class="stack"><thead><tr><th>Date</th><th>Attempt</th><th>Mode</th><th>Score</th><th>Correct</th><th>Result</th></tr></thead><tbody>
   ${hist.slice().reverse().map(h => `<tr><td>${esc(day(h.date))}</td><td>${esc(h.title)}</td><td>${esc(h.mode)}</td><td>${h.scaled}</td><td>${h.c}/${h.n} (${Math.round(h.c / h.n * 100)}%)</td><td><span class="pill ${h.scaled >= 750 ? "pass" : "fail"}">${h.scaled >= 750 ? "PASS" : "FAIL"}</span></td></tr>`).join("")}
   </tbody></table></div></div>` : ""}
  <div class="band rule"><div class="wrap cols">
   <div><h2>Import your own questions</h2>
    <p class="mut sm">Paste a question set in JSON, or choose a .json file. Imported sets stay in this browser and are not uploaded.</p>
    <label class="lab" for="impT">Question set JSON</label>
    <textarea id="impT" spellcheck="false" placeholder='{"title":"My set","questions":[...]}'></textarea>
    <div class="row" style="margin-top:10px"><button class="pri" data-a="imp">Validate and load</button><label class="chk" style="border:1px solid var(--rule);border-radius:8px;padding:0 14px">Choose .json file<input type="file" id="impF" accept=".json,application/json" style="position:absolute;opacity:0;width:1px"></label><button data-a="tpl">Copy example JSON</button></div>
    <div id="impM">${impMsg}</div>
   </div>
   <div><h2>Imported sets</h2>
    ${sets.length ? `<ul class="sets">${sets.map(s => `<li><span>${esc(s.title)} <span class="mut sm">${esc(day(s.added))} · ${s.questions.length} q</span></span><button class="ghost sm" data-a="dels" data-id="${esc(s.id)}">Delete</button></li>`).join("")}</ul>` : `<p class="mut sm">None yet.</p>`}
   </div>
  </div></div>
  <footer class="band rule"><div class="wrap">
   <p>Not affiliated with or endorsed by Amazon Web Services. AWS and related marks are trademarks of Amazon.com, Inc. or its affiliates. The questions are original practice material and may contain mistakes. Please use “Report a problem” on any question that looks wrong.</p>
   <details><summary>Privacy</summary><p style="margin-top:8px">Without signing in, everything stays in your browser. If you sign in, we store your sign-in provider's user ID, your display name, your exam results and per-question results, so your progress follows you across devices, plus any question reports you send. One cookie keeps you signed in. There are no ads, analytics or trackers. “Delete my data” removes your account and results. Reports you sent are kept without your name so the questions can be fixed.</p></details>
   <p><a href="/privacy.html">Privacy policy</a> · <a href="https://github.com/rootmanish/dop-c02-mock">Source</a></p>
  </div></footer>`;
}

function drawTrend() {
  const svg = $("#trend"); if (!svg) return;
  const W = svg.clientWidth || 600, H = 190, L = 40, R = 12, T = 12, B = 26, hs = hist.slice(-30);
  const y = v => T + (H - T - B) * (1 - (v - 100) / 900), x = i => hs.length < 2 ? L + (W - L - R) / 2 : L + (W - L - R) * i / (hs.length - 1);
  const pts = hs.map((h, i) => [x(i), y(h.scaled), h]);
  svg.innerHTML = [100, 400, 750, 1000].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)" ${v === 750 ? 'stroke-dasharray="5 4" stroke="var(--mut)"' : ""}/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("")
    + `<text x="${W - R}" y="${y(750) - 6}" text-anchor="end">pass 750</text>`
    + (pts.length > 1 ? `<polyline fill="none" stroke="var(--teal)" stroke-width="2.5" points="${pts.map(p => p[0] + "," + p[1]).join(" ")}"/>` : "")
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
function startExam() {
  const src = $("#src").value, size = +$("#size").value, focus = +$("#focus").value, smart = $("#smart").checked;
  const mode = document.querySelector("[name=mode]:checked").value, min = Math.max(0, Math.min(600, parseInt($("#min").value) || 0));
  prefs = { src, size, focus, smart, mode, shq: $("#shq").checked, sho: $("#sho").checked }; IDB.set("prefs", prefs);
  const set = src === "bank" ? { title: "", questions: BANK } : sets.find(s => s.id === src);
  const qs = pickQuestions(set.questions, size, focus, smart).map(q => structuredClone(q));
  if (!qs.length) { toast("No questions match that choice."); return; }
  if (!prefs.shq) qs.sort((a, b) => a.domain - b.domain);
  const opt = {}; qs.forEach(q => { const k = Object.keys(q.options).sort(); opt[q.id] = prefs.sho ? shuffle(k) : k; });
  const title = (src === "bank" ? `${focus ? `D${focus} drill` : "Mock"} · ${qs.length} questions` : `${set.title} · ${qs.length} questions`).slice(0, 120);
  A = { title, qs, order: qs.map((_, i) => i), opt, ans: {}, flag: {}, chk: {}, cur: 0, mode, dur: min * 60, used: 0, ts: Date.now(), done: false };
  save(); view = "exam"; render(true);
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
const reportBtn = q => q.src === "bank" ? `<button class="ghost sm" data-a="report" data-q="${esc(q.id)}">Report a problem with this question</button>` : "";
function fbHtml(q, sel) {
  const ok = same(sel, q.correct);
  return `<div class="fb ${ok ? "good" : "wrong"}"><h3>${ok ? "Correct" : sel.length ? "Incorrect" : "Not answered"} · answer: ${letters(q, q.correct).join(", ")}</h3><p>${esc(q.explanation)}</p>${reportBtn(q)}</div>`;
}
function navHtml(rev) {
  return `<div class="grid">${A.order.map((qi, i) => {
    const q = A.qs[qi], s = A.ans[q.id] || []; let c = rev ? (A.res.per[q.id] ? "ok" : "bad") : s.length === q.choose ? "a" : s.length ? "p" : "";
    if (A.flag[q.id]) c += " fl"; if (i === (rev ? rvIdx() : A.cur)) c += " cur";
    return `<button class="${c}" data-a="${rev ? "rjump" : "jump"}" data-i="${i}" aria-label="Question ${i + 1}${A.flag[q.id] ? ", flagged" : ""}">${i + 1}</button>`;
  }).join("")}</div>`;
}
function rExam() {
  const q = cq(), sel = A.ans[q.id] || [], n = A.order.length, pr = A.mode === "practice", rev = pr && A.chk[q.id];
  const answered = A.qs.filter(isAns).length, flags = Object.values(A.flag).filter(Boolean).length;
  return `<div class="bar-top"><span class="t">${esc(A.title)} <span class="mut sm">· ${pr ? "Practice" : "Exam"} mode</span></span>${timerHtml()}<button id="navT" data-a="nav" aria-expanded="${navOpen}">Questions</button><button data-a="end">${pr ? "Finish" : "Review & submit"}</button></div>
  <div class="ex"><main>
   <div class="meta"><b>Question ${A.cur + 1} of ${n}</b><span class="tag">D${q.domain} · ${DOM[q.domain]}</span>${A.flag[q.id] ? '<span class="tag f">Flagged</span>' : ""}</div>
   <div class="qt">${esc(q.question)}</div>
   <p class="hint">${q.choose > 1 ? `Choose ${["", "ONE", "TWO", "THREE", "FOUR"][q.choose] || q.choose}. Selected ${sel.length} of ${q.choose}.` : "Choose ONE."}</p>
   <div class="opts" role="${q.choose > 1 ? "group" : "radiogroup"}">${optsHtml(q, rev, sel)}</div>
   ${pr && !rev ? `<div class="row" style="margin-top:16px"><button class="pri" data-a="check" ${sel.length === q.choose ? "" : "disabled"}>Check answer</button></div>` : ""}
   ${rev ? fbHtml(q, sel) : ""}
  </main>
  <aside class="${navOpen ? "open" : ""}"><h3>Questions</h3><p class="mut sm">${answered} of ${n} answered · ${flags} flagged</p>${navHtml(false)}
   <div class="legend"><span><i style="background:var(--tbg)"></i>Answered</span><span><i style="border-style:dashed"></i>Partly answered</span><span><i style="border-color:var(--rule)"></i>Unanswered</span><span><i style="background:var(--flag);border-color:var(--flag);border-radius:50%"></i>Flagged</span></div></aside></div>
  <div class="foot"><button data-a="prev" ${A.cur ? "" : "disabled"}>‹ Previous</button><div class="row"><button data-a="flag" class="${A.flag[q.id] ? "flagon" : ""}" aria-pressed="${!!A.flag[q.id]}">${A.flag[q.id] ? "Flagged" : "Flag for review"}</button>${A.cur < n - 1 ? `<button class="pri" data-a="next">Next ›</button>` : `<button class="pri" data-a="end">${pr ? "Finish" : "Review & submit"}</button>`}</div></div>`;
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
  const chips = a => a.length ? `<div class="chips">${a.map(x => `<button data-a="jump" data-i="${x.i}">${x.i + 1}</button>`).join("")}</div>` : `<p class="mut">None.</p>`;
  return `<div class="bar-top"><span class="t">${esc(A.title)}</span>${timerHtml()}</div>
  <div class="band"><div class="wrap" style="max-width:760px">
   <h2>Review before you submit</h2>
   <div class="kpis"><div><b>${list.length - un.length}</b><span>answered</span></div><div><b>${un.length}</b><span>unanswered</span></div><div><b>${fl.length}</b><span>flagged</span></div></div>
   <h3>Unanswered${un.length ? " · there's no penalty for guessing" : ""}</h3>${chips(un)}
   <h3>Flagged for review</h3>${chips(fl)}
   <h3>All questions</h3>${navHtml(false)}
   <div class="row" style="margin-top:24px"><button data-a="back">Back to exam</button><button class="pri" data-a="submit">Submit exam</button></div>
  </div></div>`;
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
  view = "res"; render(true);
  if (auto) toast("Time's up. Your exam was submitted automatically.");
  if (me) sync();
}
function rRes() {
  const r = A.res, p = r.scaled >= 750;
  return `<div class="band mast"><div class="wrap res-top">
   <div><p style="margin:0">${esc(A.title)} · ${A.mode === "practice" ? "Practice" : "Exam"} mode${A.auto ? " · auto-submitted at time-out" : ""}</p>
    <div class="big" style="margin-top:8px">${r.scaled}<span style="font-size:.4em"> / 1000</span></div>
    <p class="verdict">${p ? "PASS" : "FAIL"} · pass mark 750</p>
    <p>${r.c} of ${r.n} correct (${Math.round(r.pct * 100)}%) · time ${dur(A.used)} · ${dur(A.used / r.n)} per question</p>
    <p class="sm" style="opacity:.9">The score is an estimate: raw % is mapped straight onto 100–1000, so about 72% ≈ 750. AWS uses its own scaling, so treat anything under 800 as borderline.</p>
   </div>
   <div style="background:var(--bg);color:var(--ink);border-radius:12px;padding:18px 20px"><h3>By domain</h3><div class="bars">${domBars(r.dom, false)}</div></div>
  </div></div>
  <div class="band"><div class="wrap">
   <div class="row"><button class="pri" data-a="rev">Review answers</button><button data-a="copy">Copy results summary</button><button data-a="home">New attempt</button></div>
   <div id="cpy"></div>
  </div></div>`;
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
  return `<div class="bar-top"><span class="t">Answer review · ${esc(A.title)}</span><select id="rvf" aria-label="Filter questions" style="width:auto">${fo.map(o => `<option value="${o[0]}" ${rv.f === o[0] ? "selected" : ""}>${o[1]}</option>`).join("")}</select><button data-a="res">Back to results</button></div>
  <div class="ex"><main>${body}</main><aside class="open"><h3>All questions</h3><p class="mut sm">${l.length} shown with this filter</p>${navHtml(true)}</aside></div>
  <div class="foot"><button data-a="rprev" ${rv.i > 0 ? "" : "disabled"}>‹ Previous</button><span class="mut sm" style="align-self:center">${l.length ? rv.i + 1 : 0} / ${l.length}</span><button class="pri" data-a="rnext" ${rv.i < l.length - 1 ? "" : "disabled"}>Next ›</button></div>`;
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
  impMsg = `<div class="okm">Loaded "${esc(s.title)}" with ${qs.length} questions. It's selected under Start an attempt.</div>`; render(false);
}
async function copy(txt, okMsg) {
  try { await navigator.clipboard.writeText(txt); toast(okMsg); }
  catch {
    const b = $("#cpy") || $("#impM"); if (!b) return;
    b.innerHTML = `<p class="sm mut" style="margin-top:12px">Copying didn't work here. Select the text below and copy it yourself.</p><textarea readonly id="cpyT"></textarea>`;
    const t = $("#cpyT"); t.value = txt; t.focus(); t.select();
  }
}
function reportDialog(qid) {
  if (!me) { dialog(`<p>${providers.length ? "Sign in to report a problem with a question. It helps us follow up and keeps out spam." : "Question reports need an account, and sign-in isn't set up on this site yet."}</p><div class="row" style="justify-content:flex-end;margin-top:16px"><button data-a="ovno">Close</button></div>`); return; }
  dialog(`<h3>Report a problem</h3><p class="mut sm">Question ${esc(qid)}</p>
   <label class="lab" for="rr">What's wrong?</label><select id="rr">${REASONS.map(r => `<option value="${r[0]}">${r[1]}</option>`).join("")}</select>
   <label class="lab" for="rt">Details (optional). A link to the AWS docs helps.</label><textarea id="rt" maxlength="1000"></textarea>
   <div class="row" style="justify-content:flex-end;margin-top:16px"><button data-a="ovno">Cancel</button><button class="pri" data-a="ovok">Send report</button></div>`,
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
  nav() { navOpen = !navOpen; render(false); },
  check() { A.chk[cq().id] = true; save(); render(false); },
  end() {
    if (A.mode === "practice") { const un = A.qs.filter(q => !isAns(q)).length; ask(un ? `${un} question(s) unanswered. Finish practice now and see results?` : "Finish practice and see results?", "Finish", () => finish(false)); }
    else { view = "pre"; render(true); }
  },
  back() { view = "exam"; render(true); },
  submit() { const un = A.qs.filter(q => !isAns(q)).length; ask(un ? `You have ${un} unanswered question(s). Submit anyway? You can't change answers after submitting.` : "Submit your exam? You can't change answers after submitting.", "Submit", () => finish(false)); },
  rev() { rv = { f: "all", i: 0 }; view = "rev"; render(true); },
  res() { view = "res"; render(true); },
  rnext() { rv.i++; render(true); }, rprev() { rv.i = Math.max(0, rv.i - 1); render(true); },
  rjump(b) { const i = +b.dataset.i, l = rvList(), k = l.findIndex(x => x.i === i); if (k < 0) { rv.f = "all"; rv.i = i; } else rv.i = k; render(true); },
  copy() { copy(summary(), "Results copied."); },
  home() { A = null; save(); view = "home"; render(true); },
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
  const b = e.target.closest("[data-a]"); if (!b) return;
  actions[b.dataset.a]?.(b);
});
document.addEventListener("submit", e => { if (e.target.id === "startF") { e.preventDefault(); startExam(); } });
document.addEventListener("change", e => {
  const t = e.target;
  if (t.id === "size") $("#min").value = suggest(+t.value);
  if (t.id === "rvf") { rv.f = t.value; rv.i = 0; render(true); }
  if (t.id === "impF" && t.files[0]) { const r = new FileReader(); r.onload = () => { $("#impT").value = r.result; doImport(r.result); }; r.onerror = () => { impMsg = '<div class="err">Could not read that file.</div>'; render(false); }; r.readAsText(t.files[0]); }
});
document.addEventListener("keydown", e => {
  if ($("#ovl").innerHTML) { if (e.key === "Escape") closeOv(); return; }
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
  if (location.search.includes("signed-in")) { history.replaceState(null, "", "/"); if (me) toast(`Signed in as ${me.name}. Your progress is synced.`); }
}
boot();
