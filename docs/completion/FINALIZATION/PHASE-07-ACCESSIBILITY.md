# Phase 7: accessibility and screen readers

## Screen reader: not run

No screen-reader output was heard or captured. NVDA is not installed. Windows Narrator is
present (`C:\Windows\System32\Narrator.exe`), but its speech cannot be observed by the tools
available to this work, so a Narrator pass would not produce evidence. **X5 stays open.**

## What was verified (2026-12-11)

Built web app (`next start`, production build of this branch) on `localhost:3007`, with a
throwaway data directory and password; Chrome through Chrome DevTools. The accessibility tree is
what screen readers read, so it was inspected directly (`take_snapshot`), along with the DOM.

| Area                     | Page                                    | Observed                                                                                                                                                                         |
| ------------------------ | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Landmarks and skip link  | all pages                               | "Skip to content" link first; `banner`, `navigation "Main"`, `main`                                                                                                              |
| Headings                 | report form, thanks, sign-in, dashboard | One `h1` per page with the page's purpose                                                                                                                                        |
| Page title on navigation | thanks, dashboard                       | Next's route announcer (`alert`, `aria-live=assertive`) announced "Thank you · Tend" and "Reports · Tend"                                                                        |
| Accessible names         | report form                             | Text box "What went wrong? (required)", with hint and language note as its description; "Your name (optional)"; "E-mail or phone (optional)" with its hint; button "Send report" |
| Language of parts        | report form                             | The Greek sentence is marked `lang="el"`                                                                                                                                         |
| Error, report form       | submitted with 1 character              | Focus moved to the text box; `aria-invalid="true"`; `aria-describedby` includes `text-error` ("Please describe the problem in at least 10 characters.")                          |
| Error, sign-in           | wrong password                          | Focus stays on the password box, `invalid`, description "That password is not right."; the message is a `role="alert"`                                                           |
| Workflow                 | report → thanks; sign-in → dashboard    | Both completed                                                                                                                                                                   |
| Dashboard table          | dashboard                               | Real `<table>` with caption "Reports, newest first" and `th scope="col"` headers                                                                                                 |
| Current location         | dashboard                               | `aria-current="page"` on "Reports"; the "All" filter is marked current                                                                                                           |
| Status updates           | dashboard                               | "Tend is working on this. The page updates by itself." is a polite `status` region                                                                                               |
| Keyboard                 | dashboard                               | Tab order: Skip to content, Tend, Reports, Audit log, Local GitHub, Report form, Sign out, New, Triaged… Every stop showed a 3 px solid outline                                  |

Earlier on this branch: Lighthouse accessibility 100 on four pages, and keyboard order on a
report page ([ACCESSIBILITY.md](../../ACCESSIBILITY.md)).

## Second automated pass (2026-12-11, 13:33–13:40 +02:00)

Production build of `completion/remaining-local` (from `main` at `43edc0a`), `next start` on
`localhost:3007`, `TEND_PUBLIC_DASHBOARD=true`, a throwaway data directory seeded with five
reports so every state appears: three pending actions with a code change (Greek report), a
follow-up question (`needs_info`), an executed issue and a failed draft pull request with
"Try again", an untriaged Greek report, and a rejected spam reply. Chrome DevTools, signed out
(visitor view) and signed in.

- **DOM script on every page** (home, `/report`, sign-in, dashboard and `?status=needs_info`,
  all four report pages, audit log, local GitHub, a 404): duplicate ids, broken
  `aria-describedby`/`aria-labelledby`/`aria-controls` targets, controls without a name, `h1`
  count and skipped heading levels, landmarks, positive `tabindex`, table captions and header
  scope, Greek text outside `lang="el"`, live regions, dialogs. No duplicate ids, broken
  references, unnamed controls, skipped levels or positive `tabindex` on any page. One `main` and
  one `h1` on each. No `dialog` or `confirm()` exists, so there is no focus trap to test.
- **Target size (WCAG 2.2, 2.5.8):** several text links are 21–22 px high. Each was checked
  against the spacing exception (a 24 px circle centred on it touches no other target): all pass
  on the dashboard, the filters and the audit log. One hit on a report page was a text box
  inside a closed "Edit before approving" section, which is not shown, so not a real target.
- **Keyboard** on the report page with three pending actions: Tab order was Skip to content,
  Tend, the four navigation links, Sign out, All reports, Reject this report, Edit before
  approving (opened with Enter), Issue title, Issue text, Labels, Save changes, Approve, Reject,
  the code change region, the next Edit before approving. Every stop showed a 3 px solid
  outline.
- **Lighthouse accessibility:** 100 on the audit log and local GitHub pages (desktop), the
  `needs_info` report page (mobile), the pending-actions report page (desktop, signed out and
  signed in). One failed audit, on the report page with the failed pull request (mobile):
  `table-fake-caption`, see below.

## Defects

Two found in this pass, both fixed:

1. **The code change was exposed as a data table.** Its first row (the file name) spans both
   columns, so axe/Lighthouse read it as a fake caption, and screen readers would offer table
   navigation over lines of code. Fix: `role="presentation"` on the table in
   `apps/web/components/DiffView.tsx`; the region, its name and the "removed:"/"added:" words
   stay. After rebuilding: Lighthouse 100 with no failed audits on that page.
2. **Reply editors had no language.** The reply and follow-up text boxes hold text in the
   reporter's language (Greek in the seeded report) but inherited `lang="en"`, so a screen
   reader would read Greek with an English voice. The preview above them already had the right
   `lang`. Fix: `lang` from the payload's language on those text boxes in
   `apps/web/components/ActionControls.tsx`. After rebuilding: `text:el` on the Greek report,
   `text:en`/`questions:en` on the English one.

Regression tests: `apps/web/test/web.test.ts` ("lays out a diff as plain lines") and
`apps/web/test/report-page.test.ts` (the reply text box has `lang="el"`). Both fail when the fix
is undone and pass with it. A code reviewer found no issues in the diff.

Limits kept, not defects: a report not yet triaged is shown on the dashboard without a `lang`
attribute, because its language is only known after triage; once triaged the row shows Tend's
English summary. The reporter's name is shown without a language mark; names are exempt from
WCAG 3.1.2.

## Manual procedure (X5)

Follow "Manual screen-reader check" in [ACCESSIBILITY.md](../../ACCESSIBILITY.md): about
15 minutes with NVDA and Firefox or Chrome on Windows, or VoiceOver and Safari on macOS or iOS,
covering the report form (including an error), sign-in, the dashboard table and approving an
action. Record the screen reader, browser, date and any problem in ACCESSIBILITY.md.
