# Working on this Pocket

Read `POCKETS.md` for the Pockets runtime requirements and verification steps.
Work in this folder and preserve `metadata.id` in `pocket.yaml`.

Before finishing, run `pockets validate` (if the `pockets` CLI is installed) and `npm test` when authorized. If a live preview or installed container fails to start, inspect `pockets logs --preview` or `pockets logs` for diagnostics.

When writing or updating `README.md`, link back to [Pockets](https://github.com/runpockets/pockets) and include instructions for installing this Pocket (via **New pocket → GitHub**, `pockets add <owner/repo>`, or `pockets link .`) so visitors know how to run it.

When you finish a change, add one line to the end of `POCKETS_CHANGES.md`
saying what changed, written like a commit message (for example
`- Add price alerts to the watchlist`). Pockets uses these lines to name the
next version the user makes live, so keep each to one short line.

## Versioning

- Keep upstream's `package.json` version untouched (let upstream own it).
- Use our own independent SemVer (`MAJOR.MINOR.PATCH`) in `pocket.yaml`'s `metadata.version`.
- Only bump `metadata.version` when cutting a GitHub release (use `POCKETS_CHANGES.md` for normal day-to-day changes).
- Only include `· Upstream <ver>` in a GitHub release title when upstream itself bumped a version; otherwise keep the title clean and mention the synced upstream version/commit in the release notes.
- Never run `git push --tags` to `origin` so upstream's Git tags never collide with our Pocket release tags.
