// Degraded-state, telemetry, cycle, orphan, and large-graph fixtures for v0.3 tests.

export function makeDegradedSnapshot(overrides = {}) {
  const now = Date.now()
  const base = {
    project: { id: 'proj-deg', name: '降级测试项目', path: 'C:/private/proj-deg', kind: 'git', remote: 'github.com/org/private' },
    updated: now,
    updatedAt: new Date(now).toISOString(),
    warnings: ['机器人读取失败', '会话统计范围不完整（单工作区最多读取 100 条）', '工作区 Git 状态部分不可用'],
    degraded: true,
    partial: true,
    historyTruncated: true,
    layoutCorrupt: false,
    modules: {
      worktrees: { ok: true, partial: false, updatedAt: now },
      agents: { ok: true, partial: false, updatedAt: now },
      orchestration: { ok: true, partial: true, updatedAt: now },
      bots: { ok: false, partial: false, updatedAt: null, error: '机器人读取失败' },
      git: { ok: true, partial: true, updatedAt: now },
      history: { ok: true, partial: true, updatedAt: now }
    },
    items: [],
    tasks: [
      {
        id: 'task-1',
        run: 'run-1',
        runName: '编排运行',
        name: 'Fix /api/v1/users timeout',
        status: 'dispatched',
        deps: [],
        ownerIds: [],
        agentId: 'agent-main',
        agentLinkSource: 'id',
        agentLinkInferred: false,
        space: 'proj-deg::C:/private/proj-deg',
        spaceName: 'main',
        historical: false,
        current: 'disp-2',
        created: '2026-12-24T01:00:00Z',
        finished: '',
        result: 'SENSITIVE_RESULT_BODY',
        coordinator: 'ChatGpt',
        attempts: [
          { id: 'disp-1', task: 'task-1', run: 'run-1', space: 'proj-deg::C:/private/proj-deg', agent: 'codex', model: 'old-model', state: 'failed' },
          { id: 'disp-2', task: 'task-1', run: 'run-1', space: 'proj-deg::C:/private/proj-deg', agent: 'codex', model: 'gpt-5-codex', state: 'in_progress', role: 'worker', liveness: 'live', stage: 'working', attention: { requiresAction: true, categories: ['approval_needed'], reason: '等待批准' }, nextAction: 'approve' }
        ]
      },
      {
        id: 'task-inferred',
        run: 'run-1',
        runName: '编排运行',
        name: '整理文档',
        status: 'completed',
        deps: ['task-1'],
        ownerIds: [],
        agentId: 'agent-sub',
        agentLinkSource: 'title_inferred',
        agentLinkInferred: true,
        space: 'proj-deg::C:/private/proj-deg-wt2',
        spaceName: 'wt2',
        historical: false,
        current: 'disp-3',
        created: '2026-12-24T02:00:00Z',
        finished: '2026-12-24T02:10:00Z',
        result: '',
        coordinator: 'ChatGpt',
        attempts: [
          { id: 'disp-3', task: 'task-inferred', run: 'run-1', space: 'proj-deg::C:/private/proj-deg-wt2', agent: 'claude', model: 'claude-sonnet', state: 'succeeded' }
        ]
      }
    ],
    trees: [
      {
        id: 'proj-deg::C:/private/proj-deg',
        name: 'main',
        branch: 'main',
        path: 'C:/private/proj-deg',
        main: true,
        state: 'active',
        updated: now - 30000,
        terminals: 2,
        bot: 'ChatGpt',
        parent: '',
        git: {
          base: 'main',
          upstream: 'origin/main',
          ahead: 1,
          behind: 0,
          localAhead: null,
          localBehind: null,
          changes: 16,
          dirtyFiles: Array.from({ length: 12 }, (_, i) => `src/file-${i + 1}.ts`),
          divergenceUnavailable: false
        }
      },
      {
        id: 'proj-deg::C:/private/proj-deg-wt2',
        name: 'wt2',
        branch: 'feat/v0.3',
        path: 'C:/private/proj-deg-wt2',
        main: false,
        state: 'inactive',
        updated: now - 90000000,
        terminals: 0,
        bot: '',
        parent: 'proj-deg::C:/private/proj-deg',
        git: {
          base: 'main',
          upstream: '',
          ahead: null,
          behind: null,
          localAhead: null,
          localBehind: null,
          changes: 2,
          dirtyFiles: ['README.md', 'panel.js'],
          divergenceUnavailable: true
        }
      }
    ],
    agents: [
      {
        id: 'agent-main',
        parent: 'coord-1',
        name: '主执行会话',
        provider: 'codex',
        state: 'working',
        session: 'PRIVATE_SESSION_1',
        workspace: 'proj-deg::C:/private/proj-deg',
        updated: now - 15000,
        stateStartedAt: now - 125000,
        toolName: 'Bash',
        interrupted: false,
        mainOutcome: '',
        role: 'worker',
        liveness: 'live',
        livenessObservedAt: now - 45000,
        livenessSource: 'execution_host',
        stage: 'working',
        attention: { requiresAction: true, categories: ['approval_needed'], reason: '等待批准' },
        nextAction: 'approve',
        job: 'Fix /api/v1/users timeout'
      },
      {
        id: 'agent-sub',
        parent: 'agent-main',
        name: '子任务助手',
        provider: 'claude',
        state: 'done',
        session: 'PRIVATE_SESSION_2',
        workspace: 'proj-deg::C:/private/proj-deg-wt2',
        updated: now - 60000,
        stateStartedAt: now - 180000,
        toolName: '',
        interrupted: false,
        mainOutcome: 'success',
        liveness: 'exited',
        stage: 'settled',
        job: '整理文档'
      },
      {
        id: 'agent-unknown',
        parent: 'missing-parent-id',
        name: '孤立未知态会话',
        provider: 'antigravity',
        state: 'mysterious_future_state',
        session: 'PRIVATE_SESSION_3',
        workspace: 'proj-deg::C:/private/proj-deg',
        updated: now - 300000,
        interrupted: true,
        mainOutcome: 'failure',
        job: ''
      }
    ],
    parents: [
      {
        id: 'coord-1',
        name: 'ChatGpt',
        kind: 'codex',
        state: 'paused',
        paused: true,
        specialty: '通用工作助手，兼顾需求、开发和文档。',
        updated: now - 5000
      }
    ],
    bots: [
      {
        id: 'bot-1',
        name: 'ChatGpt',
        agent: 'codex',
        kind: 'codex',
        state: 'paused',
        paused: true,
        specialty: '通用工作助手，兼顾需求、开发和文档。'
      }
    ],
    gates: [{ task: 'task-1', state: 'open', title: '是否发布 v0.3' }],
    usage: [
      { id: 'proj-deg::C:/private/proj-deg', count: 100, recorded: 42, messages: 640, tokens: 128500 },
      { id: 'proj-deg::C:/private/proj-deg-wt2', count: 3, recorded: 0, messages: 15, tokens: null }
    ],
    dispatchCount: 3,
    layout: { schemaVersion: 1, revision: 2, groups: [], order: [] },
    stages: [],
    shared: false,
    alerts: []
  }
  return { ...base, ...overrides }
}

export function makeCyclicAgentsFixture() {
  const now = Date.now()
  return [
    // Self-loop
    { id: 'self-1', parent: 'self-1', name: '自环会话', provider: 'codex', state: 'working', session: 's-self', workspace: 'w1', updated: now - 1000, job: '' },
    // 2-node cycle
    { id: 'cyc2-a', parent: 'cyc2-b', name: '双环甲', provider: 'claude', state: 'blocked', session: 's-2a', workspace: 'w1', updated: now - 2000, job: '' },
    { id: 'cyc2-b', parent: 'cyc2-a', name: '双环乙', provider: 'claude', state: 'working', session: 's-2b', workspace: 'w1', updated: now - 3000, job: '' },
    // 3-node deep cycle
    { id: 'deep-1', parent: 'deep-3', name: '深环一', provider: 'codex', state: 'failed', session: 's-d1', workspace: 'w1', updated: now - 4000, interrupted: true, job: '' },
    { id: 'deep-2', parent: 'deep-1', name: '深环二', provider: 'codex', state: 'working', session: 's-d2', workspace: 'w1', updated: now - 5000, job: '' },
    { id: 'deep-3', parent: 'deep-2', name: '深环三', provider: 'codex', state: 'idle', session: 's-d3', workspace: 'w1', updated: now - 6000, job: '' },
    // Orphan with missing parent + pure standalone orphan
    { id: 'orphan-missing', parent: 'ghost-parent', name: '缺失父节点孤儿', provider: 'dsh', state: 'idle', session: 's-om', workspace: 'w1', updated: now - 7000, job: '' },
    { id: 'orphan-alone', parent: '', name: '独立孤儿', provider: 'dsh', state: 'done', session: 's-oa', workspace: 'w1', updated: now - 8000, job: '' }
  ]
}

export function makeLargeGraphAgents(count = 75) {
  const now = Date.now()
  return Array.from({ length: count }, (_, i) => ({
    id: `large-${i}`,
    parent: i === 0 ? 'ext-coord' : i % 5 === 0 ? '' : `large-${Math.floor((i - 1) / 3)}`,
    name: `批量会话 #${i + 1}`,
    provider: ['codex', 'claude', 'antigravity'][i % 3],
    state: i < 3 ? 'blocked' : i < 10 ? 'working' : 'done',
    session: `s-large-${i}`,
    workspace: 'w1',
    updated: now - i * 1000,
    job: ''
  }))
}
