# Phase 4: GitHub security configuration

| Step   | Command                                                               | Result                    |
| ------ | --------------------------------------------------------------------- | ------------------------- |
| Before | `gh api repos/debug-ak13/tend/private-vulnerability-reporting`        | `{"enabled":false}`       |
| Enable | `gh api -X PUT repos/debug-ak13/tend/private-vulnerability-reporting` | `HTTP/2.0 204 No Content` |
| After  | `gh api repos/debug-ak13/tend/private-vulnerability-reporting`        | `{"enabled":true}`        |

Done on 2026-12-11 with the repository owner's `gh` login (admin on the repository). No other
setting was changed. `SECURITY.md` already tells reporters to use the **Security** tab, **Report
a vulnerability**, which this setting provides.

## Re-check after both merges (2026-12-11, 14:50 +02:00)

Read-only; no setting was changed.

| Setting or check                                                        | Result                                                     |
| ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| Private vulnerability reporting                                         | enabled                                                    |
| Secret scanning; push protection                                        | enabled; enabled                                           |
| Open secret-scanning alerts                                             | 0                                                          |
| Dependabot alerts (`gh api repos/debug-ak13/tend/vulnerability-alerts`) | disabled (404)                                             |
| Dependabot security updates                                             | disabled                                                   |
| Code scanning                                                           | no analysis configured                                     |
| Branch protection on `main`; rulesets                                   | none; 0                                                    |
| Merged branches `completion/phases-0-12`, `completion/remaining-local`  | trees identical to `43edc0a` and `d579c7d`; nothing unique |

Left for the owner, because each changes a repository setting or deletes something:

- **Turn on Dependabot alerts** (Settings → Advanced Security). The CI already runs `npm audit`;
  alerts would also flag advisories published after a merge.
- **Protect `main`** only if direct pushes stop being part of the workflow: `main` takes direct
  pushes by design ([DECISIONS](../../execution/DECISIONS.md), E4), and a required check would
  change that.
- **Delete the two merged branches** (`gh api -X DELETE repos/debug-ak13/tend/git/refs/heads/<name>`).
- **Delete `debug-ak13/tend-write-validation`**: private, archived, one `README.md`, a closed
  issue #1 and a closed pull request #2, description "Safe to delete". Nothing in it needs
  keeping. Deleting needs the `delete_repo` scope, which the current `gh` login lacks:
  `gh auth refresh -h github.com -s delete_repo`, then
  `gh repo delete debug-ak13/tend-write-validation --yes`.
