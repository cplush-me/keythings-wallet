# Form & Pagination State Migration Plan

Multi-phased migration to consolidate scattered `useState` calls into dedicated Zustand stores.

## Summary

| Phase | Scope | Effort | Risk |
|-------|-------|--------|------|
| 0 | Foundation (`swap-form-store.ts` POC) | 1-2 days | Low |
| 1 | Validate POC in `Swap.tsx` | 2-3 days | Medium |
| 2 | Apply pattern to `SendFlow.tsx` | 1-2 days | Low |
| 3 | Apply pattern to `CreateToken.tsx` | 1 day | Low |
| 4 | `pagination-store.ts` for History/Messages | 2 days | Medium |
| 5 | Final verification | 1 day | Low |

---

## Security Guardrails

> [!CAUTION]
> **NEVER persist in form stores:**
> - Password fields
> - Seed/mnemonic data
> - Session tokens
> - Any sensitive user input

Form stores use `subscribeWithSelector` only — no `persist` middleware.

---

## Phase 0: Foundation — `swap-form-store.ts` POC

### File: `apps/extension/src/lib/swap-form-store.ts`

Create a dedicated store for Swap form state:

```typescript
import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector } from 'zustand/middleware';
import { useStore } from 'zustand';
import type { TokenRow } from '~/lib/token-service';

export type SwapStep = 'form' | 'review' | 'password' | 'processing' | 'result';

export type SwapFormState = {
  // Form inputs
  fromToken: string;
  toToken: string;
  amount: string;
  resolverAddress: string;
  
  // UI state
  step: SwapStep;
  isResolverMenuOpen: boolean;
  isTokenMenuOpen: boolean;
  activeTokenSelector: 'from' | 'to' | null;
  
  // Loading states
  isReceivePreviewLoading: boolean;
  isTokensLoading: boolean;
  isMetadataLoading: boolean;
  isSending: boolean;
  
  // Data
  resolvers: ResolverRecord[];
  tradeableToTokens: string[];
  externalFxTokens: TokenRow[];
  reviewData: SwapReviewData | null;
  
  // Errors/Results
  error: string | null;
  resultMessage: string | null;
};

const initialState: SwapFormState = {
  fromToken: '',
  toToken: '',
  amount: '',
  resolverAddress: '',
  step: 'form',
  // ... rest of initial values
};

export const swapFormStore = createStore<SwapFormState>()(
  subscribeWithSelector(() => initialState)
);

// Actions
export const setSwapFormField = <K extends keyof SwapFormState>(
  field: K,
  value: SwapFormState[K]
) => swapFormStore.setState({ [field]: value });

export const resetSwapForm = () => swapFormStore.setState(initialState);

export const setSwapStep = (step: SwapStep) => 
  swapFormStore.setState({ step });

// React hook
export function useSwapForm<T>(selector: (s: SwapFormState) => T): T {
  return useStore(swapFormStore, selector);
}
```

### Key Decisions
- **Local to component instance**: Store is created per-component (not global singleton) to avoid state bleeding between navigation
- **No password storage**: Password field stays as local `useState` — never in store
- **Reset on unmount**: Component calls `resetSwapForm()` on unmount

---

## Phase 1: Integrate into `Swap.tsx`

### Changes to `Swap.tsx`

1. Replace 27+ `useState` calls with store selectors:
   ```typescript
   // Before
   const [fromToken, setFromToken] = useState('');
   const [toToken, setToToken] = useState('');
   
   // After
   const { fromToken, toToken } = useSwapForm((s) => ({
     fromToken: s.fromToken,
     toToken: s.toToken
   }));
   ```

2. **Keep as local `useState`** (security-sensitive):
   - `password` — never stored
   - Any ephemeral UI animation state

3. Replace setters with actions:
   ```typescript
   // Before
   setFromToken(token);
   
   // After
   setSwapFormField('fromToken', token);
   ```

4. Add cleanup on unmount:
   ```typescript
   useEffect(() => {
     return () => resetSwapForm();
   }, []);
   ```

### Verification
- [ ] All form inputs work correctly
- [ ] Step flow (form → review → password → processing → result) works
- [ ] Password is NOT stored in Zustand
- [ ] Form resets when navigating away
- [ ] Lint/typecheck/build pass
- [ ] Manual smoke test

---

## Phase 2: Apply Pattern to `SendFlow.tsx`

### File: `apps/extension/src/lib/send-form-store.ts`

Similar pattern — consolidate SendFlow's `useState` calls:
- `recipient`, `amount`, `memo`, `tokenAddress`
- `step`, loading states, errors

### Changes
- Replace `useState` in `SendFlow.tsx` with store
- Keep `password` as local state
- Add reset on unmount

---

## Phase 3: Apply Pattern to `CreateToken.tsx`

### File: `apps/extension/src/lib/create-token-form-store.ts`

Consolidate token creation form state:
- `name`, `ticker`, `supply`, `decimals`, `metadata`
- Step flow, loading states

---

## Phase 4: Pagination Store for History/Messages

### File: `apps/extension/src/lib/pagination-store.ts`

Create a shared pagination store with scoping by feature:

```typescript
import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector } from 'zustand/middleware';

export type PaginationScope = 'history' | 'messages' | 'conversations';

type PaginationSlice = {
  cursor: string | null;
  hasMore: boolean;
  isLoading: boolean;
  items: unknown[]; // Each scope defines its own item type
};

type PaginationStoreState = {
  [K in PaginationScope]: PaginationSlice;
};

const initialSlice: PaginationSlice = {
  cursor: null,
  hasMore: true,
  isLoading: false,
  items: []
};

const initialState: PaginationStoreState = {
  history: { ...initialSlice },
  messages: { ...initialSlice },
  conversations: { ...initialSlice }
};

export const paginationStore = createStore<PaginationStoreState>()(
  subscribeWithSelector(() => initialState)
);

// Actions
export const setPageLoading = (scope: PaginationScope, loading: boolean) =>
  paginationStore.setState((s) => ({
    [scope]: { ...s[scope], isLoading: loading }
  }));

export const appendItems = <T>(scope: PaginationScope, items: T[], cursor: string | null, hasMore: boolean) =>
  paginationStore.setState((s) => ({
    [scope]: {
      ...s[scope],
      items: [...s[scope].items, ...items],
      cursor,
      hasMore
    }
  }));

export const resetPagination = (scope: PaginationScope) =>
  paginationStore.setState((s) => ({
    [scope]: { ...initialSlice }
  }));
```

### Changes to `History.tsx`
- Replace local pagination state with store selectors
- Use `appendItems` for infinite scroll
- Reset on filter changes

### Changes to `Messages.tsx`
- Same pattern for conversation list pagination

---

## Phase 5: Final Verification

### Automated
```bash
bun run lint --fix
bun run typecheck
bun run build
bun run test
```

### Manual
- [ ] Swap flow end-to-end
- [ ] Send flow end-to-end
- [ ] Create token flow
- [ ] History infinite scroll
- [ ] Messages list + conversation view
- [ ] Navigation between views doesn't leak state

---

## Rollback Plan

If issues arise:
1. Each phase is independent — revert specific store file + component changes
2. Keep `useState` implementations commented until verification passes
3. Feature flag if needed: `const ENABLE_FORM_STORES = false;`

---

## Files Created/Modified

| Phase | New Files | Modified Files |
|-------|-----------|----------------|
| 0-1 | `swap-form-store.ts` | `Swap.tsx` |
| 2 | `send-form-store.ts` | `SendFlow.tsx` |
| 3 | `create-token-form-store.ts` | `CreateToken.tsx` |
| 4 | `pagination-store.ts` | `History.tsx`, `Messages.tsx` |

---

*Created: 2025-12-28*
