# Quote reply and emoji reactions — deferred design

**Status:** Deferred. The UI was removed on 2026-07-31; this document records the
investigation and the approved wire-format design so the work can be resumed
without repeating the research.

**Context:** Keythings Wallet messaging sends each message as a real 1-atom
(0.000000001 KTA) on-chain transfer whose `external` memo carries an
ECIES-encrypted payload, gift-wrapped so only the recipient can decrypt it.

---

## Why it was removed rather than fixed

Both features already existed in the UI and both were broken in the same way:
they were **local-device-only annotations that never crossed the wire**. Making
them real meant designing a wire format, spending an on-chain transfer per
reaction, and handling a new class of records during sync. That is a
significant amount of new protocol surface for two conveniences, so the
features were withdrawn from the UI until they are worth that cost.

Removing them is not a regression in behaviour: neither feature ever worked for
the person on the other end.

---

## Findings

### 1. Reply and reaction data never left the sending device

`MessageCacheDB` (`apps/extension/src/lib/db.ts`) carried `replyTo` and
`reaction` fields, and the UI read and wrote them — but nothing ever encoded
them into the memo. `createP2PMemo` (`apps/extension/src/lib/p2p-memo.ts`) takes
a bare `plaintext` string and has no parameter for metadata, so it was
structurally impossible for either field to travel on-chain.

Consequences:

- **Reactions** were a private annotation. Reacting 👍 to a received message
  wrote one row in the reactor's own IndexedDB. The original sender never saw
  it, on any device, ever. `handleMessageSetReactionEffect` in
  `service-worker.ts` performed a local `db.messageCache.update` and no network
  call at all.
- **Quote replies** degraded to ordinary messages for the recipient, which is
  the bug that was reported. In `messaging-service.ts`, `resolvePendingMatch`
  returns `undefined` whenever `isOwn` is false, so a received message can never
  acquire a `replyTo`. The quoted-snippet block in the bubble renderer only
  draws when `replyTo` resolves, so it silently never drew.
- Even the **sender's own** reply annotation was fragile: it survived only if
  the same browser profile still held the optimistic row that originated the
  send, and only within the 5-minute `REPLAY_WINDOW_MS` reconciliation window.
  A second device, a cleared cache, or a slow sync lost it.

### 2. The memo size limit in the code is wrong by roughly 15×

`p2p-memo.ts` enforces 44 characters for encrypted memos and 148 for plaintext,
with comments citing a "~150 byte memo limit". The real chain-side constraint is
`baseValidationConfig.blockOperations.external`:

```
maxLength: 1024,
regex: /^[-_A-Za-z0-9+/= ]+$/
```

`getValidation()` returns this same config for `main`, `staging`, `test` and
`dev` — there is no per-network override. Working backwards through the
encrypted envelope (4-char `v7m_` prefix, base64url of a 32-byte ephemeral
public key + 24-byte nonce + ciphertext + 16-byte Poly1305 tag), 1024 characters
allows roughly **690 bytes** of message text, not 44.

**Two follow-ups worth their own work, neither addressed here:**

1. Raising the encrypted limit toward its real ceiling would let messages be
   ~15× longer at no protocol cost.
2. The **plaintext path looks unsafe**. The `external` regex permits only
   `[-_A-Za-z0-9+/= ]`, so an unencrypted memo containing a comma, apostrophe,
   question mark, or emoji should be rejected by chain validation, while the
   code happily allows any 148 characters. This path is only reached when the
   recipient has published no encryption key. It needs verification against a
   live node before anyone relies on it.

### 3. One on-chain transfer maps to exactly one rendered bubble

`MessagingService.processHistory` keys each cached message on the history
record's `id` and renders one bubble per row. There is no side channel or shared
mutable state between the two parties — the memo of a 1-atom transfer is the
*only* way to communicate. Any reaction visible to the other party must
therefore be its own transfer, with its own fee and confirmation latency.

### 4. The message id is far too large to reference directly

`record.id` is built by `packages/wallet-core/src/keeta-sdk.ts` as
`` `${stapleHash}:${blockIndex}:${opIndex}` `` where `stapleHash` is a 32-byte
SHA3-256 hash rendered as 64 uppercase hex characters — about 66–70 characters
in total. It cannot be embedded verbatim in a memo alongside message text; any
reference has to be a compressed derivative.

---

## Approved design (Approach A: compact binary envelope)

The envelope sits **inside** the existing encryption, so reply structure and
reaction targets are not visible to observers — only the fact that a 1-atom
transfer occurred, which is already public.

### Wire format

| Offset | Size | Meaning |
| --- | --- | --- |
| 0 | 1 | Sigil `0x80` |
| 1 | 1 | Kind: `1` = reply, `2` = reaction |
| 2 | 8 | Target reference: first 8 bytes of SHA-256 of the target's full `record.id` |
| 10 | rest | Reply: UTF-8 message text. Reaction: one emoji-palette index byte |

**The sigil is the compatibility mechanism.** `0x80` is a UTF-8 *continuation*
byte, which is structurally illegal as the first byte of a valid UTF-8 sequence.
Every message sent before this change is valid UTF-8, so "is this an envelope or
legacy plain text?" is decidable with certainty rather than by heuristic. An
older client receiving an envelope sees one unreadable message instead of
corrupted state.

**Truncated hash reference.** Eight bytes gives a collision probability around
1 in 10¹¹ across ten thousand messages in a conversation, which is far beyond
realistic volume for a two-party chat. The receiver resolves a reference by
hashing the ids of cached messages in the conversation and matching.

**Palette index, not the emoji.** Sending an index keeps a reaction to 11 bytes
total and keeps multi-byte emoji off the wire. The trade-off is that the palette
becomes protocol: adding a fifth emoji requires both sides to update, and
unknown indices must render as a neutral fallback rather than being dropped.

### Implementation notes

- `packEncryptedMemo` / `unpackEncryptedMemo` currently take and return
  `string` and run the payload through `TextEncoder`, which would mangle binary.
  A byte-level pair is needed, with the string functions kept as thin wrappers.
- Reaction transfers produce their own history records. `MessagingService` must
  recognise them during sync and apply them to the target row **instead of**
  creating a message row, or every reaction appears as an empty chat bubble.
  They are already excluded from the Transactions list by
  `isMessageHistoryRecord`, since they are 1-atom transfers carrying a memo.
- Reactions should **not** increment the Inbox unread badge; they are not
  messages, and treating them as such makes the badge noisy.
- `MessageCacheDB` needs to distinguish *my* reaction to a message from *the
  other party's* reaction to it. In a two-party conversation a single extra
  field (`peerReaction` alongside `reaction`) is sufficient. Both are unindexed,
  so no Dexie version bump is required.
- **A reaction spends money.** It must respect the same gate as sending a
  message: when the auto-send toggle is off it needs confirmation, including
  the wallet password when password-per-transaction is enabled. A one-tap 👍
  that silently spends a fee would be a bad surprise.
- Optimistic UI, failure states, and retry need the same treatment messages
  already have, since a reaction can fail to publish.

### Alternatives rejected

**Sequence-number references** (a 1–2 byte varint instead of an 8-byte hash)
are smaller, but require both devices to derive an identical ordering from
history sync. Local caches already drift across devices and sessions, so a
single missed page would silently desynchronise all subsequent numbering.

**Two separate transfers per reply** (a small reference transfer plus a normal
text transfer, correlated by timing) preserves the full text budget but doubles
the fee and recreates precisely the timestamp-proximity fragility that made
replies unreliable in the first place.

---

## What removal touched

UI affordances and all code that existed only to serve them: the reaction row
and quote item in the message context menu, the reply composer bar, the quoted
snippet and reaction badge in the bubble, the `MESSAGE_SET_REACTION` runtime
message and its background handler, `replyTo` threading through the send path,
and the `replyTo` / `reaction` fields on `MessageCacheDB` and its validation
schemas.

The unused duplicate implementation (`background/rpc-router.ts`,
`background/messaging-controller.ts`, `lib/rpc-client.ts`, and
`features/messaging/model/messaging-service.ts`) carried its own copy of the
same feature and was stripped in step. That cluster has no live consumers at
all — `rpc-router` is imported only by `rpc-client`, which nothing imports —
and deleting it outright is worth doing as separate work.

Rows already written to users' IndexedDB keep their `replyTo` and `reaction`
values; the fields are unindexed and optional, and no migration was needed.
Effect's `Schema.Struct` ignores excess properties on decode, so those rows
still load and simply drop the removed fields — verified by
`tests/unit/lib/message-cache-legacy-fields.test.ts`, which exists to catch any
future change to that behaviour, since rejecting them would make every reacted
or replied-to message vanish from its conversation.
