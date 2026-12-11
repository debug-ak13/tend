# Master roadmap and completion ledger

Requirements are defined in [PRODUCT-REQUIREMENTS.md](PRODUCT-REQUIREMENTS.md). Findings come
from [PHASE-00-AUDIT.md](PHASE-00-AUDIT.md).

Statuses:

- `NOT_STARTED`
- `IN_PROGRESS`
- `IMPLEMENTED`: the code exists, but there is no evidence yet.
- `VERIFIED`: a named test or command passed on this branch.
- `BLOCKED_EXTERNAL`

Code that already existed starts as `IMPLEMENTED`, not `VERIFIED`.

_Ledger opened at Phase 0. It is updated as each phase lands._

| ID  | Requirement                    | Status           | Evidence |
| --- | ------------------------------ | ---------------- | -------- |
| R1  | Public report form             | IMPLEMENTED      |          |
| R2  | Rate limits                    | IMPLEMENTED      |          |
| R3  | No personal data in audit      | IMPLEMENTED      |          |
| R4  | Category and language          | IMPLEMENTED      |          |
| R5  | Duplicate check across pages   | IN_PROGRESS      |          |
| R6  | Follow-up questions            | IMPLEMENTED      |          |
| R7  | Issue, fix, reply              | IMPLEMENTED      |          |
| R8  | Untrusted model output         | IMPLEMENTED      |          |
| R9  | Triage retries                 | IMPLEMENTED      |          |
| R10 | Approval required              | IMPLEMENTED      |          |
| R11 | Edit before approval           | IMPLEMENTED      |          |
| R12 | Never merge or close           | IMPLEMENTED      |          |
| R13 | Fix committed as reviewed      | IMPLEMENTED      |          |
| R14 | Retry a failed action          | NOT_STARTED      |          |
| R15 | Replies stored                 | IMPLEMENTED      |          |
| R16 | Audit everything               | IMPLEMENTED      |          |
| R17 | Sign-in                        | IMPLEMENTED      |          |
| R18 | Real sign-out                  | NOT_STARTED      |          |
| R19 | Security headers and CSP       | IN_PROGRESS      |          |
| R20 | Secrets                        | IMPLEMENTED      |          |
| R21 | Public dashboard hides details | IMPLEMENTED      |          |
| R22 | Provider interface             | IMPLEMENTED      |          |
| R23 | Provider retries               | NOT_STARTED      |          |
| R24 | Fallback provider              | NOT_STARTED      |          |
| R25 | Provider contract tests        | IN_PROGRESS      |          |
| R26 | One guarded repository         | IMPLEMENTED      |          |
| R27 | GitHub limits and outages      | NOT_STARTED      |          |
| R28 | GitHub contract tests          | NOT_STARTED      |          |
| R29 | Docker                         | IMPLEMENTED      |          |
| R30 | Safe migrations                | IMPLEMENTED      |          |
| R31 | Backup and restore             | IMPLEMENTED      |          |
| R32 | Health check                   | IMPLEMENTED      |          |
| R33 | Clean worker stop              | NOT_STARTED      |          |
| R34 | CI                             | IN_PROGRESS      |          |
| R35 | Evaluation                     | IN_PROGRESS      |          |
| R36 | Accessibility                  | IN_PROGRESS      |          |
| R37 | Performance                    | NOT_STARTED      |          |
| R38 | Dashboard paging               | NOT_STARTED      |          |
| R39 | Documentation                  | IN_PROGRESS      |          |
| R40 | Licence                        | IMPLEMENTED      |          |
| X1  | Real GitHub API                | BLOCKED_EXTERNAL |          |
| X2  | Real Anthropic API             | BLOCKED_EXTERNAL |          |
| X3  | 7B evaluation on a GPU         | BLOCKED_EXTERNAL |          |
| X4  | Native Linux host              | BLOCKED_EXTERNAL |          |
| X5  | Screen reader                  | BLOCKED_EXTERNAL |          |
