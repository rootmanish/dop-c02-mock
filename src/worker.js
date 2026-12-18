// API for the DOP-C02 mock exam. Static files (app, question bank) are served by Workers static assets;
// only /api/* reaches this code. State lives in D1 (binding DB).

const DAY = 86400000, SESSION_MS = 30 * DAY;
const REASONS = ["wrong-answer", "unclear", "outdated", "typo", "other"];

const PROVIDERS = {
  github: {
    auth: "https://github.com/login/oauth/authorize", token: "https://github.com/login/oauth/access_token",
    scope: "read:user", id: "GITHUB_CLIENT_ID", secret: "GITHUB_CLIENT_SECRET",
    async profile(tok) {
      const r = await fetch("https://api.github.com/user", { headers: { authorization: `Bearer ${tok}`, accept: "application/vnd.github+json", "user-agent": "dop-c02-mock" } });
      if (!r.ok) throw new Error(`github profile ${r.status}`);
      const u = await r.json();
      return { pid: String(u.id), name: u.name || u.login };
    }
  },
  google: {
    auth: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token",
    scope: "openid profile", id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET",
    async profile(tok) {
      const r = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${tok}` } });
      if (!r.ok) throw new Error(`google profile ${r.status}`);
      const u = await r.json();
      return { pid: String(u.sub), name: u.name || "Google user" };
    }
  }
};

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const json = (data, status = 200, headers = new Headers()) => {
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(data), { status, headers });
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      // Cookies are SameSite=Lax; checking Origin on writes closes the remaining CSRF gap.
      if (req.method !== "GET" && req.headers.get("origin") !== url.origin) fail(403, "Bad origin");
      return await route(req, env, url);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Server error" }, 500);
    }
  }
};

async function route(req, env, url) {
  const p = url.pathname, m = req.method;
  if (p === "/api/me" && m === "GET") {
    const u = await currentUser(req, env);
    return json({ user: u && { name: u.name, provider: u.provider }, providers: providers(env, url) });
  }
  if (p === "/api/me" && m === "DELETE") return deleteMe(req, env);
  if (p === "/api/auth/logout" && m === "POST") return logout(req, env);
  let r;
  if ((r = p.match(/^\/api\/auth\/login\/([a-z]+)$/)) && m === "GET") return login(r[1], env, url);
  if ((r = p.match(/^\/api\/auth\/callback\/([a-z]+)$/)) && m === "GET") return callback(r[1], req, env, url);
  if (p === "/api/progress" && m === "GET") return progress(req, env);
  if (p === "/api/attempts" && m === "POST") return saveAttempts(req, env, url);
  if (p === "/api/reports" && m === "POST") return report(req, env, url);
  fail(404, "Not found");
}

/* ---------- auth ---------- */
const devLogin = (env, url) => env.DEV_LOGIN === "1" && ["localhost", "127.0.0.1"].includes(url.hostname);
const providers = (env, url) => [...Object.keys(PROVIDERS).filter(k => env[PROVIDERS[k].id] && env[PROVIDERS[k].secret]), ...(devLogin(env, url) ? ["dev"] : [])];

function token() {
  const a = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function sha256(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function cookie(req, name) {
  for (const c of (req.headers.get("cookie") || "").split(";")) {
    const i = c.indexOf("=");
    if (i > 0 && c.slice(0, i).trim() === name) return c.slice(i + 1).trim();
  }
  return null;
}
const setCookie = (name, val, maxAge, path = "/") => `${name}=${val}; Path=${path}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

async function currentUser(req, env) {
  const t = cookie(req, "sid");
  if (!t) return null;
  const u = await env.DB.prepare("SELECT u.id, u.name, u.provider, s.expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?")
    .bind(await sha256(t)).first();
  return u && u.expires > Date.now() ? u : null;
}
async function requireUser(req, env) { return (await currentUser(req, env)) || fail(401, "Sign in first"); }

function login(name, env, url) {
  if (name === "dev") {
    if (!devLogin(env, url)) fail(404, "Not found");
    return signIn(env, "dev", "dev-" + (url.searchParams.get("name") || "tester").slice(0, 40), url.searchParams.get("name") || "Local tester");
  }
  const pv = PROVIDERS[name];
  if (!pv || !providers(env, url).includes(name)) fail(404, "Unknown sign-in provider");
  const state = token();
  const q = new URLSearchParams({ client_id: env[pv.id], redirect_uri: `${url.origin}/api/auth/callback/${name}`, scope: pv.scope, state, response_type: "code" });
  const h = new Headers({ location: `${pv.auth}?${q}` });
  h.append("set-cookie", setCookie("oauth_state", `${name}.${state}`, 600, "/api/auth"));
  return new Response(null, { status: 302, headers: h });
}

async function callback(name, req, env, url) {
  const pv = PROVIDERS[name];
  if (!pv || !providers(env, url).includes(name)) fail(404, "Unknown sign-in provider");
  const code = url.searchParams.get("code"), state = url.searchParams.get("state");
  if (!code || !state || cookie(req, "oauth_state") !== `${name}.${state}`) fail(400, "Sign-in expired or was tampered with. Please try again.");
  const tr = await fetch(pv.token, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env[pv.id], client_secret: env[pv.secret], code, redirect_uri: `${url.origin}/api/auth/callback/${name}`, grant_type: "authorization_code" })
  });
  const td = await tr.json().catch(() => ({}));
  if (!tr.ok || !td.access_token) fail(502, "Sign-in provider rejected the login");
  const prof = await pv.profile(td.access_token);
  return signIn(env, name, prof.pid, prof.name);
}

async function signIn(env, provider, pid, name) {
  const now = Date.now();
  const u = await env.DB.prepare("INSERT INTO users (provider, provider_id, name, created) VALUES (?, ?, ?, ?) ON CONFLICT (provider, provider_id) DO UPDATE SET name = excluded.name RETURNING id")
    .bind(provider, pid, String(name).slice(0, 80), now).first();
  const t = token();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires < ?").bind(u.id, now),
    env.DB.prepare("INSERT INTO sessions (id, user_id, expires) VALUES (?, ?, ?)").bind(await sha256(t), u.id, now + SESSION_MS)
  ]);
  const h = new Headers({ location: "/practice?signed-in" });
  h.append("set-cookie", setCookie("sid", t, SESSION_MS / 1000));
  h.append("set-cookie", setCookie("oauth_state", "", 0, "/api/auth"));
  return new Response(null, { status: 302, headers: h });
}

async function logout(req, env) {
  const t = cookie(req, "sid");
  if (t) await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256(t)).run();
  return json({ ok: true }, 200, new Headers({ "set-cookie": setCookie("sid", "", 0) }));
}

async function deleteMe(req, env) {
  const u = await requireUser(req, env);
  await env.DB.batch([
    env.DB.prepare("UPDATE reports SET user_id = NULL WHERE user_id = ?").bind(u.id),
    env.DB.prepare("DELETE FROM qstats WHERE user_id = ?").bind(u.id),
    env.DB.prepare("DELETE FROM attempts WHERE user_id = ?").bind(u.id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(u.id)
  ]);
  return json({ ok: true }, 200, new Headers({ "set-cookie": setCookie("sid", "", 0) }));
}

/* ---------- progress ---------- */
async function progress(req, env) {
  const u = await requireUser(req, env);
  const [a, s] = await env.DB.batch([
    env.DB.prepare("SELECT id, created, title, mode, n, c, scaled, used, dom, missed FROM attempts WHERE user_id = ? ORDER BY created DESC LIMIT 500").bind(u.id),
    env.DB.prepare("SELECT qid, seen, correct, last_ok, last_at FROM qstats WHERE user_id = ?").bind(u.id)
  ]);
  return json({
    attempts: a.results.reverse().map(r => ({ ...r, dom: JSON.parse(r.dom), missed: JSON.parse(r.missed) })),
    qstats: Object.fromEntries(s.results.map(r => [r.qid, { seen: r.seen, correct: r.correct, last_ok: r.last_ok, last_at: r.last_at }]))
  });
}

// Question ids in the published bank, loaded once per isolate. Only these get per-question stats.
let bankIds = null;
async function getBankIds(env, url) {
  if (bankIds) return bankIds;
  const m = await (await env.ASSETS.fetch(new URL("/bank/manifest.json", url))).json();
  const ids = new Set();
  for (const f of m.files) (await (await env.ASSETS.fetch(new URL(`/bank/${f}`, url))).json()).questions.forEach(q => ids.add(q.id));
  return (bankIds = ids);
}

async function body(req, max) {
  const t = await req.text();
  if (t.length > max) fail(413, "Request too large");
  try { return JSON.parse(t); } catch { fail(400, "Invalid JSON"); }
}
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

function checkAttempt(a, ids) {
  const now = Date.now();
  const ok = a && typeof a === "object"
    && typeof a.id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(a.id)
    && int(a.date, Date.UTC(2024, 0, 1), now + DAY)
    && typeof a.title === "string" && a.title.length > 0 && a.title.length <= 120
    && ["exam", "practice"].includes(a.mode)
    && int(a.n, 1, 200) && int(a.c, 0, a.n) && int(a.scaled, 100, 1000)
    && typeof a.used === "number" && a.used >= 0 && a.used <= 36000
    && a.dom && typeof a.dom === "object" && Object.entries(a.dom).every(([d, v]) => /^[1-6]$/.test(d) && Array.isArray(v) && v.length === 2 && int(v[1], 0, 200) && int(v[0], 0, v[1]))
    && Array.isArray(a.missed) && a.missed.length <= 200 && a.missed.every(x => typeof x === "string" && x.length <= 64)
    && a.results && typeof a.results === "object" && Object.keys(a.results).length <= 200
    && Object.entries(a.results).every(([q, v]) => ids.has(q) && (v === 0 || v === 1));
  if (!ok) fail(400, `Invalid attempt ${typeof a?.id === "string" ? a.id.slice(0, 64) : ""}`.trim());
}

async function saveAttempts(req, env, url) {
  const u = await requireUser(req, env);
  const b = await body(req, 300000);
  if (!Array.isArray(b.attempts) || b.attempts.length > 20) fail(400, "Send 1 to 20 attempts");
  const ids = await getBankIds(env, url);
  b.attempts.forEach(a => checkAttempt(a, ids));
  // Two statements per attempt keeps us far under D1's per-invocation query limit.
  // Stats are only applied if the attempt is new, so retrying an upload never double-counts.
  const st = [];
  for (const a of b.attempts) {
    st.push(env.DB.prepare(`INSERT INTO qstats (user_id, qid, seen, correct, last_ok, last_at)
      SELECT ?1, key, 1, value, value, ?2 FROM json_each(?3)
      WHERE NOT EXISTS (SELECT 1 FROM attempts WHERE user_id = ?1 AND id = ?4)
      ON CONFLICT (user_id, qid) DO UPDATE SET
        seen = seen + 1, correct = correct + excluded.correct,
        last_ok = CASE WHEN excluded.last_at >= last_at THEN excluded.last_ok ELSE last_ok END,
        last_at = max(last_at, excluded.last_at)`).bind(u.id, a.date, JSON.stringify(a.results), a.id));
    st.push(env.DB.prepare("INSERT OR IGNORE INTO attempts (user_id, id, created, title, mode, n, c, scaled, used, dom, missed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(u.id, a.id, a.date, a.title, a.mode, a.n, a.c, a.scaled, Math.round(a.used), JSON.stringify(a.dom), JSON.stringify(a.missed)));
  }
  await env.DB.batch(st);
  return json({ ok: true, ids: b.attempts.map(a => a.id) });
}

async function report(req, env, url) {
  const u = await requireUser(req, env);
  const b = await body(req, 5000);
  const ids = await getBankIds(env, url);
  if (typeof b.qid !== "string" || !ids.has(b.qid)) fail(400, "Unknown question");
  if (!REASONS.includes(b.reason)) fail(400, "Unknown reason");
  if (typeof b.text !== "string" || b.text.length > 1000) fail(400, "Comment must be under 1000 characters");
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE user_id = ? AND created > ?").bind(u.id, Date.now() - DAY).first("n");
  if (n >= 50) fail(429, "Daily report limit reached. Thank you for all the feedback!");
  await env.DB.prepare("INSERT INTO reports (user_id, qid, reason, text, created) VALUES (?, ?, ?, ?, ?)").bind(u.id, b.qid, b.reason, b.text.trim(), Date.now()).run();
  return json({ ok: true });
}
