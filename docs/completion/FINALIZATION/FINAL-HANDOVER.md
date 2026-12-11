# Final handover

This file is part of what gets merged, so it records the merge conditions and procedure; the
merge itself, the resulting commit on `main` and the post-merge checks are recorded on GitHub
(pull request #1) and in the closing report of this work.

## Merge gate

The merge is done only if all of these hold, checked immediately before merging:

1. Pull request #1 is open, base `main`.
2. The PR head is the finalization commit, which is the reviewed tree.
3. CI and Docker both finished with `success` on that exact head (no queued, skipped or
   cancelled runs).
4. No review comments or blocking findings are open.
5. `main` is still at `4d33fdd`, so the squash produces exactly the reviewed tree.

Merge method: squash, through the GitHub API with the head SHA pinned
(`PUT /repos/debug-ak13/tend/pulls/1/merge`, `merge_method=squash`, `sha=<head>`), so GitHub
refuses the merge if the branch moved. There is no branch protection to bypass.

## After the merge

- Check that the tree of the new `main` commit equals the tree of the reviewed head
  (`git diff <main> <head>` is empty).
- Keep `completion/phases-0-12` (not deleted) and the local `checkpoint/pre-finalization`.
- Do not deploy.

## Left for the owner

- X2: `validate:llm` with an Anthropic key. X3: `scripts/eval-gpu.sh` on an NVIDIA GPU. X5: the
  manual screen-reader check. Procedures: [PHASE-05](PHASE-05-API-VALIDATION.md),
  [PHASE-06](PHASE-06-GPU.md), [PHASE-07](PHASE-07-ACCESSIBILITY.md).
- Rotate any credential the lost `.env` held, if any ([PHASE-03](PHASE-03-SECURITY-INCIDENT.md)).
- Delete the archived throwaway repository `debug-ak13/tend-write-validation`.
- Optionally protect `main` and require the CI and Docker checks.
