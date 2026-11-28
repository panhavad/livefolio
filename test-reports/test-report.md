# Livefolio test report

- **Result:** PASSED
- **Date:** 2026-11-28T15:38:19.302Z
- **Commit:** `757d097` (with uncommitted changes)
- **Node.js:** v26.13.0 on win32
- **Duration:** 43.7 s

## Summary

| Category | Passed | Failed | Skipped | Total |
| --- | ---: | ---: | ---: | ---: |
| Features and API | 13 | 0 | 0 | 13 |
| Docker and deployment | 10 | 0 | 0 | 10 |
| UI end-to-end (browser) | 12 | 0 | 0 | 12 |
| Security | 22 | 0 | 0 | 22 |
| Caching and updates | 9 | 0 | 0 | 9 |
| UI source rules | 2 | 0 | 0 | 2 |
| **All** | **68** | **0** | **0** | **68** |

## Details

### Features and API (`tests/api.test.js`)

| Group | Test | Result | Time |
| --- | --- | --- | ---: |
| Accounts | sign up creates a session and a draft portfolio | Pass | 431 ms |
| Accounts | duplicate email is rejected | Pass | 350 ms |
| Accounts | login, logout and session lifecycle | Pass | 617 ms |
| Onboarding tour | new accounts start with the tour pending | Pass | 248 ms |
| Onboarding tour | finishing the tour is saved on the account | Pass | 298 ms |
| Onboarding tour | data saved before the tour existed is treated as already toured (backward compatible) | Pass | 264 ms |
| Appearance | sign up keeps the dark/light choice made before the account existed | Pass | 486 ms |
| Appearance | the studio appearance can be switched and is saved | Pass | 261 ms |
| Portfolios | projects are saved and shown on the published public page | Pass | 249 ms |
| Portfolios | unpublished portfolios are not public | Pass | 221 ms |
| Portfolios | public URLs must be unique | Pass | 395 ms |
| Portfolios | existing db.json without newer fields still loads (backward compatible) | Pass | 219 ms |
| Version | /api/version reports the deployed build | Pass | 27 ms |

### Docker and deployment (`tests/deployment.test.js`)

| Group | Test | Result | Time |
| --- | --- | --- | ---: |
| Deployment: docker-compose.yml | is named docker-compose.yml (no other compose file) | Pass | 4 ms |
| Deployment: docker-compose.yml | builds the app locally instead of pulling an application image | Pass | 1 ms |
| Deployment: docker-compose.yml | joins the external tunnel_net network | Pass | 1 ms |
| Deployment: docker-compose.yml | does not publish any host ports | Pass | 1 ms |
| Deployment: docker-compose.yml | listens on port 80 inside the container | Pass | 1 ms |
| Deployment: docker-compose.yml | has no auto-updater service | Pass | 1 ms |
| Deployment: Dockerfile | defaults to port 80 | Pass | 2 ms |
| Deployment: Dockerfile | contains no auto-update scripts | Pass | 1 ms |
| Deployment: Dockerfile | runs as a non-root user | Pass | 1 ms |
| Deployment: server | listens on port 80 by default | Pass | 17 ms |

### UI end-to-end (browser) (`tests/e2e.test.js`)

| Group | Test | Result | Time |
| --- | --- | --- | ---: |
| UI end-to-end (production build in a real browser) | landing page shows the app version and contains no emojis | Pass | 1598 ms |
| UI end-to-end (production build in a real browser) | light/dark mode can be switched and is remembered | Pass | 611 ms |
| UI end-to-end (production build in a real browser) | login page shows the app version and an icon in every field | Pass | 506 ms |
| UI end-to-end (production build in a real browser) | new accounts get the onboarding tour on first login | Pass | 2066 ms |
| UI end-to-end (production build in a real browser) | finishing the tour is remembered across reloads | Pass | 1902 ms |
| UI end-to-end (production build in a real browser) | the tour can be revisited anytime | Pass | 372 ms |
| UI end-to-end (production build in a real browser) | studio shows the version and every field has an icon | Pass | 1193 ms |
| UI end-to-end (production build in a real browser) | studio can switch to light mode | Pass | 503 ms |
| UI end-to-end (production build in a real browser) | an open studio offers a reload as soon as the server is updated | Pass | 5757 ms |
| UI end-to-end (production build in a real browser) | the landing page theme toggle is saved to the account when signed in | Pass | 645 ms |
| UI end-to-end (production build in a real browser) | pages reload onto a new build at most once, and never while the login form is open | Pass | 3617 ms |
| UI end-to-end (production build in a real browser) | the production build runs under the Content-Security-Policy without violations | Pass | 1 ms |

### Security (`tests/security.test.js`)

| Group | Test | Result | Time |
| --- | --- | --- | ---: |
| Security: authentication | passwords are stored as scrypt hashes, never in plain text | Pass | 433 ms |
| Security: authentication | session cookie is HttpOnly and SameSite=Lax | Pass | 362 ms |
| Security: authentication | session cookie is Secure behind HTTPS | Pass | 337 ms |
| Security: authentication | wrong credentials give one generic message for known and unknown emails | Pass | 1038 ms |
| Security: authentication | repeated failed logins are rate limited | Pass | 2210 ms |
| Security: authentication | short passwords are rejected | Pass | 19 ms |
| Security: authentication | logging out invalidates the session on the server | Pass | 259 ms |
| Security: authorization and request forgery | saving a portfolio requires a session | Pass | 32 ms |
| Security: authorization and request forgery | cross-site requests are blocked | Pass | 244 ms |
| Security: authorization and request forgery | form-encoded (non-JSON) mutations are refused | Pass | 7 ms |
| Security: authorization and request forgery | users cannot reference another user's stored images | Pass | 210 ms |
| Security: authorization and request forgery | uploads that are not real images are rejected | Pass | 233 ms |
| Security: authorization and request forgery | oversized request bodies are rejected | Pass | 238 ms |
| Security: authorization and request forgery | javascript: URLs are not accepted as project links | Pass | 264 ms |
| Security: HTTP hardening | HTML responses carry a strict Content-Security-Policy and framing protection | Pass | 29 ms |
| Security: HTTP hardening | HSTS is sent behind HTTPS | Pass | 23 ms |
| Security: HTTP hardening | path traversal cannot read files outside the bundle | Pass | 26 ms |
| Security: HTTP hardening | API errors never leak stack traces | Pass | 7 ms |
| Security: server-side request forgery guard | private, loopback and cloud metadata addresses are treated as private | Pass | 27 ms |
| Security: server-side request forgery guard | snapshots refuse internal targets and odd schemes | Pass | 3 ms |
| Security: server-side request forgery guard | bot-check interstitials are recognised | Pass | 4 ms |
| Security: dependencies | no high or critical vulnerabilities in production dependencies (npm audit) | Pass | 27082 ms |

### Caching and updates (`tests/static.test.js`)

| Group | Test | Result | Time |
| --- | --- | --- | ---: |
| Cache: updates reach users immediately | the HTML shell is never cached | Pass | 177 ms |
| Cache: updates reach users immediately | client-side routes also get the uncached shell | Pass | 99 ms |
| Cache: updates reach users immediately | hashed assets are cached forever (their names change on every build) | Pass | 16 ms |
| Cache: updates reach users immediately | version.json is never cached | Pass | 41 ms |
| Cache: updates reach users immediately | a missing old asset is a real 404, not the HTML shell | Pass | 21 ms |
| Cache: updates reach users immediately | the HTML shell records the build in a cookie | Pass | 22 ms |
| Cache: updates reach users immediately | a browser that last saw an older build has its HTTP cache cleared once | Pass | 145 ms |
| Cache: updates reach users immediately | a new build on disk is picked up without restarting the server | Pass | 120 ms |
| Cache: updates reach users immediately | /health responds for container health checks | Pass | 12 ms |

### UI source rules (`tests/ui-source.test.js`)

| Group | Test | Result | Time |
| --- | --- | --- | ---: |
| UI source | no emojis in the app, server messages, or docs | Pass | 80 ms |
| UI source | every text field in the app is wrapped with an icon | Pass | 7 ms |

## Screenshots from the end-to-end run

![01-landing-light](screenshots/01-landing-light.png)

![02-landing-dark](screenshots/02-landing-dark.png)

![03-login-dark](screenshots/03-login-dark.png)

![04-onboarding-tour](screenshots/04-onboarding-tour.png)

![05-studio-editor-dark](screenshots/05-studio-editor-dark.png)

![06-studio-light](screenshots/06-studio-light.png)

![07-update-available](screenshots/07-update-available.png)
