# Baked & Shredded

A personal workout tracker PWA: plan workouts, run them as live sessions, track recovery and progress, with Gemini-assisted coaching. Client-side only (IndexedDB), hosted on Cloudflare Pages behind Cloudflare Access.

Development notes for agents and humans are in [CLAUDE.md](CLAUDE.md), the domain glossary is in [CONTEXT.md](CONTEXT.md), and decisions are in [docs/adr/](docs/adr/).

## Releasing

Baked & Shredded is an app, not a library, so the version numbers mean:

- **Minor** (1.1.0 → 1.2.0): a release with anything new. Usually one per finished issue or feature.
- **Patch** (1.1.0 → 1.1.1): fixes only.
- **Major** (→ 2.0.0): a change that breaks existing data or needs action from the user, e.g. older backups no longer import.
- Changes that don't reach the app (docs, ADRs, process) get no version. They ship with the next release.

How to cut a release:

1. While working, add user-facing changes under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) (Added / Changed / Fixed, written for the user, not as commit messages).
2. Rename that heading to `## [X.Y.Z] - YYYY-MM-DD`, add a new empty `## [Unreleased]` above it, update the compare links at the bottom, and commit this together with the work.
3. `npm version minor -m "Release %s"` (or `patch` / `major`). This makes a separate commit that only bumps `package.json` / `package-lock.json`, and creates the annotated tag `vX.Y.Z`.
4. `git push --follow-tags`. Pushing to `main` deploys to production through Cloudflare Pages. The version-bump commit needs no Co-Authored-By trailer.
5. "Closes #N" in the feature commit closes the issue on push, so post the closing comment with `gh issue comment`. `gh issue close --comment` on an already-closed issue drops the comment.

There are no GitHub Releases: CHANGELOG.md and its compare links are the release notes. Settings shows the running version and build time.
