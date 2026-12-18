// Landing page. Loaded in <head> so returning users go straight to the app before the page paints.
// Links inside the site (logo, nav) carry a same-origin referrer, so the landing page stays reachable.
try {
  const fromSite = document.referrer && new URL(document.referrer).origin === location.origin;
  if (localStorage.getItem("dop-returning") && !fromSite && !location.hash) location.replace("/practice");
} catch { }

const SAMPLE = { file: "mock-a.json", id: "q02" };
const LET = "ABCDE";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function sample() {
  const box = document.getElementById("sampleQ");
  let q;
  try { q = (await (await fetch(`/bank/${SAMPLE.file}`)).json()).questions.find(x => x.id === SAMPLE.id); } catch { }
  if (!q) { box.innerHTML = `<p class="mut">The sample couldn't load. <a href="/practice">Open the practice exam</a> instead.</p>`; return; }
  const keys = Object.keys(q.options).sort();
  const draw = pick => {
    const done = pick != null, ok = done && q.correct.includes(pick);
    box.innerHTML = `<div class="meta"><span class="tag">D${q.domain} · ${esc(q.topic)}</span></div>
      <div class="qt">${esc(q.question)}</div><p class="hint">Choose ONE</p>
      <div class="opts" role="radiogroup">${keys.map((k, i) => {
        let c = "opt r"; if (done) { if (q.correct.includes(k)) c += " ok"; else if (k === pick) c += " bad"; }
        const ww = done && k === pick && !ok && q.whyWrong?.[k] ? `<p class="ww"><b>Your pick.</b> ${esc(q.whyWrong[k])}</p>` : "";
        return `<button class="${c}" data-k="${k}" role="radio" aria-checked="${k === pick}" ${done ? "disabled" : ""}><span class="k">${LET[i]}</span><span>${esc(q.options[k])}</span></button>${ww}`;
      }).join("")}</div>
      ${done ? `<div class="fb ${ok ? "good" : "wrong"}"><h3>${ok ? "Correct" : "Not quite"} · the answer is ${LET[keys.indexOf(q.correct[0])]}</h3><p>${esc(q.explanation)}</p></div>
      <div class="row" style="margin-top:20px"><a class="btn pri" href="/practice?start=20">Try 20 more like this</a><button class="btn ghost" data-again>Try again</button></div>` : ""}`;
  };
  box.addEventListener("click", e => {
    const b = e.target.closest("[data-k]"); if (b) draw(b.dataset.k);
    if (e.target.closest("[data-again]")) draw(null);
  });
  draw(null);
}
document.addEventListener("DOMContentLoaded", sample);
