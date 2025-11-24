# `@keetanetwork/wallet-core` Release & Publish Flow

This is the source of truth for cutting and publishing library releases from the monorepo.

## Pre-flight
- Confirm `packages/wallet-core/package.json` `version` is bumped (semver) and `license` matches the repo.
- Ensure exports remain correct: `main`, `module`, `types`, and `exports` all point at `./dist/index.js` and `./dist/index.d.ts`.
- Keep the published surface small: only ship built outputs. `package.json` already sets `"sideEffects": false` and the `files` list is inherited from the workspace; do not add source or tests to the tarball.
- Update `CHANGELOG.md` with the release entry.

## Validation
From repo root:
```bash
bun install --frozen-lockfile
bun run lint
bun run build            # once; rerun only if fixing build errors
bun run check:bundle
bun tests/validation/validate-manifest.js
bun run test:unit
bun run test:integration
bun run test:e2e
bun audit
bun run docs:wallet-core # generates Typedoc docs for API surface
```

## Publish steps
```bash
cd packages/wallet-core
bun run build                       # emits dist outputs
npm publish --access public         # use npm token with publish rights
```

Checklist before `npm publish`:
- [ ] Git working tree clean (only release commit).
- [ ] `CHANGELOG.md` updated and tagged version matches `package.json`.
- [ ] CI green on `main`.
- [ ] SBOM generated in security workflow (`sbom.cdx.json` artifact).
- [ ] No caret ranges in dependencies; lockfile pinned.

## Tagging
- After publish, create a git tag: `git tag wallet-core-vX.Y.Z && git push origin wallet-core-vX.Y.Z`.
- Include release notes in GitHub Releases pointing to `CHANGELOG.md`.

## What gets published
- `dist/index.js` / `dist/index.d.ts`
- `package.json` metadata
- No tests, docs, or source files.

## Rollback
- If a publish is bad, deprecate the version on npm with a short message and cut a fixed patch release.
