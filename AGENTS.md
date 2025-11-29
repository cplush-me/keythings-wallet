# AGENTS Instructions

Welcome to the Keythings Wallet monorepo. Follow these rules whenever you modify code.

## 🎯 GOLDEN RULES - READ FIRST

These rules apply to EVERY code change. AI agents must memorize and follow these without exception.

1. **RULE: Build Command** → Run `bun run build` ONLY ONCE after implementation (not multiple times)
2. **RULE: Linting** → Fix linting errors immediately (zero tolerance policy)
3. **RULE: Zod Validation** → Use Zod for ALL input validation (not try/catch)
4. **RULE: IndexedDB Caching** → Use IndexedDB for persistent caching in browser extension
5. **RULE: Security** → Never log secrets, always validate external data

---

## 🔍 Quick Reference

**Need to build?** → Run `bun run build` ONCE after implementation  
**Have linting errors?** → Stop and fix immediately before continuing  
**Need to validate data?** → Use Zod schemas (not try/catch)  
**Need to cache data?** → Use IndexedDB via service worker  
**Have build errors?** → Fix them, then rerun `bun run build` once  
**Changing security-critical code?** → Review security checklist at bottom

## KeetaNet SDK Nomenclature (OSS-Ready)

- **Canonical package**: Always use `@keetanetwork/keetanet-client` as the KeetaNet Client SDK package.
- **Library naming in prose**:
  - Use "KeetaNet Client SDK" on first mention, then "KeetaNet SDK".
  - Avoid inventing alternate names such as "Keeta client shim", "keetaclient", or "Keeta JS SDK".
- **Environment-specific builds**:
  - `client/index.js` → refer to as the "KeetaNet SDK Node build".
  - `client/index-browser.js` → refer to as the "KeetaNet SDK browser build".
  - Do **not** call these "shims"; they are both official SDK builds.
- **Code imports and aliases**:
  - Prefer `import * as KeetaNet from '@keetanetwork/keetanet-client';`
  - Prefer `import type { UserClient } from '@keetanetwork/keetanet-client';`
  - If you need a namespace alias, use `KeetaNet` (not `KeetaSdk`, `keetaclient`, etc.).
- **Field and type naming**:
  - Match SDK field names exactly (e.g. `decimalPlaces`, `ticker`).
  - When exposing higher-level helpers or types, keep SDK types visible in the surface API (e.g. `UserClient`, `TokenAddress`).

## Anchor Nomenclature (OSS-Ready)

- **Canonical package**: Always use `@keetanetwork/anchor` for Anchor services.
- **Library naming in prose**:
  - Use "Anchor" or "Anchor services" (e.g. "Anchor FX", "Anchor Asset Movement", "Anchor KYC").
  - Avoid inventing alternate names such as "Anchor JS SDK", "Anchor shim", or similar.
- **Code imports and aliases**:
  - Prefer `import { FX, lib as AnchorLib } from '@keetanetwork/anchor';` for FX and resolver utilities.
  - Prefer `import { AssetMovement } from '@keetanetwork/anchor';` for cross-network asset movement.
  - Prefer `import { KYC } from '@keetanetwork/anchor';` for KYC-related flows.
  - For low-level types, import from `@keetanetwork/anchor/services/asset-movement/common.js` (e.g. `MovableAsset`, `AssetLocationLike`, `KeetaAssetMovementAnchorInitiateTransferRequest`).
- **Message and event naming**:
  - Keep existing message types like `ANCHOR_FX_SWAP_STATUS` and `ANCHOR_TRACK_OUTBOUND_TRANSFER` unchanged; these are part of the extension protocol.
- **Field and type naming**:
  - Match Anchor-exported type and field names exactly (e.g. `AssetMovement`, `MovableAsset`, `AssetLocationLike`).
  - When wrapping Anchor APIs, surface Anchor types where practical so downstream code can trace behavior back to the official Anchor package.

---

## ⚠️ CRITICAL: Build Command Usage - READ THIS FIRST

**🚨 MANDATORY RULE**: The `bun run build` command should be run **ONLY ONCE** after completing your implementation, unless there are actual build errors that need to be fixed.

### ✅ CORRECT Usage:
- Run `bun run build` **ONCE** after finishing your code changes
- Rerun `bun run build` **ONLY** if the first run failed with errors that you then fixed

### ❌ INCORRECT Usage:
- Running `bun run build` multiple times without errors
- Running `bun run build` twice "just to be sure"
- Running `bun run build` after every small change
- Running `bun run build` as a verification step when no errors occurred

**This rule prevents unnecessary build cycles and improves efficiency.**

---

## 🔍 INPUT VALIDATION & ERROR HANDLING

**MANDATORY**: All input validation and data parsing must use Zod schemas. Try/catch blocks should be minimized and used only for truly exceptional cases.

### Zod Validation Standards

**ALWAYS use Zod for:**
- API response validation
- User input validation
- Environment variable validation
- Configuration validation
- Third-party data parsing (wallet provider responses, CoinGecko API, etc.)
- Function parameter validation
- Message validation (content scripts, background service)

**Installation:**
```bash
bun add zod
```

### ✅ CORRECT Approach - Using Zod

```typescript
import { z } from 'zod';

// Define schema
const WalletResponseSchema = z.object({
  accounts: z.array(z.string()),
  balance: z.string(),
  network: z.object({
    name: z.string(),
    chainId: z.string(),
  }),
});

// Validate data
const result = WalletResponseSchema.safeParse(data);

if (!result.success) {
  console.error('Invalid wallet response:', result.error);
  // Handle validation error
  return null;
}

// TypeScript now knows result.data is valid
const { accounts, balance, network } = result.data;
```

### ❌ INCORRECT Approach - Using Try/Catch

```typescript
// BAD: Don't use try/catch for validation
try {
  const accounts = data.accounts; // No type checking
  const balance = data.balance;   // Could be undefined
  // ... more unvalidated access
} catch (error) {
  console.error('Error:', error);
}
```

### Common Zod Patterns

#### API Response Validation:
```typescript
const TokenMetadataSchema = z.object({
  address: z.string(),
  name: z.string().optional(),
  ticker: z.string().optional(),
  decimals: z.number().optional(),
  metadata: z.string().optional(),
});

async function fetchTokenMetadata(address: string) {
  const response = await provider.getTokenMetadata(address);
  const result = TokenMetadataSchema.safeParse(response);
  
  if (!result.success) {
    console.warn('Invalid token metadata:', result.error);
    return null;
  }
  
  return result.data;
}
```

#### User Input Validation:
```typescript
const SendTransactionSchema = z.object({
  to: z.string().min(1, 'Recipient address required'),
  amount: z.string().regex(/^\d+(\.\d+)?$/, 'Invalid amount format'),
  token: z.string().optional(),
});

function validateTransactionInput(input: unknown) {
  return SendTransactionSchema.safeParse(input);
}
```

#### Message Validation (Extension Specific):
```typescript
const ContentMessageSchema = z.object({
  type: z.enum(['request', 'response', 'event']),
  id: z.string(),
  method: z.string().optional(),
  params: z.array(z.unknown()).optional(),
  result: z.unknown().optional(),
  error: z.object({
    code: z.number(),
    message: z.string(),
  }).optional(),
});

function validateMessage(message: unknown) {
  return ContentMessageSchema.safeParse(message);
}
```

#### Environment Variables:
```typescript
const EnvSchema = z.object({
  NEXT_PUBLIC_SITE_URL: z.string().url().optional(),
  NODE_ENV: z.enum(['development', 'production', 'test']),
});

const env = EnvSchema.parse(process.env);
```

#### Array Validation:
```typescript
const TokenListSchema = z.array(
  z.object({
    token: z.string(),
    balance: z.string(),
    metadata: z.string().optional(),
  })
);

const tokens = TokenListSchema.safeParse(rawTokens);
if (!tokens.success) {
  console.error('Invalid token list');
  return [];
}
```

### When to Use Try/Catch

**ONLY use try/catch for:**
- Network requests that might fail
- File system operations
- External API calls (fetch, etc.)
- Chrome extension API calls (chrome.storage, chrome.runtime, etc.)
- Truly exceptional runtime errors

**Example of Acceptable Try/Catch:**
```typescript
async function fetchFromApi(url: string) {
  try {
    const response = await fetch(url);
    const data = await response.json();
    
    // Validate with Zod
    const result = ApiResponseSchema.safeParse(data);
    if (!result.success) {
      return null;
    }
    
    return result.data;
  } catch (error) {
    // Network error or parsing error
    console.error('API request failed:', error);
    return null;
  }
}
```

### Prohibited Patterns

❌ **NEVER do this:**
```typescript
// BAD: Using try/catch for type checking
try {
  const value = data.field.subfield.value;
} catch {
  const value = null;
}

// GOOD: Use Zod with optional chaining
const schema = z.object({
  field: z.object({
    subfield: z.object({
      value: z.string().optional(),
    }).optional(),
  }).optional(),
});
const validated = schema.safeParse(data);
const value = validated.success ? validated.data.field?.subfield?.value : null;
```

❌ **NEVER suppress validation errors:**
```typescript
// BAD: Silently ignoring validation errors
const result = schema.safeParse(data);
// Just continue without checking result.success

// GOOD: Handle validation errors properly
const result = schema.safeParse(data);
if (!result.success) {
  console.error('Validation failed:', result.error);
  // Show user-friendly error or return fallback
  return null;
}
```

### Type Safety Benefits

Using Zod provides:
- ✅ **Runtime type checking** - Catch data errors at runtime
- ✅ **TypeScript inference** - Automatic type inference from schemas
- ✅ **Clear error messages** - Detailed validation error reports
- ✅ **Self-documenting code** - Schema serves as documentation
- ✅ **Prevents runtime crashes** - Invalid data caught before use

### Integration with ESLint

Add these ESLint rules to enforce Zod usage:

```javascript
// eslint.config.cjs
{
  rules: {
    'no-restricted-syntax': [
      'error',
      {
        selector: 'TryStatement > CatchClause > Identifier',
        message: 'Use Zod validation instead of try/catch for data validation. Only use try/catch for network requests and external API calls.',
      },
    ],
  },
}
```

### Migration Checklist

When refactoring existing code:
- [ ] Identify all try/catch blocks used for validation
- [ ] Create Zod schemas for the data being validated
- [ ] Replace try/catch with `.safeParse()` calls
- [ ] Add proper error handling for validation failures
- [ ] Update TypeScript types to match Zod schemas
- [ ] Test with invalid data to ensure validation works
- [ ] Remove unnecessary try/catch blocks

---

Run the following before committing changes:

## 1. MANDATORY: Think Before You Code
**BEFORE starting any task, take a moment to plan:**

- **Analyze the requirement** and understand what needs to be built
- **Consider the context** and how it fits into the wallet ecosystem
- **Identify potential challenges** and technical considerations
- **Plan the approach** before diving into implementation

---

## 2. Required Commands After Every Task
Run the following commands ONCE after completing your implementation:

```bash
bun run build        # Run ONCE after implementation (Bun-optimized build)
bun audit            # Check for vulnerabilities
```

**🚨 Build Command Rules:**
- **MANDATORY**: Run `bun run build` **EXACTLY ONCE** after implementation
- **ONLY RERUN** if the first run failed with errors that you then fixed
- **NEVER RUN** multiple times "just to be sure" or for verification
- **NEVER RUN** after every small change - wait until implementation is complete
- All commands must finish with no errors or warnings before proceeding

---

## 2.1. MANDATORY: Immediate Warning and Linting Resolution

**🚨 ZERO TOLERANCE POLICY**: All warnings and linting issues must be addressed immediately upon detection. No warnings or linting errors should be left unresolved.

### Immediate Action Required:
1. **Run `bun run lint`** after every code change to detect issues
2. **Fix ALL warnings and errors** before proceeding with any other tasks
3. **Never silence or ignore** warnings - they indicate real code quality issues
4. **Address linting issues** as soon as they appear, not at the end

### Warning Categories and Required Actions:

#### 🚨 **Critical Issues (MUST FIX IMMEDIATELY)**
- **TypeScript errors**: Type mismatches, missing types, compilation failures
- **Security warnings**: Unsafe operations, exposed secrets, vulnerability alerts
- **Build failures**: Code that prevents successful compilation
- **Runtime errors**: Code that will crash at runtime

#### ⚠️ **High Priority Warnings (FIX BEFORE CONTINUING)**
- **ESLint errors**: Code style violations, unused variables, missing dependencies
- **Import/export issues**: Missing imports, circular dependencies, unused exports
- **Type safety warnings**: `any` types, missing type annotations, unsafe operations
- **Performance warnings**: Memory leaks, inefficient operations, bundle size issues

#### 💡 **Code Quality Warnings (FIX BEFORE COMMIT)**
- **Style inconsistencies**: Formatting, naming conventions, code organization
- **Dead code**: Unused functions, variables, or imports
- **Accessibility issues**: Missing ARIA labels, keyboard navigation problems
- **Best practice violations**: React patterns, security practices, performance optimizations

### Required Linting Commands:
```bash
# Check for linting issues in specific files
bun run lint src/lib/keeta-amount-utils.ts src/components/Dashboard.tsx

# Check for all linting issues in the project
bun run lint

# Fix auto-fixable issues
bun run lint --fix
```

### Warning Resolution Process:
1. **Detect**: Use `bun run lint` to identify all issues
2. **Categorize**: Determine severity level (Critical/High/Quality)
3. **Fix**: Address each issue with an appropriate solution
4. **Verify**: Re-run `bun run lint` to confirm resolution
5. **Build**: Run `bun run build` once to ensure no regressions

### Prohibited Actions:
- ❌ **NEVER** use `// eslint-disable` comments to silence warnings
- ❌ **NEVER** ignore TypeScript errors with `// @ts-ignore`
- ❌ **NEVER** leave unused imports or variables
- ❌ **NEVER** commit code with warnings or linting errors
- ❌ **NEVER** suppress warnings without fixing the underlying issue

### Quality Gate Requirements:
- **All linting errors must be resolved** before any commit
- **All warnings must be addressed** before any commit
- **Clean build output** with no warnings or errors
- **All tests must pass** after fixing linting issues
- **No new warnings introduced** by the changes

---

## 2.2. MANDATORY: Warning and Linting Workflow

**Every code change must follow this exact workflow to maintain a clean codebase:**

### Step-by-Step Process:
1. **Make Code Changes** - Implement the required functionality
2. **Run `bun run lint`** - Check for any warnings or errors immediately
3. **Fix ALL Issues** - Address every warning and error found
4. **Re-run `bun run lint`** - Verify all issues are resolved
5. **Run `bun run build`** - Verify clean compilation (once only)
6. **Run `bun audit`** - Check for security vulnerabilities

### Immediate Action Triggers:
- **Any warning detected** → Stop current task, fix immediately
- **Any linting error** → Stop current task, fix immediately  
- **Any TypeScript error** → Stop current task, fix immediately
- **Any build failure** → Stop current task, fix immediately

### Prohibited Workflows:
- ❌ **NEVER** continue coding with warnings present
- ❌ **NEVER** commit code with any warnings or errors
- ❌ **NEVER** ignore linting issues "for later"
- ❌ **NEVER** use suppression comments instead of fixing issues

### Quality Standards:
- **Zero warnings** - All warnings must be resolved
- **Zero errors** - All errors must be resolved
- **Clean build** - No compilation warnings or errors
- **Passing tests** - All tests must pass after fixes
- **Clean audit** - No high-severity vulnerabilities

---

## 3. Review Workflow
After running the commands, the AI assistant will perform a manual code review. The review should:

- Inspect `git diff` for your changes.
- Check security: no secret exposure, safe key handling, no sensitive logging.
- Verify architecture: maintain module boundaries and avoid circular dependencies.
- Evaluate code quality: strong typing (no `any`), handled promises, functional React components, and proper i18n usage.
- Report findings by priority:
  - 🚨 Critical Issues – must be fixed immediately
  - ⚠️ Warnings – address before merge
  - 💡 Suggestions – optional improvements

---

## 4. MANDATORY: Keeta Alignment Verification
**BEFORE finalizing any changes, verify alignment with Keeta standards using MCP:**

**Required Alignment Checks:**
- ✅ **Architecture Compliance:** Does the implementation follow Keeta's design patterns?
- ✅ **Security Standards:** Are Keeta's security guidelines being followed?
- ✅ **Performance Requirements:** Does it meet Keeta's 400ms settlement and 10M TPS standards?
- ✅ **Cross-Chain Compatibility:** Is the feature compatible with Keeta's interoperability goals?
- ✅ **Token Standards:** Does it properly support Keeta's native tokenization?
- ✅ **Compliance:** Does it align with Keeta's built-in compliance protocols?

**Final Verification Questions:**
1. Does this change leverage Keeta's unique capabilities?
2. Is it aligned with Keeta's "blockchain banking" vision?
3. Does it support cross-chain interoperability?
4. Are we following Keeta's security and performance standards?

**This verification is MANDATORY before any commit.**

---

## 5. Mandatory Review Workflow

After running the above commands—and before pushing or committing—invoke the **Keythings code review**. This internal review protocol ensures top-tier standards in crypto security and code quality.
### Review Invocation
1. Run the specialized review workflow immediately after modifying code.
2. The review should analyze `git diff` for the latest changes.

### Review Criteria

#### Critical Security Review (ZERO TOLERANCE)
- **Crypto Operations:** No exposed mnemonics, private keys, or sensitive data.
- **Hardware Wallet Isolation:** Background processes must preserve strict separation.
- **Transaction Security:** All security checks must remain intact.
- **Logging Safety:** Do not log sensitive data.
- **Encryption:** Use AES-256 for local storage.

#### Architecture Compliance Check
- Respect project module boundaries (e.g., components should not bypass shared utilities or reach into internal modules).
- Avoid circular dependencies.

#### Code Quality Standards
- **IMMEDIATE WARNING RESOLUTION**: All warnings and linting issues must be fixed immediately upon detection
- Strong TypeScript typing (no `any` without justification).
- Proper promise handling (no unhandled promises).
- React best practices (functional components, hooks, named imports).
- Internationalization: use i18n keys; no hardcoded strings.
- Assess performance impact (bundle size, runtime, memory).
- **Zero tolerance for warnings**: No warnings should be left unresolved

#### Restricted Patterns
Ensure none of the following appear:
- `toLocaleLowerCase()` or `toLocaleUpperCase()` (use `.toLowerCase()`/`.toUpperCase()`).
- Direct imports of sensitive modules without using project-approved abstractions.
- Modifications to auto-generated files.
- Floating promises without handling.

### Review Output Format
Feedback must be organized by priority:

- **🚨 Critical Issues (MUST FIX IMMEDIATELY)**
  - Security vulnerabilities
  - Architecture violations
  - Build-breaking changes
- **⚠️ Warnings (SHOULD FIX BEFORE MERGE)**
  - Performance degradation
  - TypeScript safety concerns
  - Pattern inconsistencies
  - Missing error handling
- **💡 Suggestions (CONSIDER FOR IMPROVEMENT)**
  - Organization refinements
  - Performance optimizations
  - Naming conventions
  - Maintainability improvements

### Quality Gate Verification
Before final approval, confirm:
- `bun run build` passes
- `bun run lint` shows no warnings or errors (run after every change)
- `bun run build` completed successfully without errors or warnings (run only once unless errors occurred)
- `bun audit` reports no high-severity vulnerabilities.
- No new security vulnerabilities introduced.
- Follows established Keythings architectural and style patterns.

---

## ✅ PRE-COMMIT CHECKLIST (Verify Before Every Commit)

Before committing code, AI agents must verify ALL items below:

### Code Quality
- [ ] Run `bun run lint` → ALL errors fixed (zero tolerance)
- [ ] Run `bun run build` → ONCE only, no errors
- [ ] Run `bun audit` → No critical vulnerabilities

### Golden Rules Compliance
- [ ] Built only ONCE (not multiple times)?
- [ ] Fixed ALL linting errors immediately?
- [ ] Using Zod for data validation (not try/catch)?
- [ ] Using IndexedDB for caching?
- [ ] No secrets logged or exposed?

### Security (If Touching Wallet Logic)
- [ ] No mnemonics/private keys logged?
- [ ] External data validated with Zod?
- [ ] No hardcoded secrets?
- [ ] Using secure storage abstractions?

---

## 🔄 SPACED REPETITION - Core Rules

These rules are repeated here for reinforcement (primacy + recency effect):

1. **Build ONCE** - Run `bun run build` only once after implementation
2. **Fix linting immediately** - Zero tolerance policy
3. **Zod for validation** - Not try/catch
4. **IndexedDB caching** - For browser extension
5. **Security first** - Never log secrets

---
