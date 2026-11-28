# Livefolio

A polished, responsive portfolio builder built with React and Vite, with a small
Node.js server for accounts and storage.

## Features

- Accounts with server-side password checks and secure session cookies
- An onboarding tour that opens automatically on a new account's first login.
  Replay it anytime with **Product tour** in the studio sidebar or the compass
  button in the studio header.
- Light and dark mode everywhere: on the landing page and login (remembered in
  the browser, defaulting to the system setting) and in the studio (saved with
  the account, so it follows you across devices)
- An icon inside every input field, with professional icons used throughout
  instead of emojis
- The current app version on the landing page, on the login and sign-up form,
  and at the bottom of the studio sidebar
- Updates show up right away: open pages notice a new server build and reload
  (or, in the studio, offer a one-click reload), and stale browser caches are
  cleared automatically
- Editable public profile and introduction
- Project cards with automatic website snapshots that skip bot-check pages and
  refresh themselves when the studio or portfolio page is opened
- Upload or replace a custom image for any project
- Active, inactive, and deprecated project states
- Shareable public portfolio URLs at `/p/your-name`
- A "Your public page" card on the studio's main Projects screen for the page
  title, public URL, publish switch, and theme. There are eight themes:
  Midnight, Paper, Ocean, Sky, Forest, Sand, Plum, and Rose.
- Responsive dashboard and public portfolio
- Portfolios saved on the server, so they work across devices and public links
  work for every visitor

## Run locally

Use the development server for day-to-day work, fixes, and checks. It is much
lighter on your machine than running Docker locally.

```bash
npm install
npm run dev
```

`npm run dev` serves the API too. Local accounts, portfolios, and images are
stored in `.data/` (ignored by Git; set `DATA_DIR` to use another folder).
Website snapshots use a locally installed Chrome, Chromium, or Edge (found
automatically, or set `CHROME_PATH`). Without one, snapshots are unavailable but
image uploads still work.

For a production build:

```bash
npm run build
PORT=8080 npm start   # serves dist/ and the API on http://localhost:8080
```

The server listens on port `80` when `PORT` isn't set.

## System structure

```mermaid
flowchart LR
  subgraph Client["Browser"]
    UI["React app<br/>src/main.jsx"]
    LS[("localStorage<br/>appearance")]
  end

  subgraph Edge["Docker network: tunnel_net (external)"]
    Tunnel["Tunnel / reverse proxy<br/>(not part of this repo)"]
  end

  subgraph Container["livefolio container (port 80, no host ports)"]
    App["server/app.js<br/>static files, cache headers,<br/>security headers, CSP"]
    API["server/api.js<br/>auth, portfolios, images,<br/>snapshots, version"]
    Store["server/store.js<br/>atomic JSON store"]
    Snap["server/snapshot.js<br/>Chromium + bot-check detection"]
    Proxy["server/egress-proxy.js<br/>+ server/network.js<br/>public-only egress"]
    Dist[("dist/<br/>index.html, assets/,<br/>version.json")]
  end

  Data[("Volume livefolio-data<br/>/data/db.json<br/>/data/images/")]
  Web["Public websites"]

  UI <--> LS
  UI -- "HTTPS" --> Tunnel -- "HTTP :80" --> App
  App -- "/api/*" --> API
  App --> Dist
  API --> Store --> Data
  API --> Snap --> Proxy --> Web
```

| Component | Responsibility |
| --- | --- |
| `src/main.jsx` | Landing page, login/sign-up, studio, onboarding tour, public portfolio, appearance, version watcher |
| `src/styles.css` | All styles, including the light and dark themes |
| `server/index.js` | Process entry point: reads `PORT`, `DATA_DIR`, `DIST_DIR`, starts the server, shuts Chromium down cleanly |
| `server/app.js` | HTTP server: `/health`, `/api/*`, static files, no-store HTML, immutable assets, CSP and security headers, build cookie |
| `server/api.js` | JSON API: accounts and sessions, portfolio saves, image uploads, snapshots, public portfolios, `/api/version` |
| `server/store.js` | Small JSON database with serialized, atomic writes, plus the image folder |
| `server/snapshot.js` | Opens project URLs in Chromium, rejects bot-check pages and blank captures |
| `server/egress-proxy.js`, `server/network.js` | Forward proxy and DNS guard so the snapshot browser only reaches public addresses |
| `vite.config.js` | Build, version stamping, `dist/version.json`, and the same API during `npm run dev` |
| `tests/` | Automated tests and the Markdown test reporter |

### API routes

| Method and path | Purpose | Auth |
| --- | --- | --- |
| `GET /api/auth/session` | Current user and portfolio data | Optional |
| `POST /api/auth/signup` | Create an account and start a session | No |
| `POST /api/auth/login` | Start a session | No |
| `POST /api/auth/logout` | End the session | Session |
| `PUT /api/portfolio` | Save the portfolio (profile, projects, theme, appearance, tour state) | Session |
| `POST /api/snapshots` | Capture a website snapshot | Session |
| `POST /api/images` | Upload a project image | Session |
| `GET, POST /api/portfolio/snapshots` | Start and poll background snapshot refreshes | Session |
| `GET /api/images/:id.:ext` | Serve a stored image | No |
| `GET /api/portfolios/:slug` | Published portfolio for visitors | No |
| `GET /api/version` | Deployed build version | No |
| `GET /health` | Container health check | No |

## Feature workflows

### Sign up, log in, and sessions

```mermaid
sequenceDiagram
  actor User
  participant UI as React app
  participant API as server/api.js
  participant Store as store.js (db.json)
  User->>UI: Fill in name, email, password
  UI->>API: POST /api/auth/signup (JSON, same origin)
  API->>API: Validate, rate limit, scrypt hash
  API->>Store: Save user (tourCompleted = false) and session hash
  API-->>UI: 201 + HttpOnly SameSite=Lax cookie
  UI->>UI: Open /studio
  Note over UI,API: Later visits
  UI->>API: GET /api/auth/session (cookie)
  API-->>UI: User and portfolio data, or user = null
  User->>UI: Log out
  UI->>API: POST /api/auth/logout
  API->>Store: Delete session
```

### Onboarding tour

```mermaid
flowchart TD
  A[Studio opens] --> B{data.tourCompleted === false?}
  B -- "Yes (new account)" --> C[Show tour step 1: Welcome]
  B -- "No, or older account" --> D[Studio as usual]
  C --> E[Spotlight each area:<br/>Add project, Public page, Share link,<br/>Profile, Light/dark, See it live, Replay]
  E -- "Next / Back / arrow keys" --> E
  E -- "Finish, Skip, Close, or Esc" --> F[PUT /api/portfolio<br/>tourCompleted = true]
  F --> D
  D -- "Product tour button<br/>(sidebar or header compass)" --> C
```

Accounts created before the tour existed are treated as already toured, so
existing users aren't interrupted. They can still open it from **Product tour**.

### Light and dark mode

```mermaid
flowchart TD
  S[First visit] --> P{Saved choice in localStorage?}
  P -- No --> Q[Use the system setting]
  P -- Yes --> R[Use the saved choice]
  Q & R --> L[Landing page and login]
  L -- "Sun/moon button" --> T[Save to localStorage]
  L -- "Sun/moon button while signed in" --> W
  L -- "Sign up" --> U[Account starts with the same appearance]
  U --> V[Studio uses data.studioDark]
  V -- "Sun/moon button" --> W[PUT /api/portfolio studioDark]
  W --> T
```

### Adding a project and capturing a snapshot

```mermaid
sequenceDiagram
  actor Owner
  participant UI as Project editor
  participant API as server/api.js
  participant Snap as snapshot.js
  participant Proxy as egress proxy
  participant Site as Public website
  Owner->>UI: Type project URL
  UI->>API: POST /api/snapshots { url }
  API->>Snap: captureSnapshot(url)
  Snap->>Snap: assertPublicUrl (scheme, port, private IPs)
  Snap->>Proxy: Chromium loads the page through the proxy
  Proxy->>Site: Only public addresses allowed
  Site-->>Snap: Rendered page
  Snap->>Snap: Bot-check and blank-image checks
  alt Clean page
    Snap-->>API: PNG
    API-->>UI: { status: "ok", image }
  else Bot check, blank, or unreachable
    API-->>UI: { status, message }
    UI-->>Owner: Explain why and offer Upload image or image URL
  end
  Owner->>UI: Save
  UI->>API: PUT /api/portfolio
```

### Uploading an image

```mermaid
sequenceDiagram
  actor Owner
  participant UI as Project editor
  participant API as server/api.js
  participant Store as /data/images
  Owner->>UI: Choose PNG, JPEG, WebP, or GIF (5 MB max)
  UI->>UI: Resize and re-encode (strips location metadata)
  UI->>API: POST /api/images (raw image body)
  API->>API: Check magic bytes and rate limit
  API->>Store: Write file atomically
  API-->>UI: /api/images/id.ext
```

### Background snapshot refresh

```mermaid
sequenceDiagram
  participant UI as Studio or public page
  participant API as server/api.js
  participant Snap as snapshot.js
  UI->>API: POST /api/portfolio/snapshots (studio) or GET /api/portfolios/:slug
  API->>API: Queue projects not refreshed in the last 10 minutes
  API-->>UI: Current images + list of refreshing projects
  loop Every few seconds while refreshing
    UI->>API: GET /api/portfolio/snapshots
    API-->>UI: Updated images
  end
  API->>Snap: Capture one project at a time
  Snap-->>API: New image, or keep the last good one on failure
```

### Publishing and viewing a portfolio

```mermaid
sequenceDiagram
  actor Owner
  actor Visitor
  participant UI as React app
  participant API as server/api.js
  Owner->>UI: Set page title, public URL, theme, flip Publish
  UI->>API: PUT /api/portfolio
  Visitor->>UI: Open /p/slug
  UI->>API: GET /api/portfolios/slug
  alt Published
    API-->>UI: Public data (inactive projects removed)
  else Draft or unknown
    API-->>UI: 404
  end
```

### Updates and caching

```mermaid
sequenceDiagram
  participant Browser
  participant App as server/app.js
  participant Dist as dist/version.json
  Browser->>App: GET / (any page)
  App->>Dist: Read current version (re-read when the file changes)
  App-->>Browser: index.html with Cache-Control no-store,<br/>Set-Cookie livefolio_build=version
  Note over Browser,App: If the cookie names an older build,<br/>the response also sends Clear-Site-Data "cache"
  Browser->>App: GET /assets/index-HASH.js
  App-->>Browser: Cached for a year (new builds use new file names)
  loop Every minute, on focus, and when the tab becomes visible
    Browser->>App: GET /api/version (no-store)
    alt Version changed
      Browser->>Browser: Landing or portfolio page reloads itself (once per build)
      Browser->>Browser: Studio or open login form shows "Reload now"
    end
  end
```

### Build, test, and deploy

```mermaid
flowchart LR
  Dev[git push to master] --> T["CI job: test<br/>npm ci, npm audit,<br/>npm test (all suites + browser)"]
  T -- pass --> P["CI job: publish<br/>image to GHCR"]
  T -- fail --> X[Stop: nothing is published]
  Server[Server checkout] --> B["docker compose up -d --build<br/>(builds locally, pull_policy: build)"]
  B --> N["livefolio on tunnel_net, port 80"]
```

## Accounts and data

- Passwords are hashed with scrypt; plain-text passwords are never stored.
- Logging in sets an `HttpOnly`, `SameSite=Lax` session cookie (`Secure` behind
  HTTPS). Sessions last 30 days and end on logout.
- Wrong credentials always get the same `Incorrect email or password.` message,
  and repeated failures are rate limited.
- Only the owner can change a portfolio. Visitors can see it only once it is
  published, and inactive projects stay hidden.
- Everything is stored in `DATA_DIR` (`/data` in Docker, kept in the
  `livefolio-data` volume so it survives redeploys): `db.json` plus project
  images in `images/`. Back it up with:

  ```bash
  docker cp livefolio:/data ./livefolio-backup
  ```

- New fields are added in a backward-compatible way. For example, the
  onboarding tour flag (`tourCompleted`) only exists on new accounts; older data
  without it keeps working and is treated as "tour already seen".

## Project images and snapshots

When you add a project URL, the server opens the page in Chromium, checks it,
and stores a screenshot on the server. In Docker, Chromium runs as a regular
windowed browser on a virtual display (Xvfb). That passes far more automatic bot
checks, such as Cloudflare's "Performing security verification", than headless
mode. If Xvfb isn't available, it falls back to headless. Before keeping a
snapshot, it makes sure the page isn't a bot check:

- **Skipped pages:** interstitials and overlays from Cloudflare, DataDome,
  PerimeterX, Imperva, AWS WAF, DDoS-Guard, hCaptcha, and reCAPTCHA. Pages that
  return 401, 403, or 429 and screenshots that come back blank are skipped too.
- **Same render:** the check and the screenshot come from the same page load.
  A second check right after the screenshot discards it if a challenge pops up
  mid-capture.
- **Self-clearing checks:** a "Just a moment…" check that clears on its own
  gets up to 20 seconds to finish, and then the real page is captured.

Snapshots stay current on their own. Opening the studio, returning to its tab,
or opening a public portfolio page refreshes them in the background. You see
the current image right away, and the new one appears as soon as it's ready;
the studio shows a small "Updating" badge while that happens. Each project is
re-captured at most once every 10 minutes, so page views can't keep the server
busy (set `SNAPSHOT_REFRESH_MINUTES` in `.env` to change this). If a refresh is
blocked or the site is down, the last good snapshot stays. Uploaded images and
image URLs are never replaced.

When a snapshot is skipped, the editor explains why. You can upload your own
image (PNG, JPEG, WebP, or GIF, up to 5 MB) or paste an image URL. Use
**Replace image** or **Use snapshot** to change it later. Uploaded photos are
resized and re-encoded in the browser, which also strips location metadata.
Projects without an image show a tidy placeholder with the site's domain.

If a site still shows an interactive challenge (for example "Press & Hold" or
a checkbox), Livefolio doesn't try to solve it. If it's your own site, the most
reliable fix is to let Livefolio through. In Cloudflare, add a WAF custom rule
that skips the challenge for your Livefolio server's IP address, then press
**Retake**.

Snapshots made before this checker existed came from a third-party service and
were never checked, so some of them show a bot-check page. They're never
displayed. The server re-captures them automatically shortly after it starts,
and opening such a project in the editor re-captures it right away. Any that
are still blocked show the placeholder instead.

The snapshot browser only reaches public websites. All of its traffic goes
through a built-in proxy that refuses private, loopback, link-local, and cloud
metadata addresses, including after redirects. Unused images are cleaned up a
few hours after they're replaced.

## Versioning and updates

The app shows its version in the landing page footer, at the bottom of the
login and sign-up form, and at the bottom of the studio sidebar, e.g.
`v2026.10.04-b6e22f7`. Hover over it to see the exact build time.

The version is generated automatically on every build. You never need to edit
it by hand:

- `YYYY.MM.DD` is the date of the latest Git commit (in the committer's timezone)
- the suffix is the short commit hash, so several updates on the same day stay distinct
- builds with uncommitted changes use today's date and add `-dirty`
- set `APP_VERSION` to override it. The GitHub Actions workflow does this
  automatically and also tags each published image with the version.

Each build also writes `dist/version.json`, which the server reports at
`/api/version`. To make sure people always get the latest build:

- `index.html` (and every client-side route) is sent with
  `Cache-Control: no-store`, so browsers and proxies never keep an old copy.
- JavaScript and CSS files have content hashes in their names and are cached
  for a year. A new build always has new names, so nothing stale is reused.
- The HTML response sets a small `livefolio_build` cookie. When a browser that
  last saw an older build comes back, the server also sends
  `Clear-Site-Data: "cache"` once to drop anything left in its HTTP cache.
  Session cookies are not touched, so nobody is logged out.
- Open tabs check `/api/version` every minute, when the window gets focus, and
  when the tab becomes visible. The landing page and public portfolios reload
  themselves (at most once per new build, so they can never get stuck in a
  reload loop); the studio, and the login form while it's open, show a
  **Reload now** banner instead so nothing you've typed is lost.

When you run `docker compose up --build` yourself, the build cannot see `.git`.
It falls back to `YYYY.MM.DD-local` unless you pass the version in:

```bash
APP_VERSION="$(git log -1 --format=%cd --date=format:%Y.%m.%d)-$(git rev-parse --short=7 HEAD)" docker compose up -d --build
```

## Docker Compose

The app is built from local source. `pull_policy: build` makes Compose build
the image instead of trying to pull a `livefolio` image from a registry, so there
are no missing-image errors. There is no auto-updater service or script.

The service joins an existing external Docker network named `tunnel_net` and
does not publish any ports on the host. Inside the network it listens on port
`80`, so a tunnel or reverse proxy on the same network reaches it at
`http://livefolio:80`.

Create the network once (skip this if your tunnel stack already created it):

```bash
docker network create tunnel_net
```

Then build and start the app:

```bash
docker compose up -d --build
```

To deploy an update, pull the new code and run the same command again.

The container uses a multi-stage build. A Node.js server serves the production
bundle and the `/api` routes as the non-root `node` user. The runtime image
includes Chromium and fonts for snapshots, which run with `--no-sandbox` because
containers can't create Chromium's sandbox; the container itself is the
isolation boundary. Client-side routes such as `/p/maya-chen` are routed back to
the app, and Docker checks `/health` to confirm the service is healthy.

Copy `.env.example` to `.env` to change `SNAPSHOT_REFRESH_MINUTES`.

## Testing

Run the whole suite (it builds the app first, because the browser tests use the
production bundle):

```bash
npm test
```

| Command | What it does |
| --- | --- |
| `npm test` | Production build, then every test suite including the browser tests |
| `npm run test:run` | All suites against the existing `dist/` build |
| `npm run test:security` | `npm audit` for production dependencies plus the security suite |

Every run writes a Markdown report to
[`test-reports/test-report.md`](test-reports/test-report.md) and adds a line to
[`test-reports/history.md`](test-reports/history.md). The browser tests save
screenshots of the finished UI to `test-reports/screenshots/`. Run the tests
whenever a feature is added or removed, and commit the updated report with the
change.

The browser tests use a locally installed Chrome, Chromium, or Edge (or
`CHROME_PATH`). Without one, or without a build, they are skipped and the report
says why.

Security testing runs before every deployment: the CI `test` job runs
`npm audit` and the full suite, and the `publish` job only starts if it passes.

### Test summary

Latest full run: 68 tests, 68 passed, 0 failed, 0 skipped, including
`npm audit` with no high or critical vulnerabilities. (The audit test skips
itself only when the advisory service can't be reached; CI also runs
`npm audit` as a required step.) See
[`test-reports/test-report.md`](test-reports/test-report.md) for every test.

| Suite | File | Covers | Tests |
| --- | --- | --- | ---: |
| Features and API | `tests/api.test.js` | Accounts, onboarding tour state, appearance, portfolios, publishing, backward compatibility, version endpoint | 13 |
| Security | `tests/security.test.js` | Password hashing, cookie flags, generic login errors, rate limiting, session revocation, CSRF and content-type checks, image ownership, upload validation, body limits, unsafe URLs, CSP and security headers, HSTS, path traversal, error leakage, SSRF guard, bot-check detection, dependency audit | 22 |
| Caching and updates | `tests/static.test.js` | No-store HTML, immutable assets, uncached `version.json`, real 404s for old assets, build cookie, one-time cache clearing, hot version reload, health check | 9 |
| Docker and deployment | `tests/deployment.test.js` | `docker-compose.yml` name, local build, `tunnel_net` external network, no host ports, port 80, no auto-updater, non-root user | 10 |
| UI source rules | `tests/ui-source.test.js` | No emojis in app, server, or docs; every text field has an icon | 2 |
| UI end-to-end | `tests/e2e.test.js` | Version on landing, login, and studio; light/dark switching (signed out and signed in); icons in every visible field; tour on first login, remembered, and replayable; update banner; at most one automatic reload per build and none while the login form is open; no CSP violations | 12 |
