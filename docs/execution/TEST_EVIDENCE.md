# Test evidence

Every check below was run by the assistant doing this work, on the build machine (Windows 11,
Node 26.15.0, npm 11.21.3, Docker 29.9.3), in a clean clone of `debug-ak13/tend`. Results are
copied from the command output. Automated tests mock the language model and GitHub unless a
row says otherwise.

## Baseline at `0fc5a38` (2026-12-10)

| Check                    | Command                      | Result                                                                                       |
| ------------------------ | ---------------------------- | -------------------------------------------------------------------------------------------- |
| Remote head              | `git ls-remote github`       | `refs/heads/main` = `0fc5a38`; no other branches or tags                                     |
| Install                  | `npm ci`                     | **Failed**: `gyp ERR! Could not find any Visual Studio installation to use` (better-sqlite3) |
| Install, scripts skipped | `npm ci --ignore-scripts`    | 184 packages, 47 s                                                                           |
| Typecheck                | `npm run typecheck`          | Pass, 17 s                                                                                   |
| Lint and format          | `npm run lint`               | Pass (ESLint; Prettier "All matched files use Prettier code style!")                         |
| Tests                    | `npm test`                   | core 9 files / 89 tests passed; web 1 file / 11 tests passed                                 |
| Production build         | `npm run build -w @tend/web` | Pass, 9 routes                                                                               |
| Dependency audit         | `npm audit`                  | `found 0 vulnerabilities`                                                                    |
| Secret scan              | `gitleaks git . --no-banner` | 21 commits scanned, `no leaks found`                                                         |
