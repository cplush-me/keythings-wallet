# src/popup — Wallet UI

This directory contains the React-based popup interface for Keythings Wallet.

## Structure

### Entry Points
- `main.tsx` — React app entry point
- `App.tsx` — Root component with routing and approval handling
- `index.html` — Popup HTML template

### Main Views
- `Dashboard.tsx` — Token list, balance overview, navigation
- `LoginJourney.tsx` — Wallet creation, restore, and unlock flows
- `SendFlow.tsx` — Token transfer workflow
- `History.tsx` — Transaction history with pagination
- `Settings.tsx` — Wallet preferences and configuration
- `Profile.tsx` — Account profile management

### Feature Views
- `Swap.tsx` — Token exchange interface
- `Certificates.tsx` — On-chain certificate management
- `CreateToken.tsx` — Token deployment wizard
- `ManageTokens.tsx` — Token list and settings
- `Contacts.tsx`, `AddContact.tsx` — Address book
- `ConnectedDapps.tsx` — dApp connection management
- `Developer.tsx` — Developer tools and diagnostics

### Approval Dialogs
- `ConnectionApproval.tsx` — dApp connection requests
- `TransactionRequest.tsx` — Transaction signing
- `SignMessageRequest.tsx` — Message signing
- `BuilderPublishRequest.tsx` — Builder operation approval
- `NetworkSwitchRequest.tsx` — Network change requests

### Components
- `components/` — Reusable UI components (buttons, cards, etc.)
- `hooks/` — Page-specific React hooks

### Styles
- `styles.css` — Generated Tailwind output
- `settings.css` — Settings-specific styles
- `overrides.css` — Theme overrides
