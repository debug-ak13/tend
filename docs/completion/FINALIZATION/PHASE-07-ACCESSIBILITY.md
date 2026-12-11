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

## Defects

No defects found. One limit noted: on the dashboard, a report not yet triaged is
shown in its original language without a `lang` attribute, because its language is only known
after triage; once triaged the row shows Tend's English summary, and the report page marks the
original text with the detected language.

## Manual procedure (X5)

Follow "Manual screen-reader check" in [ACCESSIBILITY.md](../../ACCESSIBILITY.md): about
15 minutes with NVDA and Firefox or Chrome on Windows, or VoiceOver and Safari on macOS or iOS,
covering the report form (including an error), sign-in, the dashboard table and approving an
action. Record the screen reader, browser, date and any problem in ACCESSIBILITY.md.
