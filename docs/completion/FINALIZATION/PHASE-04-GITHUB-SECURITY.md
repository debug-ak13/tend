# Phase 4: GitHub security configuration

| Step   | Command                                                               | Result                    |
| ------ | --------------------------------------------------------------------- | ------------------------- |
| Before | `gh api repos/debug-ak13/tend/private-vulnerability-reporting`        | `{"enabled":false}`       |
| Enable | `gh api -X PUT repos/debug-ak13/tend/private-vulnerability-reporting` | `HTTP/2.0 204 No Content` |
| After  | `gh api repos/debug-ak13/tend/private-vulnerability-reporting`        | `{"enabled":true}`        |

Done on 2026-12-11 with the repository owner's `gh` login (admin on the repository). No other
setting was changed. `SECURITY.md` already tells reporters to use the **Security** tab, **Report
a vulnerability**, which this setting provides.
