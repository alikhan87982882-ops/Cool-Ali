# Security Specification - NindoraChat

## 1. Data Invariants
- A message cannot be sent without being part of a conversation where the sender is a participant.
- A user cannot modify another user's profile.
- A user cannot modify messages sent by other users.
- Admin settings can only be modified by the admin (`alikhan87982882@gmail.com` with `isAdmin: true`).
- A user cannot mark themselves as admin.
- `createdAt` and `senderId` are immutable.

## 2. The Dirty Dozen Payloads (Rejection Targets)
1. **Self-Promotion**: Non-admin user trying to set `isAdmin: true` on their profile.
2. **Impersonation**: Sending a message with a `senderId` that doesn't match the authenticated user.
3. **Eavesdropping**: Reading a conversation document where the user is not in the `participants` list.
4. **Message Forgery**: Updating a message's `text` that was sent by someone else.
5. **Admin Hijack**: Modifying `/admin/settings` as a non-privileged user.
6. **Orphaned Message**: Creating a message in a conversation that doesn't exist.
7. **Junk ID**: Using a massive 1MB string as a `messageId`.
8. **Shadow Field**: Adding `isVerified: true` to a message payload (strict schema).
9. **History Alteration**: Changing the `timestamp` of an existing message.
10. **Bypass Ban**: Reading/Writing after `isBanned` is set to `true`.
11. **Spoofing Metadata**: Setting `onlineStatus` for another user.
12. **Content Poisoning**: Sending an empty `text` message (if not an image).

## 3. Implementation Plan
- Use `get()` to verify membership in conversations.
- Use `affectedKeys().hasOnly()` to lock down updates.
- Use server timestamps for `lastSeen` and message times.
- Split user profile into public (read all) and private (read self) or just enforce specific field access. For this app, public profiles (username, picture) are needed for the chat list.
