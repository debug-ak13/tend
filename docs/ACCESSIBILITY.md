# Accessibility

Tend's two audiences both need to use it without a mouse or a screen: reporters, who may be on a
phone or using a screen reader, and maintainers. The target is WCAG 2.2 level AA.

## What is in place

- Every page starts with a "Skip to content" link and has one `main` landmark. The dashboard also
  has a labelled navigation landmark.
- Every form field has a visible label. Errors are linked to their field with
  `aria-describedby` and `aria-invalid`. After a failed submit, focus moves to the first field
  with an error.
- The bot trap field on the report form cannot be reached with the keyboard and is hidden from
  screen readers.
- Status changes on the dashboard are announced through a polite live region.
- Focus is shown with a 3 px outline. Colour contrast passed Lighthouse's check on every page
  below. Text uses the system font: body text is 17 px. Secondary text is smaller: from 13.6 px (the audit log's details column) to 16.2 px for hints, notes and labels. This is below the usual 16 px for body text; it is kept for secondary information only, and it is a known point to review.
- Tables have captions and column headers. On narrow screens each cell shows its column name.
- A proposed code change is laid out as lines (`role="presentation"` on its table), so it is
  read in order rather than as a data table with a file name taken for a caption.
- Text in the reporter's language is marked with that language (`lang`): the report itself,
  and the reply and follow-up editors, so a screen reader reads them with the right voice.

## Automated checks (2026-12-11)

Lighthouse (through Chrome DevTools), on the production build in Docker:

| Page                      | Mode                                                 | Accessibility | Best practices | Failed audits                                                                                                       |
| ------------------------- | ---------------------------------------------------- | ------------- | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `/report`                 | navigation, mobile                                   | 100           | 96             | A missing `favicon.ico` (404). Fixed with an app icon; after rebuilding, 100 in every category and 0 failed audits. |
| `/dashboard/login`        | snapshot, desktop                                    | 100           | 100            | none                                                                                                                |
| `/dashboard`              | snapshot, desktop, signed in                         | 100           | 100            | none                                                                                                                |
| `/dashboard/reports/[id]` | snapshot, desktop, signed in, with a proposed action | 100           | 100            | none                                                                                                                |

A Lighthouse score of 100 means no automated rule failed. Automated rules find only some of
the problems that exist; they do not replace the manual check below.

Earlier keyboard checks of the report form are recorded in
[execution/TEST_EVIDENCE.md](execution/TEST_EVIDENCE.md) (P3).

## Manual screen-reader check (not done yet)

This needs a person with a screen reader; it takes about 15 minutes. Use NVDA with Firefox or
Chrome on Windows, or VoiceOver with Safari on macOS or iOS. Run Tend locally with the seed
reports (`npm run seed`).

1. **Report form** (`/report`).
   - Press Tab once. "Skip to content" is announced. Press Enter, and focus moves to the main
     content.
   - Tab through the form. Each field's label and "required" (description only) are read. The
     bot trap field is never reached.
   - Submit with a 3-character description. The error is read, and focus is on the description.
   - Submit a real report. The thank-you page title is read.
2. **Sign-in** (`/dashboard/login`). Submit a wrong password. The error is announced. Then sign in.
3. **Report list** (`/dashboard`).
   - With the screen reader's table commands, move through the table. Column headers are read
     with each cell.
   - The filter links are in a navigation region called "Filter reports by status".
4. **One report** (`/dashboard/reports/...`).
   - The headings list (NVDA: Insert+F7, VoiceOver: rotor) shows the report, "Tend's triage",
     "Proposed actions" and one heading per action.
   - Open "Edit before approving", change the text and save. The confirmation is read.
   - Approve an action. The new status is read.
5. **Zoom.** At 200 % browser zoom and at 320 px width, nothing is cut off and there is no
   sideways scrolling, except inside a code diff.

Record the screen reader, browser, versions, date and every problem found in
[execution/TEST_EVIDENCE.md](execution/TEST_EVIDENCE.md).
