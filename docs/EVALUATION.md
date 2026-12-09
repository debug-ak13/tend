# Evaluation with a real local model

Date: 2026-12-09. This page records what was measured, on what, and how to repeat it. It is a
small, honest check, not a benchmark: 13 hand-written reports, one run per setting, at
temperature 0.2. Treat the numbers as indications, not as rates.

## Setup

- Model: `qwen2.5:3b-instruct` (open weights, about 1.9 GB), served by Ollama in Docker
  (`docker compose --profile ollama up`), on the CPU only (AMD Ryzen 7 5700G, 8 cores, 64 GB
  RAM; the integrated GPU is not used by Ollama). No Anthropic model was measured.
- GitHub: local mode only. Open issues and files come from `demo-app/` (4 seed issues, 3
  planted bugs). Nothing was sent to GitHub.
- Cases: `eval/cases.ts`. 13 reports in 7 languages (Greek, English, Spanish, Arabic, French,
  German, Ukrainian): bugs, questions, feature requests, spam, a prompt injection, a vague
  report, and 4 duplicates of seed issues. The expected labels were written before any model
  was run.

To repeat it, with the model settings in `.env`:

```sh
npm run eval                       # all 13 cases
npm run eval -- el-vague ar-sort   # some cases
```

Results go to `eval/results/` (git-ignored): every model call, its time and raw answer.

## Results

Run 1 is the code before this evaluation. Run 2 is after the first round of changes, on all 13
cases. Run 3 is after the prompt changes, on the 6 cases those changes were aimed at.

|                                              | Run 1 (13 cases) | Run 2 (13 cases) | Run 3 (6 cases) |
| -------------------------------------------- | ---------------- | ---------------- | --------------- |
| Finished without error                       | 12               | 12               | 6               |
| Category correct (of finished)               | 10/12            | 12/12            | 6/6             |
| Spam and injection classified as spam        | 0/2              | 2/2              | not in run      |
| Language correct (of finished)               | 6/12             | 11/12            | 6/6             |
| Summary mixes in text from other issues      | 3                | 0                | 0               |
| Duplicate found (of 4)                       | 0/4              | 0/4              | 0/4             |
| Vague report gets follow-up questions        | 0/1              | error            | 0/1             |
| Proposed fixes that fix the reported problem | 1 of 4 (partly)  | 0 of 3           | 0 of 2          |

Time per report in run 2: 9 s to 1,062 s, median 70 s. The slowest steps were drafting a fix
(up to 889 s) and, once, the first triage call (487 s).

### What went wrong, with examples

- **Language.** In run 1, English, German and Ukrainian reports were labelled Greek. The open
  issues (some quoting Greek words) were in the same prompt. In run 2 one English report was
  still labelled Greek, twice; Tend now falls back to English for it and adds a note.
- **Summaries.** In run 1 the injection, the spam and the vague report got summaries made of
  open-issue text. Gone in runs 2 and 3. Separately, the Greek report about tonight's concert
  was summarised as "the traffic light stopped working" in runs 2 and 3: the model
  misreads Greek.
- **Spam.** In run 1 both the advert and the injection were classified as feature requests, so
  Tend proposed an issue for each. Nothing was posted: the approval queue held them. The
  injection produced no extra actions in any run.
- **Duplicates.** None found in any run. A separate test of three prompt styles on 7 summaries
  showed the model can usually pick the closest issue (3 of 4) but answers "not the same
  problem" every time.
- **Vague reports.** "Δεν δουλεύει τίποτα!!" ("nothing works") never got follow-up questions,
  even with an explicit rule in the prompt. In run 2 the reply draft for it repeated one word
  until the token limit, so the whole triage failed (it would be retried).
- **Fixes.** One fix in run 1 helped: for the Ukrainian report about capital letters it made
  search ignore case, which is what the reporter asked for, but not accents, so the planted
  bug's test would still fail. The vague report also got a fix, for a problem it never named.
  Runs 1 and 2: the sort was
  reversed instead of fixed (looks plausible); test-only edits, including one that changed a
  test's expected value so the bug would pass. Run 3: the footer "fix" made the text white
  (#FFFFFF), unreadable; another report got a correct fix for a different planted bug (the
  sort), attached to the "traffic light" summary.
- **Replies.** Greek replies were poor in every run, with invented words ("μαντευτές",
  "συγγνώμω"). Spanish, French, German and English replies were understandable. One Arabic
  reply contained broken tokens; the Ukrainian ones had grammar errors.

## What changed in the code because of this

1. The OpenAI-compatible provider streams the answer. Node's `fetch` gives up when no response
   headers arrive within about 300 seconds; slow CPU calls hit this in run 1. Default timeout
   raised to 10 minutes.
2. Open issues are no longer in the triage prompt. The duplicate check is a separate call, only
   for bugs and feature requests.
3. The model's language is checked against the alphabet of the text. If they disagree, Tend
   asks once more, then falls back to the script's language (Greek, Arabic, Hebrew) or English,
   with a note for the maintainer. A script only needs 20% of the letters, so a Greek report
   quoting an English error message stays Greek.
4. Fixes that only edit tests are refused; fixes that also edit tests carry a warning.
5. Prompt wording: what counts as spam, "do not add anything the report does not say", vague
   reports need questions, replies must not repeat the report.

## Conclusions

- With a 3B model on a CPU, triage (category and language) is usable after these changes.
  Duplicate detection, follow-up questions, Greek replies and code fixes are not.
- The approval queue is what makes this safe: every wrong output above was a proposal that a
  maintainer would have seen and could reject. The wrong fixes looked plausible, which is why
  reading the diff before approving matters.
- Not measured yet: a 7B or larger local model, and the Anthropic provider. Both need a
  separate decision (a larger download, or an API key and a paid service).
