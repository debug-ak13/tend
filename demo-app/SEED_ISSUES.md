# Seed issues and planted bugs

This app is the demo target for Tend. It is meant to be pushed as its own public
repository, `tend-demo-app`.

## Planted bugs

All three are in `src/events.js`, and each has a failing test in `test/events.test.js`.

| #   | Bug                                                                                        | Who notices it                                         |
| --- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| 1   | `sortByDate` compares `DD/MM/YYYY` strings as text, so 03/02 comes before 20/01.           | A Greek reporter: "the events are in the wrong order". |
| 2   | `upcoming` compares the event's midnight with "now", so today's events vanish after 00:00. | "The event I'm going to tonight is not on the list."   |
| 3   | `search` is case- and accent-sensitive: "αγορα" does not find "Λαϊκή Αγορά".               | Already reported as an existing issue (see below).     |

## Existing issues

`seed-issues.json` lists four issues that should exist before the demo, so that Tend can
show duplicate detection (a new report about bug 3 should be matched to the first one).

1. Search does not find events when I type without accents (bug 3)
2. Add a button to save an event to my calendar (feature request)
3. Show the address on a map (feature request)
4. Footer text is too light to read on some phones (accessibility)

In Tend's local mode these are loaded automatically. For a real GitHub repository, create
them once with:

```sh
GITHUB_TOKEN=... GITHUB_REPO=owner/tend-demo-app node scripts/create-seed-issues.mjs --yes
```

Without `--yes` the script only prints what it would do.
