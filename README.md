# DOP-C02 mock exam

A free practice exam for AWS Certified DevOps Engineer – Professional. It runs on a Cloudflare Worker, with static assets for the app and the question bank, and D1 for signed-in users' progress. GitHub Actions validates and deploys it.

```
public/            landing page (index.html, landing.js), the app (practice.html, app.js), shared schema check (validate.js), security headers (_headers)
public/*.css       tokens.css + ds.css: copied unchanged from the DOP-C02 design system; styles.css: app-only layouts and pieces
public/fonts/      Geist and Geist Mono variable fonts (SIL OFL, from the geist npm package), self-hosted because the CSP allows only same-origin fonts
public/theme.js    sets data-theme (light/dark) from the OS setting, which tokens.css switches on
public/bank/       question bank: manifest.json lists every bank file
src/worker.js      /api/*: GitHub/Google sign-in, progress sync, question reports, delete-my-data
migrations/        D1 schema
scripts/           validate-bank.mjs (runs in CI)
```

Guests need no account: progress stays in their browser (IndexedDB). Signed-in users' attempts and per-question results sync to D1, so they follow them across devices. Results saved as a guest are uploaded at sign-in.

## Run locally

```bash
npm install
cp .dev.vars.example .dev.vars        # DEV_LOGIN=1 adds a local test account (localhost only)
npm run db:local                      # create the local D1 tables
npm run dev                           # http://localhost:8787
npm run smoke                         # in another terminal: end-to-end tests against it
```

## Styles

Colours, type, spacing and the shared components come from the DOP-C02 design system (a Claude artifact). `public/tokens.css`, `public/ds.css` and `public/fonts/` are its `tokens.css`, `components/bundle.css` and `fonts/`, copied byte for byte: change a value in the design system, then copy both files over again; don't edit them here. Page markup uses its classes (`btn`, `card`, `field`, `tbl`, `opt`, `qgrid`…, with `class="ds"` on `<body>`). Anything only this app needs goes in `styles.css`, written with the design-system tokens (`var(--brand)`, `var(--space-8)`).

## Add questions

1. Add `public/bank/<name>.json` (same schema as the in-app import) and list it in `public/bank/manifest.json`.
2. Run `npm run bank:index`. It checks the schema, that ids are unique across the whole bank, and that every file is listed, then updates `public/bank/ids.json`, the id index the server uses. (`npm run validate` runs the same checks without writing.)
3. Commit and push. CI runs the same check and won't deploy a broken bank.

Never change or reuse a question id once it's published: users' per-question stats are keyed by id. To remove a question, delete it and add its id to `"retired"` in the manifest, so that results saved in someone's browser can still sync.

## Pipeline

```
pull request ─► test ─────────────────────────────────────────────────────────────
push to main ─► test ─► staging (migrate, deploy, smoke) ─► [approve] ─► production (migrate, deploy, smoke)
```

- **test**: validates the bank, syntax-checks the code, starts the Worker locally against a fresh D1 database, and runs `scripts/smoke.mjs --auth`. That covers sign-in, sync, idempotent retries, input validation, reports and data deletion.
- **staging**: a separate Worker (`dop-c02-mock-staging`) with its own database. It gets migrations, then a deploy, then the public smoke tests against `STAGING_URL`.
- **production**: runs only after a required reviewer approves the `production` environment in GitHub. Migrations, deploy, and smoke tests against `PRODUCTION_URL`.
- Dependabot opens weekly PRs for npm and GitHub Actions updates. They go through the same tests.

Migrations run **before** the new code is live, so every schema change must still work with the code that's currently running (add columns or tables first, remove them in a later release).

### Smoke tests and bot protection

Cloudflare's bot protection on `devopsinfo.in` challenges requests from GitHub's datacenter runners. So after each deploy, the pipeline smoke-tests the Worker's `workers.dev` address instead, which is the same code and the same database, outside the zone. The custom domains keep their protection. If a smoke test reports a "Cloudflare security challenge", it was pointed at a protected hostname.

**Rollback:** `npx wrangler rollback` (add `--env staging` for staging) switches back to the previous Worker version instantly. It does not undo database migrations.

## First deployment (one time)

1. Log in to Cloudflare and create both databases. Put the printed ids into `wrangler.toml`:
   ```bash
   npx wrangler login
   npx wrangler d1 create dop-c02-mock
   npx wrangler d1 create dop-c02-mock-staging
   ```
2. In `wrangler.toml`, uncomment `routes` for production and staging and set your subdomains.
3. Create a Cloudflare API token (template "Edit Cloudflare Workers", plus D1 edit), limited to your account and zone.
4. In the GitHub repo:
   - secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
   - variables: `STAGING_URL`, `PRODUCTION_URL` (e.g. `https://dop-staging.example.com`)
   - environments: `staging`, plus `production` with yourself as a required reviewer
   - branch protection on `main`: require the `test` check to pass
5. Sign-in (optional; the site works for guests without it). Create the OAuth apps with your production domain in the callback:
   - GitHub (Settings → Developer settings → OAuth Apps): `https://dop.example.com/api/auth/callback/github`
   - Google (Cloud Console → Credentials → OAuth client, Web): `https://dop.example.com/api/auth/callback/google`, scopes `openid profile`. Publish the consent screen, because "Testing" mode only allows listed test users.

   Then store the secrets on the production Worker. **Never set `DEV_LOGIN` outside local development.**
   ```bash
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```
6. Push to `main`.

Recommended: add a Cloudflare rate-limiting rule (Security → WAF → Rate limiting rules) for `/api/*`, for example 60 requests per minute per IP.

## Operations

Read question reports:

```bash
npx wrangler d1 execute dop-c02-mock --remote --command "SELECT qid, reason, text, datetime(created/1000,'unixepoch') AS at FROM reports ORDER BY created DESC LIMIT 50"
```

Schema changes: add a new numbered file in `migrations/`. Never edit an applied one. CI applies new files before deploying.

## Free-tier limits (check Cloudflare's current pricing pages)

Static assets are served free without limit. The Worker only runs for `/api/*`. In D1, each finished exam writes about 1 row per question plus 1 row for the attempt. Loading progress reads about 1 row per question the user has answered.

---
Not affiliated with or endorsed by Amazon Web Services.
