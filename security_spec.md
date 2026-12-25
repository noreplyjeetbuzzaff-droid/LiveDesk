# Security Specification & Red-Team Verification

## 1. Data Invariants
1. All form schemas under `/forms/{formId}` must be authored and modified exclusively by verified administrators.
2. Public visitors may read only active, public form definitions and submit new orders whose parent form exists and is active.
3. All customer submissions under `/forms/{formId}/submissions/{submissionId}` contain PII and are strictly unreadable and unmodifiable by non-admins.
4. New submissions must enter with `status: "pending"`, `sheetSynced: false`, and server-assigned timestamps (`request.time`).
5. Short URL lookups under `/formSlugs/{slug}` allow single-document `get` without enabling collection scraping (`list`).
6. Document IDs and slugs are strictly bounded and validated against `^[a-zA-Z0-9_\-]+$`.
7. Unique IDs (`New UID`, `Order ID`, `Customer ID`, `Application ID`) are generated and HMAC-signed on the server to prevent browser spoofing and duplicates.
8. Google Sheets API calls execute exclusively through server-side proxy endpoints using the administrator's in-memory Bearer token.

## 2. Adversarial Test Scenarios (Expected: PERMISSION_DENIED)
1. **Unauthenticated form creation** — `POST /forms/f1` without auth.
2. **Spoofed admin email** — `email == "noreply.jeetbuzzaff@gmail.com"` with `email_verified: false`.
3. **Self-approved order** — Public submission setting `status: "approved"`.
4. **Submission reading by non-admin** — `GET /forms/f1/submissions/s1` by signed-in non-admin user.
5. **Submissions list scraping** — `LIST /forms/f1/submissions` by public or non-admin user.
6. **Shadow field injection** — Creating a form with unexpected `isVerified: true` ghost key.
7. **ID poisoning** — Document ID containing spaces, slashes, or >128 chars.
8. **Oversized field array** — Form containing >50 fields.
9. **Spoofed timestamps** — Submission or form setting `submittedAt`/`createdAt` to client clock.
10. **Immutable owner tampering** — Updating `ownerId` or `createdAt` on an existing form.
11. **Inactive form submission** — Creating a submission under a form with `isActive: false`.
12. **Forged sheet sync flag** — Public submission attempting `sheetSynced: true` on create.
