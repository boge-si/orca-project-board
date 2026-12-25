// Standalone independent regression suite for item 59 (board-59-qa).
// Covers only existing public APIs with temporary isolated data; no edits to product code or existing tests.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, existsSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  calendarDay,
  parseTimestampMs,
  linkBoard,
  makeStages,
  stampGroups,
  readLayout
} from '../src/core.ts'
import { alerts } from '../src/alerts.ts'
import { saveOrganizedLayout, setProjectSharing, inspectSharedHealth, readStoredLayout } from '../src/worker.ts'
import { present } from '../mcp/queries.ts'
import { groupFixture } from './fixtures/group-chat.ts'

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    async get(k) { return map.get(k) },
    async set(k, v) { map.set(k, structuredClone(v)) },
    async delete(k) { map.delete(k) }
  }
}

function makeProject(id, remote = '') {
  return { id, name: 'proj-' + id, path: 'C:/tmp/' + id, kind: 'git', remote }
}

// 1. Group-chat / item association & cross-project isolation
test('board59: 跨项目隔离（派发/门禁/近似仓库 URL 不串项目）', () => {
  const pA = makeProject('pA', 'github.com/org/app')
  const spaceA = { id: 'pA::/repo', name: 'main', branch: 'main', path: '/repo', main: true, state: 'active', updated: 1000, terminals: 0, agents: [], bot: '', parent: '' }
  const lb = linkBoard({
    project: pA,
    spaces: [spaceA],
    people: new Map(),
    runs: new Map([['r1', 'Run1']]),
    tasks: [
      { id: 'tA', run: 'r1', name: 'Task A', status: 'completed', deps: [], result: 'ok A', created: '2026-12-24 08:00:00', finished: '2026-12-25T01:00:00Z', current: 'dA', parent: '' },
      { id: 'tB', run: 'r1', name: 'Task B', status: 'completed', deps: [], result: 'ok B', created: '2026-12-24 08:00:00', finished: '2026-12-25T01:00:00Z', current: 'dB', parent: '' }
    ],
    assignments: [
      { id: 'dA', run: 'r1', task: 'tA', space: 'pA::/repo', agent: 'codex', model: '', state: 'succeeded' },
      { id: 'dB', run: 'r1', task: 'tB', space: 'pB::/other', agent: 'codex', model: '', state: 'succeeded' }
    ],
    items: [
      { id: 'iA', number: 1, owner: 'Bot', title: 'Own', state: 'done', dispatches: ['dA'], urls: [], created: 1000, detail: 'own' },
      { id: 'iB', number: 2, owner: 'Bot', title: 'EvilPrefix', state: 'done', dispatches: ['dB'], urls: ['https://github.com/org/app-other/issues/9'], created: 1000, detail: 'other' }
    ],
    gates: [
      { task: 'tA', title: 'Gate A', state: 'open' },
      { task: 'tB', title: 'Gate B', state: 'open' }
    ]
  })
  assert.deepEqual(lb.tasks.map(t => t.id), ['tA'])
  assert.deepEqual(lb.items.map(i => i.id), ['iA'])
  assert.deepEqual(lb.gates.map(g => g.task), ['tA'])
})

test('board59: 群聊夹具按唯一来源归属（不混入其他项目群聊）', async () => {
  const fx = groupFixture()
  const collected = await fx.read()
  assert.equal(collected.trees.filter(w => w.id.startsWith('proj::')).length, 6)
  assert.ok(!collected.trees.some(w => w.id.startsWith('home::')), 'botHome workspace must not be added as project worktree')
  assert.equal(collected.agents.filter(a => a.source === 'group-chat' && !a.parent).length, 1)
  assert.equal(collected.agents.filter(a => a.source === 'group-chat' && a.parent).length, 2)
})

// 2. Date validity, leap year, offsets, cross-year & due-date immutability
test('board59: 日期合法性、有效闰日、+0800/+08:00 等价、跨年及截止不平移', () => {
  for (const invalid of ['2026-02-31 12:00:00', '2026-02-29 12:00:00', '2025-02-29T12:00:00+0800', '2026-02-31', '0000-01-01', 'bad']) {
    assert.equal(parseTimestampMs(invalid), 0, invalid)
  }
  assert.equal(calendarDay('2026-02-31'), '')
  assert.equal(calendarDay('2026-02-29'), '')
  assert.equal(calendarDay('2024-02-29'), '2024-02-29')
  assert.equal(parseTimestampMs('2024-02-29 11:05:00'), Date.UTC(2024, 1, 29, 11, 5))
  assert.equal(parseTimestampMs('2026-12-25 11:00:00+0800'), Date.UTC(2026, 11, 25, 3))
  assert.equal(parseTimestampMs('2026-12-25 11:00:00+08:00'), Date.UTC(2026, 11, 25, 3))
  assert.equal(parseTimestampMs('2026-12-25T11:00:00+0800'), Date.UTC(2026, 11, 25, 3))
  assert.equal(parseTimestampMs('2026-12-25T11:00:00+08:00'), Date.UTC(2026, 11, 25, 3))
  // Year boundary instant ordering
  assert.ok(parseTimestampMs('2025-12-31T23:59:59Z') < parseTimestampMs('2026-01-01T00:00:01Z'))
  // Date-only due stays verbatim
  const layout = readLayout({ groups: [{ id: 'local-1', name: 'Due', due: '2026-12-26', accepted: false, tasks: [] }, { id: 'local-bad', name: 'Bad', due: '2026-02-31', accepted: false, tasks: [] }], order: [] })
  assert.deepEqual(layout.groups.map(g => g.due), ['2026-12-26', ''])
})

test('board59: 改期与逾期区别——以已生效截止为准，未过期不催办，延期未确认沿用原日期，已验收不催办', () => {
  const realNow = Date.now
  const realDate = globalThis.Date
  // Pin host calendar to 2026-12-25 12:00 local time
  const fixed = new realDate(2026, 11, 25, 12, 0, 0).getTime()
  globalThis.Date = class extends realDate {
    constructor(...args) { super(...(args.length ? args : [fixed])) }
    static now() { return fixed }
  }
  try {
    const stages = makeStages([], [], {
      order: [],
      groups: [
        // Confirmed reschedule from 2026-12-23 -> effective due 2026-12-27 (not overdue -> NO alert)
        { id: 'local-rescheduled', name: '已改期生效', due: '2026-12-27', accepted: false, tasks: [] },
        // Unconfirmed reschedule keeps original effective due 2026-12-23 (overdue -> MUST alert)
        { id: 'local-unconfirmed', name: '延期未确认', due: '2026-12-23', accepted: false, tasks: [] },
        // Today's due is not overdue yet
        { id: 'local-today', name: '今天截止', due: '2026-12-25', accepted: false, tasks: [] },
        // Accepted past due must NOT alert
        { id: 'local-accepted', name: '已验收历史', due: '2026-12-24', accepted: true, tasks: [] }
      ]
    })
    const overdueIds = alerts({ gates: [], agents: [], tasks: [], trees: [] }, stages)
      .filter(a => a.kind === 'overdue')
      .map(a => a.id)
    assert.deepEqual(overdueIds, ['local-unconfirmed'])
  } finally {
    globalThis.Date = realDate
    Date.now = realNow
  }
})

// 3. Stale report / result vs actual delivery (done != accepted, no child-created inheritance)
test('board59: 自动事项完成不自动等同已验收，也不继承子任务创建时间', () => {
  const item = { id: 'i1', number: 1, owner: 'Bot', title: 'AutoDone', state: 'done', created: 0, dispatches: [], urls: [], detail: 'd', outcome: '完成说明', tasks: ['t1'] }
  const task = { id: 't1', run: 'r1', name: 'Audit58b', status: 'completed', deps: [], result: '58b2a96 audit', resultTruncated: true, created: '2026-12-20T01:00:00Z', finished: '2026-12-20T02:00:00Z', current: 'd1', parent: '', ownerIds: ['i1'], space: 's', spaceName: 'main', agentId: '', runName: 'R', attempts: [] }
  const stages = makeStages([item], [task], { groups: [], order: [] })
  assert.equal(stages[0].accepted, false)
  assert.equal(stages[0].created, 0)
  assert.equal(stages[0].outcome, '完成说明')
  assert.equal(stages[0].editable, false)
})

// 4. Todos vs ordinary branch hints (baseline reproduction on 66fbae8)
test('board59: 基线复现——alerts() 仍同时产出待办 warn 与普通分支 neutral 提示（待 board-59 分离计数）', () => {
  const tree = { id: 'p::/repo', name: 'main', branch: 'main', main: true, state: 'active', updated: 1000, terminals: 0, agents: [], bot: '', parent: '',
    git: { changes: 2, ahead: 8, behind: 0, upstream: 'origin/main', base: 'main', localAhead: null, localBehind: null, dirtyFiles: ['a.ts', 'b.ts'] } }
  const rows = alerts({ gates: [{ task: 't1', title: '拍板项', state: 'open' }], agents: [], tasks: [], trees: [tree] }, [])
  const warn = rows.filter(r => r.tone === 'warn')
  const branchNeutral = rows.filter(r => r.op === 'tree' && r.tone === 'neutral')
  assert.equal(warn.length, 1)
  assert.ok(branchNeutral.length >= 1, 'ordinary git hints currently coexist in alerts()')
})

// 5. Sharing state, missing-file health & MCP privacy
test('board59: 共享状态、缺失副本告警、重复关闭幂等与 MCP 隐私边界', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'board59-qa-'))
  const oldHome = process.env.HOME
  const oldUserProfile = process.env.USERPROFILE
  process.env.HOME = dir
  process.env.USERPROFILE = dir
  try {
    const pid = 'b59proj'
    const store = memoryStorage()
    const saved = await saveOrganizedLayout(store, pid, { groups: [{ id: 'local-1', name: 'PrivateGrp', due: '2026-12-26', accepted: false, tasks: [] }], order: ['local-1'] }, 0)
    await setProjectSharing(store, pid, true)
    const healthOk = await inspectSharedHealth(pid, true, false)
    assert.equal(healthOk.ok, true)
    // Externally delete shared file while flag remains true -> must surface degraded alert
    const sharedDir = join(dir, '.orca-project-board', 'shared')
    for (const f of readdirSync(sharedDir)) rmSync(join(sharedDir, f), { force: true })
    const healthMissing = await inspectSharedHealth(pid, true, false)
    assert.equal(healthMissing.ok, false)
    assert.ok(healthMissing.warning)
    // Repeat unshare when already closed & no file + storage.set EIO -> never writes private copy
    await setProjectSharing(store, pid, false)
    assert.equal(existsSync(sharedDir) ? readdirSync(sharedDir).length : 0, 0)
    const failingStore = {
      async get(k) { return store.get(k) },
      async set(k) { if (k === 'share-' + pid) throw Error('EIO'); return store.set(k, saved.layout) },
      async delete(k) { return store.delete(k) }
    }
    const repeated = await setProjectSharing(failingStore, pid, false)
    assert.equal(repeated.shared, false)
    assert.equal(existsSync(sharedDir) ? readdirSync(sharedDir).length : 0, 0)
    // MCP privacy: outcome/detail/result/path variants stripped while /api/v1/users stays intact
    const p = makeProject(pid)
    const snap = {
      project: p,
      items: [{ id: 'i1', number: 1, owner: 'Bot', title: 'Auto', state: 'done', created: 1700000000000, outcome: 'SECRET_OUTCOME', detail: 'SECRET_DETAIL', tasks: ['t1'] }],
      tasks: [
        { id: 't1', status: 'completed', name: 'log_/home/qa/notes', deps: [], ownerIds: ['i1'], agentId: '', space: 'p::/a', result: 'SECRET_RESULT', attempts: [], created: '2026-12-24 08:00:00', finished: '2026-12-25T01:00:00Z' },
        { id: 't2', status: 'completed', name: '/api/v1/users', deps: [], ownerIds: [], agentId: '', space: 'p::/a', result: '', attempts: [], created: '2026-12-24 08:00:00', finished: '2026-12-25T01:00:00Z' }
      ],
      trees: [], agents: [], parents: [], bots: [], gates: [], warnings: [], modules: {}, partial: false, degraded: false, updated: 1000, dispatchCount: 0
    }
    const msOut = JSON.stringify(present('list_milestones', {}, p, snap, null))
    const tkOut = present('list_tasks', {}, p, snap, null)
    const tkJson = JSON.stringify(tkOut)
    assert.ok(!msOut.includes('SECRET_OUTCOME') && !msOut.includes('SECRET_DETAIL'))
    assert.ok(!tkJson.includes('SECRET_RESULT') && !tkJson.includes('/home/qa/notes'))
    assert.equal(tkOut.items.find(t => t.title === '/api/v1/users')?.title, '/api/v1/users')
    assert.equal(tkOut.items.find(t => t.title === '[path omitted]') !== undefined, true)
    // Confirm MCP milestone output makes no claim about external client connection
    assert.equal(Object.hasOwn(present('list_milestones', {}, p, snap, null), 'externalConnected'), false)
  } finally {
    if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome
    if (oldUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = oldUserProfile
    rmSync(dir, { recursive: true, force: true })
  }
})

// 6. Save conflicts, reorder timestamp preservation & non-destructive invalid due
test('board59: 同修订号并发保存严格单胜出，重排不篡改时间戳，旧非法截止保留原记录', async () => {
  const store = memoryStorage()
  const init = await saveOrganizedLayout(store, 'pConflict', { groups: [{ id: 'local-1', name: 'Init', due: '2026-12-26', accepted: false, tasks: ['t1'] }], order: ['local-1'] }, 0)
  assert.equal(init.revision, 1)
  const settled = await Promise.allSettled([
    saveOrganizedLayout(store, 'pConflict', { groups: [{ id: 'local-1', name: 'WriterA', due: '2026-12-26', accepted: false, tasks: ['t1'] }], order: ['local-1'] }, 1),
    saveOrganizedLayout(store, 'pConflict', { groups: [{ id: 'local-1', name: 'WriterB', due: '2026-12-26', accepted: false, tasks: ['t1'] }], order: ['local-1'] }, 1)
  ])
  assert.equal(settled.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(settled.filter(r => r.status === 'rejected').length, 1)

  const legacyStore = memoryStorage({
    'layout-pLegacy': { schemaVersion: 1, revision: 4, order: ['local-a', 'local-b'], groups: [
      { id: 'local-a', name: 'LegacyBadDue', due: '2026-02-31', accepted: false, tasks: ['t1'] },
      { id: 'local-b', name: 'LegacyAccepted', due: '2025-12-01', accepted: true, tasks: [] }
    ] }
  })
  const before = JSON.stringify(await legacyStore.get('layout-pLegacy'))
  const loaded = await readStoredLayout(legacyStore, 'pLegacy')
  assert.equal(loaded.corrupt, false)
  assert.deepEqual(loaded.layout.groups.map(g => g.due), ['', '2025-12-01'])
  assert.equal(JSON.stringify(await legacyStore.get('layout-pLegacy')), before)
  // Reordering does not synthesize created/updated/acceptedAt
  const reordered = stampGroups(loaded.layout.groups, [loaded.layout.groups[1], loaded.layout.groups[0]], 999999)
  assert.equal(reordered[0].created, undefined)
  assert.equal(reordered[0].updated, undefined)
  assert.equal(reordered[0].acceptedAt, undefined)
})
