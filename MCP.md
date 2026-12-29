# Orca Project Board MCP

A local, read-only stdio server for Orca Desktop. It works without a board window or a hosted service. It needs a running local Orca instance (tested on 1.4.318 for Windows), a working Orca CLI and Git. The extension never needs GitHub credentials or an API key to query your projects.

## Local development build 0.5.0

The local build reads the server version from `orca-plugin.json` and prepares matched TGZ and MCPB artifacts for later review. The download URL is reserved for release. Keep the current server and permissions until the matching artifacts are published and approved. Reports, manual links, suppressed sources, group lookups, dispatch identity tracing and avatar data remain local to the panel. The connection examples below refer to the published version.

## Connect a client

Use one of these options.

- In Orca, enable **orca-project-board** under Settings → MCP servers → From plugins after installing the [board](README.md).
- In an MCPB client, install [the v0.3.3 bundle](https://github.com/boge-si/orca-project-board/releases/download/v0.3.3/orca-project-board-mcp-0.3.3.mcpb) from GitHub Releases.
- For a client that can launch npx, use the [JSON example in the README](README.md). Node.js 20+ is required. npx downloads the pinned tarball before launching the server.
- For a local Node installation without npx, extract the MCPB ZIP archive into a dedicated folder. Use the absolute path to its `server.mjs` file as the only argument to Node. Example for Windows follows.

```json
{
  "mcpServers": {
    "orca-project-board": {
      "command": "node",
      "args": ["C:/Tools/orca-project-board/server.mjs"]
    }
  }
}
```

If the Orca CLI is outside PATH, set `ORCA_CLI_COMMAND` in the server environment to the full path of the Orca executable. The default Windows installation is detected automatically. Registry name is `io.github.boge-si/orca-project-board`.

## Query tools

Start with `list_projects`. Pass a returned `projectId` to the other tools. Lists take optional `offset` and `limit` (default 50, range 1–100). Continue with `nextOffset` until it is null. IDs are opaque references. Use them to join resources, never as filesystem paths.

| Tool | Result |
| --- | --- |
| `list_projects` | Visible local projects and project IDs |
| `get_project_overview` | Counts, completion rate, dispatches and attention items |
| `list_milestones` | Automatic and optionally shared local milestones with progress |
| `list_tasks` | Task titles, status, dependencies, dispatch count and references |
| `list_agents` | Session relationships, providers, available models, liveness/stage/tool/attention telemetry, updated time and linked task IDs (no names or chat text) |
| `list_worktrees` | Branches, terminal counts, changes and local Git divergence |
| `get_project_alerts` | Decisions, blockers, overdue milestones and worktree reminders by target ID |

`list_agents` marks active or waiting group chat sessions and their observed subagents with `source: "group-chat"`. Sessions linked through a unique project origin have `worktreeId: null`. Their `parentId` values use the same project-local references as other agents. These records do not increase task or dispatch counts.

Example request for an assistant: “List my local projects, then show the blocked tasks and unmerged worktrees for the project I select.” Results are live snapshots. If `partial` is true, some data was unavailable. Do not treat missing results as a confirmed zero. A null Git summary may indicate a folder workspace or an unreadable checkout.

## Privacy and control

Only grant access to trusted clients. Every connected client can query all visible local projects and read titles, branches, providers, status and relationships. Titles can contain confidential information. Clients may forward tool results to model providers. No tool accepts arbitrary shell commands or paths. No tool returns chat messages, task result bodies, file lists, absolute workspace paths or raw terminal output. The server uses stdio and provides no network listener or project mutation tools.

The server uses automatic milestones by default. To include manual grouping, turn on sharing for that project on the board's Milestones tab. The board writes a per-project copy under `~/.orca-project-board/shared/` containing only group names, ordering, assigned task IDs, due dates, acceptance flags and optional `schemaVersion`/`revision` metadata (written atomically via unique temp file + retry rename; corrupt JSON gracefully degrades to automatic milestones with a warning instead of crashing). Note that POSIX file mode bits (`0o700`/`0o600`) apply on Unix/macOS and are ignored on Windows NTFS, where access is controlled by Windows user-profile ACLs. Disable sharing before uninstalling to remove the copy. Client history is managed separately by each client.

## 时间与范围

任务的 createdAt、updatedAt 和 completedAt，里程碑的 createdAt、updatedAt、closedAt 和 acceptedAt 均为 UTC ISO 时间，缺失返回 null。due 保留日历日期。accepted 仅表示本地分组被明确标记验收，自动事项完成不会自动获得验收标记。任务结果和事项结论仍不经 MCP 返回。
