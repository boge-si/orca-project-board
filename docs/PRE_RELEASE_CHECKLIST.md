# Orca Project Board v0.5.0 Pre-Release Checklist

## 1. Automated Verification (CI & Local)
For v0.5.0, use the [cockpit runbook](board-85-guide.md) and [independent regression map](../tests/board85-qa/REVISION.md) alongside these checks. The legacy scripts exercise the previous single-project entry point, navigation breakpoints, banners and result text. Keep their raw failures separately. Confirm each replacement assertion against the production UI and verify that private fields are absent. A legacy failure without a verified replacement still requires investigation.

- [ ] Run `scripts/check85.mjs` on the clean release commit. Verify the packaged four tabs, settings, project switching, three collaboration views, branch occupancy and decision handling. Run the independent contract, evidence, migration, gates, MCP gates, browser and artifact checks.
- [ ] Test the packaged preview with `tests/board85-layout.mjs`, `tests/board85-team-graph.mjs` and `tests/board85-team-focus.mjs`. Verify multi-root connectors, keyboard selection during resizing, short-screen report actions, contrast and zoom.
- [ ] `npm run check` passes without requiring `.orca/` (TypeScript strict mode).
- [ ] `npm test` passes (core linking, ID-primary + inferred title correlation, `readGit` rev-list isolation, `run-list` full pagination & truncation, `orca.cmd` shim resolution, layout schema & rollback compatibility).
- [ ] `npm run test:panel` passes (project switch clearing, stale-on-same-project failure banner + retry, first failure unavailable, partial module health, search focus preservation, queued refresh after editing, unsaved edit switch warning, revision conflict, Agents telemetry/filters/sorting, pure-SVG relationship graph cycles/orphans/large-graph/keyboard/focus restore).
- [ ] `npm run test:mcp` passes (privacy sentinels across all tools & new agent fields, `label()` allows `/api` titles while redacting `../` and OS paths, corrupt shared JSON fallback, atomic write/rename retry with zero leftover `.tmp` files, single-flight snapshot cache).
- [ ] `npm run build` produces clean `dist/project-board/` with zero extra/test files and keeps plugin ID `project-board` (`local.project-board` when installed locally).
- [ ] `npm run build:mcp` produces `dist/mcp/` and `dist/release/` matching `orca-plugin.json` version and release URL.

- [ ] Run the board59, board71 and board79 suites, compare previous committed readers via `scripts/compare79.mjs`, and inspect isolated browser results including both link orders and 16 execution avatars.
- [ ] Follow [the board 81 runbook](board-81-guide.md) and [independent QA](../tests/board81-qa.md) against the same commit. Verify both navigation breakpoints at 520/521 and 959/960, 200% text, keyboard and scroll restoration, browser fullscreen and a frame denying fullscreen.
- [ ] Verify portfolio loading, partial data and project drill-down with the integrated data worker. Check that a report copies only after an explicit click and that a superseded preview cannot be copied.

## 2. Live Host Smoke Checks (Read-only unless explicitly isolated)
- [ ] `npm run test:live` passes against a running local Orca instance (`>= 1.4.318`).
- [ ] Panel opens cleanly in Orca sidebar at 320px, 390px, 768px, and 1440px widths with no clipped labels or unexpected page horizontal overflow.
- [ ] Switching projects immediately clears the previous project's view (no cross-project flash).
- [ ] Same-project refresh failure retains cached data with last-success timestamp banner + retry; first load failure shows unavailable state distinct from empty project.
- [ ] In a separate disposable profile only, turning MCP sharing on writes `~/.orca-project-board/shared/<sha256>.json` containing only layout + schema/revision fields; turning sharing off deletes the file.
- [ ] Agents view toggles smoothly across all 3 views (`层级`, `关系图` responsive parent links, and `卡片` grouped grid) with identical matched ID sets, opens detail sheets on click/Enter/Space, and restores focus on `Esc`.
- [ ] MCP freshness timestamps verified: `collectedAt` (CLI snapshot collection time), `layoutUpdatedAt` (shared file mtime or `null` when automatic/disabled), `evaluatedAt` (current projection evaluation time), and `updatedAt` (`max(collectedAt, layoutUpdatedAt)` — note `updatedAt` falls back to `collectedAt` if sharing is disabled during the 5s collect cache window).

## 3. Security, Privacy & Platform Checks
- [ ] Strictly read-only toward Orca, Git, and bots (zero mutating CLI/Git commands; zero new runtime plugin dependencies).
- [ ] Recorded tokens only — missing tokens display as `—` / `未记录` and no cost estimates are computed.
- [ ] MCP responses never leak chat text, prompts, tool inputs, task results, raw filesystem paths, `dirtyFiles`, or session IDs.
- [ ] Windows NTFS note verified in README/MCP docs: POSIX permission bits `0o700`/`0o600` apply on Unix/macOS and are ignored on Windows NTFS (where Windows user-profile ACLs govern access).

## 4. Schema Compatibility & Release Upload Gate
- [ ] Confirm the original cross-session incident on the affected machine, verify a same-ID upgrade and rollback with backups, and obtain approval for publication. A development worktree alone does not isolate Orca storage.
- [ ] `orca-plugin.json` version, MCP tarball URL, and the server version imported by `mcp/server.ts` are identical (`0.5.0`).
- [ ] v0.2 layout JSON (no `schemaVersion`/`revision`) upgrades seamlessly in v0.3.
- [ ] v0.3 layout JSON (`schemaVersion: 1`, `revision`) remains readable if rolled back to v0.2 `readLayout`.
- [ ] `.orca/`, `node_modules/`, and `dist/` remain untracked and unmodified in git.
- [ ] **GitHub Release Upload Gate (MUST pass BEFORE triggering `.github/workflows/publish-mcp.yml`)**:
  1. After explicit release approval, create annotated tag `v0.5.0` and GitHub Release `v0.5.0` with `orca-project-board-mcp-0.5.0.tgz`, `orca-project-board-mcp-0.5.0.mcpb`, and `server.json` from `dist/release/`.
  2. Verify all three release download URLs return final **HTTP 200** following redirects (`curl -fsIL`), verify `.mcpb` SHA-256 matches `server.json`, and smoke-test `npx --yes <tgz-url>` startup + all 7 tools.
  3. Only after HTTP 200 & SHA-256 verification pass, manually dispatch `.github/workflows/publish-mcp.yml` for tag `v0.5.0`.
