// End-to-end checks against a running deployment.
//   node scripts/smoke.mjs <base-url>          public checks (safe against staging/production)
//   node scripts/smoke.mjs <base-url> --auth   also signs in with the local dev login and exercises sync,
//                                              idempotency, validation, reports and data deletion (wrangler dev only)
const base = (process.argv[2] || "").replace(/\/$/, "");
const withAuth = process.argv.includes("--auth");
if (!/^https?:\/\//.test(base)) { console.error("Usage: node scripts/smoke.mjs <base-url> [--auth]"); process.exit(2); }

const failures = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failures.push(name); };
let cookie = "";
const req = (path, opt = {}) => fetch(base + path, { redirect: "manual", ...opt, headers: { ...(cookie && { cookie }), ...opt.headers } });
const post = (path, body, origin = base, method = "POST") => req(path, { method, headers: { "content-type": "application/json", origin }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });

// A freshly created hostname (custom domain DNS, or a newly enabled workers.dev address that answers 404 at first)
// can take a minute or two to reach the app: wait until the app itself answers before testing.
for (let i = 0; ; i++) {
  let why;
  try {
    const r = await fetch(base + "/api/me");
    if (r.ok || r.headers.get("cf-mitigated")) break;
    why = `status ${r.status}`;
  } catch (e) { why = e.cause?.code || e.message; }
  if (i >= 36) { console.error(`FAIL ${base} never reached the app (${why})`); process.exit(1); }
  console.log(`waiting for ${base} (${why})`);
  await new Promise(r => setTimeout(r, 5000));
}

// Cloudflare bot protection answers with a challenge page instead of the app: report that clearly.
for (const path of ["/", "/bank/manifest.json"]) {
  if ((await req(path)).headers.get("cf-mitigated") === "challenge") {
    console.error(`FAIL ${base}${path} was answered by a Cloudflare security challenge, not the app.\n` +
      "     Cloudflare's bot protection is blocking this runner. See README, \"Smoke tests and bot protection\".");
    process.exit(1);
  }
}

// Public surface
const home = await req("/");
const html = await home.text();
check("home page loads", home.status === 200 && html.includes("DOP-C02"), `status ${home.status}`);
check("security headers set", (home.headers.get("content-security-policy") || "").includes("frame-ancestors 'none'") && home.headers.get("x-content-type-options") === "nosniff");
// Right after a deploy, a newly added asset can miss for a few seconds while it reaches every edge: retry briefly.
const asset = async path => { let r; for (let i = 0; i < 6; i++) { r = await req(path, { cache: "no-store" }); if (r.status === 200) break; await new Promise(z => setTimeout(z, 2000)); } return r; };
for (const f of ["/landing.js", "/theme.js", "/tokens.css", "/ds.css", "/styles.css", "/app.js", "/fonts/Geist-Variable.woff2", "/fonts/GeistMono-Variable.woff2"]) { const r = await asset(f); check(`${f} loads`, r.status === 200, `status ${r.status}`); }
const practice = await req("/practice");
check("practice app page loads", practice.status === 200 && (await practice.text()).includes("/app.js"), `status ${practice.status}`);
check("privacy page loads", (await req("/privacy")).status === 200);
const manifest = await (await req("/bank/manifest.json")).json();
const bankIds = [];
const bankFiles = await Promise.all(manifest.files.map(async f => [f, await asset(`/bank/${f}`)]));
for (const [f, r] of bankFiles) {
  check(`bank file ${f}`, r.status === 200, `status ${r.status}`);
  if (r.status === 200) (await r.json()).questions.forEach(q => bankIds.push(q.id));
}
const index = await asset("/bank/ids.json"), indexed = new Set(index.status === 200 ? await index.json() : []);
check("id index covers the bank", bankIds.length > 0 && bankIds.every(id => indexed.has(id)), `status ${index.status}`);
const me = await (await req("/api/me")).json();
check("/api/me answers for guests", me.user === null && Array.isArray(me.providers));
check("progress needs sign-in", (await req("/api/progress")).status === 401);
check("writes from other sites rejected", (await post("/api/attempts", {}, "https://evil.example")).status === 403);
check("unknown API path is 404", (await req("/api/nope")).status === 404);

if (withAuth) {
  const login = await req("/api/auth/login/dev?name=smoke-test");
  cookie = (login.headers.get("set-cookie") || "").match(/sid=[^;]+/)?.[0] || "";
  check("dev sign-in sets an HttpOnly session", login.status === 302 && /HttpOnly/i.test(login.headers.get("set-cookie") || "") && !!cookie);
  check("/api/me shows the user", (await (await req("/api/me")).json()).user?.name === "smoke-test");

  const ids = bankIds.slice(0, 3), now = Date.now();
  const attempt = { id: `smoke-${now}`, date: now, title: "Smoke test", mode: "exam", n: 3, c: 2, scaled: 700, used: 60,
    dom: { 1: [2, 3] }, missed: [ids[2]], results: { [ids[0]]: 1, [ids[1]]: 1, [ids[2]]: 0 } };
  check("attempt saved", (await post("/api/attempts", { attempts: [attempt] })).status === 200);
  check("retried upload accepted", (await post("/api/attempts", { attempts: [attempt] })).status === 200);
  const p = await (await req("/api/progress")).json();
  check("retry not double-counted", p.attempts.length === 1 && p.qstats[ids[0]]?.seen === 1, JSON.stringify(p.qstats[ids[0]]));
  check("missed question recorded", p.qstats[ids[2]]?.last_ok === 0);
  if (manifest.retired?.length) check("retired question id still syncs", (await post("/api/attempts", { attempts: [{ ...attempt, id: `smoke-r-${now}`, results: { [manifest.retired[0]]: 1 } }] })).status === 200);
  check("unknown question id rejected", (await post("/api/attempts", { attempts: [{ ...attempt, id: `smoke-x-${now}`, results: { "not-in-bank": 1 } }] })).status === 400);
  check("impossible score rejected", (await post("/api/attempts", { attempts: [{ ...attempt, id: `smoke-y-${now}`, c: 9 }] })).status === 400);
  check("oversized batch rejected", (await post("/api/attempts", { attempts: Array(21).fill(attempt) })).status === 400);
  check("invalid JSON rejected", (await post("/api/attempts", "{x")).status === 400);
  check("report saved", (await post("/api/reports", { qid: ids[0], reason: "typo", text: "smoke test" })).status === 200);
  check("report for unknown question rejected", (await post("/api/reports", { qid: "nope", reason: "typo", text: "" })).status === 400);
  check("delete my data", (await post("/api/me", undefined, base, "DELETE")).status === 200);
  check("session gone after delete", (await req("/api/progress")).status === 401);
}

console.log(failures.length ? `\n${failures.length} check(s) failed.` : "\nAll checks passed.");
process.exit(failures.length ? 1 : 0);
