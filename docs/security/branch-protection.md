# Branch Protection & Repository Security

This document describes the security controls for the Keythings Wallet repository.

## Branch Protection Rules

The `main` branch should have the following protections enabled:

### Required Status Checks
- **CI / Quality and Tests** must pass before merging
- Status checks must be up-to-date with the base branch

### Required Reviews
- At least **1 approving review** required
- Dismiss stale reviews when new commits are pushed
- Require review from CODEOWNERS for protected files

### Additional Protections
- **Require signed commits** (recommended for maintainers)
- **Do not allow bypassing** the above settings
- **Restrict force pushes** to the `main` branch
- **Restrict deletions** of the `main` branch

## CODEOWNERS

The `.github/CODEOWNERS` file enforces mandatory review for security-critical files.

| Category | Files | Rationale |
|----------|-------|-----------|
| CI/CD | `.github/workflows/*` | Prevent workflow injection attacks |
| Linting | `config/eslint.config.mjs`, `tsconfig*.json` | Maintain code quality standards |
| Tests | `config/vitest.config.ts`, `config/playwright.config.ts`, `tests/setup/`, `tests/security/` | Prevent test weakening |
| Build | `config/vite.config.ts`, `tailwind.config.cjs` | Prevent supply chain attacks |
| Dependencies | `package.json`, `*.lock` | Prevent dependency confusion |
| Security | `SECURITY.md`, `docs/security/` | Protect security documentation |
| Core Security Code | `apps/extension/src/background/session-controller.ts`, `apps/extension/src/background/security-events.ts`, `packages/wallet-core/` | Protect sensitive operations |

## Setting Up Branch Protection

Repository admins can configure branch protection via:

### GitHub CLI (Recommended)
```bash
# Run the setup script
./tools/scripts/ci/set-required-checks.sh
```

### GitHub UI
1. Go to **Settings** → **Branches**
2. Click **Add branch protection rule**
3. Set **Branch name pattern** to `main`
4. Enable the protections listed above

## Workflow Security

### Workflow Permissions
All workflows use minimal permissions:
```yaml
permissions:
  contents: read  # Default: read-only
```

Write permissions are explicitly granted only when needed.

### Pull Request Workflows
- Workflows triggered by `pull_request` run with read-only permissions
- Secrets are not exposed to fork PRs
- CODEOWNERS review is required before merge

### Dependabot
- Dependabot PRs are auto-created for security updates
- All Dependabot PRs still require CODEOWNERS approval for protected files

## Audit Trail

All changes to protected files are:
1. Reviewed by maintainers via CODEOWNERS
2. Recorded in Git history with author attribution
3. Logged in GitHub's audit log (for organization repos)

## Responding to Bypass Attempts

If you notice attempts to bypass these protections:
1. Do not merge the PR
2. Report to maintainers via the security contact in `SECURITY.md`
3. Document the incident
