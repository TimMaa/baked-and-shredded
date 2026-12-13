# New service worker versions activate immediately; code splitting would break this

The installed app used to find updates only from an `updatefound` event during the current page's life, and asked the waiting worker to activate with a `SKIP_WAITING` message. A version that finished installing on an earlier visit sat in `reg.waiting` unnoticed, and the message handshake did nothing on Android (planty found the same).

Now `src/sw/service-worker.ts` calls `skipWaiting()` on install. The page offers "New version ready" with a plain reload when either:
- a new worker takes it over (`controllerchange`), or
- on startup, the page's own bundle is no longer in the precache. That covers a worker that took over during the navigation, before any page code ran.

`reg.update()` runs on open and hourly. If that check fails while online, the Cloudflare Access session has most likely expired: the service worker script redirects to the login, and browsers refuse redirects for it. The page then offers "Sign in", which navigates to `/?reauth=1`. The service worker serves every app route from the precache (so reloads work offline), except `/cdn-cgi/` and any URL with `reauth=`, which must reach Access.

Why:
- An installed PWA is often never fully closed. Without this, a deploy could go unnoticed for days, or forever once the Access session expires.
- It needs no handshake between page and worker, so there's nothing to get out of sync.

Trade-offs:
- An open old page keeps running against the new precache. That's safe only because there's no code splitting: the old page already holds all its JavaScript. If lazy-loaded chunks are ever added, an old page could request a chunk the new precache dropped. Revisit this then, for example by waiting for the reload before activating.
- Any failed update check while online (flaky Wi-Fi, a captive portal) also shows "Sign in". The action is harmless.
