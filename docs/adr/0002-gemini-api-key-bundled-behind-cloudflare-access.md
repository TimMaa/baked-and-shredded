# Gemini API key stays in the bundle, protected by Cloudflare Access

The Gemini API key comes from `VITE_GEMINI_API_KEY`, which Vite inlines into the client bundle. That is acceptable only because the whole site (the production domain and every `*.pages.dev` deployment URL) is behind Cloudflare Access, so nobody but the user can load the bundle.

We considered two alternatives:
- **Entering the key in Settings** (stored in `localStorage`). We built it, then reverted it once we confirmed Access covers every hostname. It added a setup step on every device and protected against nothing Access doesn't already cover.
- **A Cloudflare Pages Function holding the key as a secret.** Rejected: it adds server-side code to a static, offline-first app.

Hardening, done once in Google Cloud: restrict the key to the Generative Language API and keep billing off on that project, so a leaked key can only use up free quota.

**Revisit this decision** if Access is ever removed or loosened, or if anyone besides the user gets access. At that point, move the key out of the bundle (the Settings approach above).
