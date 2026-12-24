# Security Specification — PGI Budget Monitor

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every `BudgetEntry` under `/users/{userId}/budgets/{budgetId}` and every `BudgetRevision` under `/users/{userId}/revisions/{revisionId}` belongs strictly to `userId` (`ownerId == userId == request.auth.uid`). No cross-user reads or writes are permitted.
2. **Verified Email for Writes**: All create/update/delete operations require `request.auth.token.email_verified == true`.
3. **Panasonic Standard Document Sync Invariant**: When `entryType == 'STANDARD'`, `quotationAmount == poAmount && poAmount == eApprovalAmount`, and `pphRate == 0 && pphAmount == 0`.
4. **Panasonic BPH Document Invariant**: When `entryType == 'BPH'`, `spAmount == 0 && quotationAmount == 0 && poAmount == 0`, `pphRate` must be one of `[2, 2.5, 5]`, and `pphAmount >= 0`.
5. **Immutable Audit History**: `BudgetRevision` documents cannot be updated after creation (`allow update: if false;`), and creating a revision MUST occur atomically alongside updating the parent `BudgetEntry` (`revisionCount` must match).
6. **Temporal Integrity**: `createdAt`, `updatedAt`, and `changedAt` must strictly equal `request.time`.
7. **Strict Schema Enforcement**: No unknown/shadow fields allowed (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update). All strings enforce `.size()` limits, all document IDs enforce `^[a-zA-Z0-9_\-]+$`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Cross-user read**: Authenticated user `uid_B` attempts `get /users/uid_A/budgets/b1` -> `PERMISSION_DENIED`.
2. **Unverified email write**: Authenticated user with `email_verified: false` attempts to create a budget -> `PERMISSION_DENIED`.
3. **Identity spoofing**: User `uid_A` creates budget with `ownerId: "uid_B"` -> `PERMISSION_DENIED`.
4. **Shadow field injection**: User creates budget with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
5. **Mismatched Standard amounts**: `entryType: "STANDARD"` with `quotationAmount: 35000000, poAmount: 40000000, eApprovalAmount: 35000000` -> `PERMISSION_DENIED`.
6. **BPH with non-zero SP**: `entryType: "BPH"` with `spAmount: 10000000` -> `PERMISSION_DENIED`.
7. **Invalid BPH PPh rate**: `entryType: "BPH"` with `pphRate: 10` (not in `[2, 2.5, 5]`) -> `PERMISSION_DENIED`.
8. **Spoofed timestamp**: `createdAt` set to client date instead of `request.time` -> `PERMISSION_DENIED`.
9. **ID poisoning**: Document ID containing special characters or length > 128 -> `PERMISSION_DENIED`.
10. **Immutable field mutation**: Update attempting to change `ownerId`, `entryType`, or `createdAt` -> `PERMISSION_DENIED`.
11. **Audit log tampering**: Update attempting to edit an existing `BudgetRevision` document -> `PERMISSION_DENIED`.
12. **Orphaned revision create**: Creating a `BudgetRevision` whose `budgetId` does not exist or whose `revisionNumber` does not match the parent `BudgetEntry.revisionCount` -> `PERMISSION_DENIED`.
