# Phase 0: Payload-First Security TDD (`security_spec.md`)

## 1. Data Invariants
1. **Strict Owner Isolation**: A `/users/{userId}` document can only be read (`get`), created, or updated by the authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **No Directory Enumeration**: Listing `/users` is strictly forbidden (`allow list: if false;`), and deleting user workspace documents from the client is forbidden (`allow delete: if false;`).
3. **Path Variable & Identity Hardening**: `userId` must match `^[a-zA-Z0-9_\-]+$` with length `1..128`, and `incoming().uid == request.auth.uid` and `incoming().uid == userId`.
4. **Volumetric & Schema Guarding**: Every string field has strict `.size()` bounds matching `firebase-blueprint.json` (`displayName` 1..80, `photoURL` 0..500, `shopName` 0..80, `creditDate` `^[0-9]{4}-[0-9]{2}-[0-9]{2}$`, `deviceId` 1..80 `^[a-zA-Z0-9_\-]+$`, `dpi` in `[200, 300, 600]`, `credits` integer `0..10`).
5. **Temporal & Immortal Field Integrity**: On `create`, `createdAt == request.time` and `updatedAt == request.time`. On `update`, `createdAt == existing().createdAt`, `uid == existing().uid`, and `updatedAt == request.time`.
6. **Action-Based Updates**: Updates must pass `isValidUserWorkspace(incoming())` and match either:
   - **Action 1 (Credit Sync)**: `affectedKeys().hasOnly(['credits', 'creditDate', 'deviceId', 'updatedAt'])`
   - **Action 2 (Studio Preferences Update)**: `affectedKeys().hasOnly(['displayName', 'photoURL', 'shopName', 'dpi', 'updatedAt'])`
   - **Action 3 (Full Workspace Sync)**: `affectedKeys().hasOnly(['displayName', 'photoURL', 'shopName', 'dpi', 'credits', 'creditDate', 'deviceId', 'updatedAt'])`

## 2. The "Dirty Dozen" Payloads (All Must Return `PERMISSION_DENIED`)

1. **Unauthenticated Write**: Creating `/users/user_1` with `auth = null`.
2. **Unverified Email Spoof**: Creating `/users/user_1` with `auth.uid = 'user_1'` but `email_verified = false`.
3. **Cross-User Identity Spoofing**: Authenticated `user_1` attempting to create `/users/user_2` or passing `uid: 'user_2'` inside `/users/user_1`.
4. **Shadow Field Injection (Create)**: Creating `/users/user_1` with all required fields plus ghost field `"isAdmin": true`.
5. **Shadow Field Injection (Update)**: Updating `/users/user_1` with ghost field `"role": "superuser"`.
6. **Credit Inflation Attack**: Updating `/users/user_1` with `credits: 9999` (exceeds max limit of 10).
7. **Negative Credit Underflow**: Updating `/users/user_1` with `credits: -5`.
8. **Resource Poisoning (Denial of Wallet)**: Updating `shopName` with a 10,000-character string (exceeds `maxLength: 80`).
9. **Value Poisoning on Whitelisted Key**: Updating `dpi` to `"300"` (string instead of integer) or `1200` (not in `[200, 300, 600]`).
10. **Immortal Field Tampering**: Updating `createdAt` to a different timestamp or mutating `uid`.
11. **Client Timestamp Forgery**: Creating or updating `/users/user_1` where `updatedAt` does not equal `request.time`.
12. **PII / Cross-User Read & Collection Scraping**: Authenticated `user_1` attempting `get` on `/users/user_2` or `list` on `/users`.
