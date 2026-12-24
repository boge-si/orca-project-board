# Orca Project Board v0.3 Pre-Release Checklist

## 1. Automated Verification (CI & Local)
- [ ] `npm run check` passes without requiring `.orca/` (TypeScript strict mode).
- [ ] `npm test` passes (core linking, ID-primary + inferred title correlation, `readGit` rev-list isolation, `run-list` full pagination & truncation, `orca.cmd` shim resolution, layout schema & rollback compatibility).
- [ ] `npm run test:panel` passes (project switch clearing, stale-on-same-project failure banner + retry, first failure unavailable, partial module health, search focus preservation, queued refresh after editing, unsaved edit switch warning, revision conflict, Agents telemetry/filters/sorting, pure-SVG relationship graph cycles/orphans/large-graph/keyboard/focus restore).
- [ ] `npm run test:mcp` passes (privacy sentinels across all tools & new agent fields, `label()` allows `/api` titles while redacting `../` and OS paths, corrupt shared JSON fallback, atomic write/rename retry with zero leftover `.tmp` files, single-flight snapshot cache).
- [ ] `npm run build` produces clean `dist/project-board/` with zero extra/test files and keeps plugin ID `project-board` (`local.project-board` when installed locally).
- [ ] `npm run build:mcp` produces `dist/mcp/` and `dist/release/` matching `orca-plugin.json` version and release URL.

## 2. Live Host Smoke Checks (Strictly Read-Only)
- [ ] `npm run test:live` passes against a running local Orca instance (`>= 1.4.318`).
- [ ] Panel opens cleanly in Orca sidebar at 320px, 390px, 768px, and 1440px widths with no clipped labels or unexpected page horizontal overflow.
- [ ] Switching projects immediately clears the previous project's view (no cross-project flash).
- [ ] Same-project refresh failure retains cached data with last-success timestamp banner + retry; first load failure shows unavailable state distinct from empty project.
- [ ] Turning MCP sharing on writes `~/.orca-project-board/shared/<sha256>.json` containing only layout + schema/revision fields; turning sharing off deletes the file.
- [ ] Agents view toggles smoothly across all 3 views (`层级`, `关系图` pure inline SVG, and `卡片` flat grid) with identical matched ID sets, opens detail sheets on click/Enter/Space, and restores focus on `Esc`.
- [ ] MCP freshness timestamps verified: `collectedAt` (CLI snapshot collection time), `layoutUpdatedAt` (shared file mtime or `null` when automatic/disabled), `evaluatedAt` (current projection evaluation time), and `updatedAt` (`max(collectedAt, layoutUpdatedAt)` — note `updatedAt` falls back to `collectedAt` if sharing is disabled during the 5s collect cache window).

## 3. Security, Privacy & Platform Checks
- [ ] Strictly read-only toward Orca, Git, and bots (zero mutating CLI/Git commands; zero new runtime plugin dependencies).
- [ ] Recorded tokens only — missing tokens display as `—` / `未记录` and no cost estimates are computed.
- [ ] MCP responses never leak chat text, prompts, tool inputs, task results, raw filesystem paths, `dirtyFiles`, or session IDs.
- [ ] Windows NTFS note verified in README/MCP docs: POSIX permission bits `0o700`/`0o600` apply on Unix/macOS and are ignored on Windows NTFS (where Windows user-profile ACLs govern access).

## 4. Schema Compatibility & Release Upload Gate
- [ ] `orca-plugin.json` version, MCP tarball URL, and `mcp/server.ts` server version are identical (`0.3.0`).
- [ ] v0.2 layout JSON (no `schemaVersion`/`revision`) upgrades seamlessly in v0.3.
- [ ] v0.3 layout JSON (`schemaVersion: 1`, `revision`) remains readable if rolled back to v0.2 `readLayout`.
- [ ] `.orca/`, `node_modules/`, and `dist/` remain untracked and unmodified in git.
- [ ] **GitHub Release Upload Gate (MUST pass BEFORE triggering `.github/workflows/publish-mcp.yml`)**:
  1. Create annotated tag `v0.3.0` and GitHub Release `v0.3.0` with all three built artifacts from `dist/release/`: `orca-project-board-mcp-0.3.0.tgz`, `orca-project-board-mcp-0.3.0.mcpb`, and `server.json`.
  2. Verify all three release download URLs return final **HTTP 200** following redirects (`curl -fsIL`), verify `.mcpb` SHA-256 matches `server.json`, and smoke-test `npx --yes <tgz-url>` startup + all 7 tools.
  3. Only after HTTP 200 & SHA-256 verification pass, manually dispatch `.github/workflows/publish-mcp.yml` for tag `v0.3.0`.
