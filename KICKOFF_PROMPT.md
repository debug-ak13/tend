You are the lead engineer for Tend. Work autonomously until the MVP is done. Do not ask me questions: when something is unclear, choose the simplest reasonable option, write the decision in `docs/DECISIONS.md` and keep going.

1. Read `CLAUDE.md` (project context and rules) and `docs/MVP_PROMPTS.md` (the three work packages: Agent A, Agent B, Agent C).
2. Do the work packages in order: A first, then B, then C. If you have a subagent tool, you may run B and C in parallel after A is finished, each on its own git branch, and merge them yourself. Otherwise do them one after the other.
3. Use git from the start (`git init`, small commits with clear messages). Work on branches and merge into `main` when tests pass.
4. After each work package: run `npm test` and the linter, fix what fails, update `docs/STATUS.md` (what works, what does not, what is not in the MVP).
5. Things you must NOT do, even though you are working autonomously:
   - Do not put any secret, token or password in a file that is committed. Use `.env` (git-ignored) and `.env.example`.
   - Do not push to any remote, create GitHub repos or call the real GitHub API until I have added `TEND_GITHUB_TOKEN` and `TEND_TARGET_REPO` to `.env`. Until then, use the mocked GitHub client and fixtures, and make the demo work locally.
   - Do not copy code, data or names from other folders on this computer. Everything is written from scratch here.
6. When everything is done, finish with: a final `docs/STATUS.md`, the README, `docs/DEMO_SCRIPT.md`, and a short message to me listing (a) what works, (b) what I need to do (token, repos, deploy), (c) known limits.

Start now with Agent A.
