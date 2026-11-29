# @khgopay/admin — KH GoPay administration dashboard

Next.js (App Router) dashboard for operators. It talks to **exactly one** KH GoPay API
(= one environment = one database). To look at another environment, run another instance
with a different `API_BASE_URL`. The environment shown in the coloured banner comes from
the API (`GET /admin/v1/me`), never from dashboard configuration.

## Run

```bash
# from the repo root; the API must be running (default http://localhost:4000)
cp apps/admin/.env.example apps/admin/.env.local   # optional, only to change API_BASE_URL
npm run dev -w @khgopay/admin                      # http://localhost:3000
# production build
npm run build -w @khgopay/admin && npm run start -w @khgopay/admin
```

Demo sign-in: `admin@khgopay.local` / `ChangeMe-Demo-2026`.

## Checks

```bash
npm run typecheck -w @khgopay/admin
npm test -w @khgopay/admin          # vitest: formatting, role gating, proxy allow-list
npm run e2e -w @khgopay/admin       # Playwright script; needs the API and the admin server running
```

The e2e script (`e2e/admin.e2e.mjs`) uses a globally installed Playwright (not a dependency),
is read-only, and writes screenshots to `e2e/screenshots/`. Override the target with
`ADMIN_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.

## Security model

- The admin token never reaches browser JavaScript. `POST /api/auth/login` exchanges the
  credentials with the API and stores the token in an `httpOnly`, `SameSite=Strict` cookie
  (`Secure` in production). `POST /api/auth/logout` revokes the session and clears it.
- The browser calls `/api/proxy/<path>`, which forwards to `${API_BASE_URL}/admin/v1/<path>`
  with the Bearer token. Only an explicit allow-list of method + path pairs is forwarded
  (`src/lib/proxy-path.ts`); state-changing requests from another origin are refused.
- A 401 from the API clears the cookie and returns the operator to `/login`.
- There is no UI (and no proxied route) that edits ledger entries, payment amounts or a
  payment status. The only payment actions are **Status inquiry** and **Refund**
  (admin, typed reason + confirmation). Buttons are disabled for roles that lack permission
  (`src/lib/roles.ts`); the API is the enforcement point.
- Money is always integer minor units, formatted with `formatMoney` from `@khgopay/core`.
