# Blockers

Things this work could not do, why, and the smallest action that would unblock each. None of
them stops the release candidate; each limits what can be claimed about it.

| #   | Blocked item                       | Cause                                                                                                               | Minimum action to unblock                                                                                  |
| --- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| B1  | Run against the real GitHub API    | No GitHub token for a demo repository; this work is not allowed to create one or to call GitHub for Tend's actions. | The maintainer creates `tend-demo-app` and a fine-grained token for it, then runs the steps in the README. |
| B2  | Anthropic provider called for real | Paid API; spending is out of scope.                                                                                 | The maintainer runs one report with their own key, if they want that provider checked.                     |
