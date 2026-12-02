## Summary

Explain what this PR changes and why.

- Component(s): (e.g. popup UI, background/service worker, content script, `@keetanetwork/wallet-core`)
- Type: (bug fix / feature / refactor / tests / docs / security)

## Details

- What is the user-facing impact?
- Any changes to extension permissions, manifest, or security posture?
- Any migrations or breaking changes for integrators?

## Validation

> Run these in the repository root unless otherwise noted.

- [ ] `bun run lint`
- [ ] `bun run build` (once, unless fixing build errors)
- [ ] `bun run test` or appropriate subset (`test:unit`, `test:integration`, `test:e2e`)
- [ ] `bun audit`
- [ ] Any relevant security suites (e.g. `bun run security:comprehensive`)

List command output summaries or attach logs for failures.

## Security Considerations

- Does this PR touch key management, signing, or secure storage?
- Does it introduce new network calls or change RPC endpoints?
- Does it modify origin allowlists or message passing boundaries?

If there are potential security implications, describe them and how they are mitigated.

## Checklist

- [ ] I have followed the guidelines in `CONTRIBUTING.md`
- [ ] I have not logged mnemonics, private keys, or other sensitive material
- [ ] I have added/updated tests where appropriate
- [ ] I have updated documentation where appropriate (README, docs, comments)
