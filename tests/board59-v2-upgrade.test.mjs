// Independent upgrade suite from 4d77204 for the 2328d21 contract, plus integration checks.
// The original fixture selected items by name. The verified CLI now uses a bot ID for both calls.
// Baseline 66fbae8 does not have manual links. Its separate regression file covers shared behavior.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { makeStages, readLayout, stampGroups } from '../src/core.ts'
import { alerts } from '../src/alerts.ts'
import { collect } from '../src/reader.ts'
import { publishLayout, sharedLayout } from '../src/sharing.ts'
import { changeLink, storedLinks, saveOrganizedLayout } from '../src/worker.ts'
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

function makeRichSourceFixture() {
  const { root, home, project } = groupFixture()
  const sessionA1 = 'bot-group-member-1111aaaa-secret'
  const sessionA2 = 'bot-group-member-2222bbbb-secret'
  const sessionB1 = 'bot-group-member-3333cccc-secret'
  const sessionForeign = 'bot-group-member-4444dddd-secret'
  root.orcaSessionId = sessionA1
  // Same display name for two distinct bot IDs to prove identity uses bot.id, not name.
  const bots = [
    { id: 'bot-a1', name: '同名Bot' },
    { id: 'bot-a2', name: '同名Bot' },
    { id: 'bot-b1', name: '成员乙' }
  ]
  const worktrees = [home]
  const itemA1 = {
    uid: 'uid-a1-301', number: 301, title: '单事项核对', status: 'in_progress', updatedAt: 1000,
    owner: { botId: 'bot-a1' }, chat: { id: sessionA1, title: 'CHAT_TITLE_LEAK' },
    description: 'ITEM_DESC_LEAK', links: [{ kind: 'file', ref: 'notes/a.md' }]
  }
  const itemA2 = {
    uid: 'uid-a2-301', number: 301, title: '同名不同ID成员事项', status: 'done', updatedAt: 2000,
    owner: { botId: 'bot-a2' }, chat: { id: sessionA2, title: 'CHAT_TITLE_LEAK_2' },
    description: 'ITEM_DESC_LEAK_2', links: []
  }
  const itemForeignLink = {
    uid: 'uid-foreign-url', number: 302, title: '带外部URL事项', status: 'done', updatedAt: 2000,
    owner: { botId: 'bot-a1' }, chat: { id: sessionA1, title: 'CHAT_TITLE_LEAK' },
    links: [{ kind: 'file', ref: 'notes/b.md' }, { kind: 'url', ref: 'https://example.invalid/other/repo' }]
  }
  const itemDispatchLink = {
    uid: 'uid-foreign-dispatch', number: 303, title: '带派发链接事项', status: 'done', updatedAt: 2000,
    owner: { botId: 'bot-a1' }, chat: { id: sessionA1, title: 'CHAT_TITLE_LEAK' },
    links: [{ kind: 'dispatch', ref: 'd-other' }]
  }
  const itemPrLink = {
    uid: 'uid-foreign-pr', number: 304, title: '带PR链接事项', status: 'done', updatedAt: 2000,
    owner: { botId: 'bot-a1' }, chat: { id: sessionA1, title: 'CHAT_TITLE_LEAK' },
    links: [{ kind: 'pr', ref: 'org/other#1' }]
  }
  const itemMixed = {
    uid: 'uid-mixed-305', number: 305, title: '跨项目会话事项', status: 'in_progress', updatedAt: 2000,
    owner: { botId: 'bot-b1' }, chat: { id: sessionForeign, title: 'CHAT_TITLE_LEAK' },
    links: null
  }
  const itemClosed = {
    uid: 'uid-closed-306', number: 306, title: '已关闭成员历史事项', status: 'done', updatedAt: 2000,
    owner: { botId: 'bot-b1' }, chat: { id: sessionB1, title: 'CHAT_TITLE_LEAK' },
    links: null
  }
  const cliFn = async (...args) => {
    const [cmd, sub] = args
    const botIdx = args.indexOf('--bot')
    const selector = botIdx >= 0 ? args[botIdx + 1] : ''
    if (cmd === 'worktree') return { worktrees }
    if (sub === 'list' && cmd === 'bot') return { bots }
    if (sub === 'list' && cmd === 'agent') return { agents: [] }
    if (sub === 'chats') {
      if (selector === 'bot-a1') return { chats: [{ id: sessionA1, title: 'CHAT_TITLE_LEAK', lastActivityAt: 3000, lastAsked: 'ASK_LEAK', lastSaid: 'SAID_LEAK' }] }
      if (selector === 'bot-a2') return { chats: [{ id: sessionA2, title: 'CHAT_TITLE_LEAK_2', lastActivityAt: 4000, lastAsked: 'ASK_LEAK', lastSaid: 'SAID_LEAK' }] }
      if (selector === 'bot-b1') return { chats: [
        { id: sessionB1, title: 'CHAT_TITLE_LEAK', lastActivityAt: 5000, closed: true, lastSaid: 'SAID_LEAK' },
        { id: sessionForeign, title: 'CHAT_TITLE_LEAK', lastActivityAt: 5000, lastSaid: 'SAID_LEAK' }
      ] }
      return { chats: [] }
    }
    if (sub === 'item') {
      if (selector === 'bot-a1') return { items: [itemA1, itemForeignLink, itemDispatchLink, itemPrLink] }
      if (selector === 'bot-a2') return { items: [itemA2] }
      if (selector === 'bot-b1') return { items: [itemMixed, itemClosed] }
      assert.fail('Item lookup must use the exact bot ID')
    }
    return { workers: [], runs: [] }
  }
  const read = (keys = [], lookup, id = project.id) =>
    collect({ ...project, id, kind: 'folder' }, { cliFn, links: { keys, lookup } })
  return { project, bots, worktrees, home, root, sessionA1, sessionA2, sessionB1, sessionForeign, cliFn, read }
}

test('v2: 同群不同成员、同名不同 Bot ID 独立区分，零标题猜测与零正文泄露', async () => {
  const { read, cliFn, project } = makeRichSourceFixture()
  const members = await read([], 'members')
  assert.equal(members.choices.length, 4)
  assert.equal(new Set(members.choices.map(c => c.key)).size, 4)
  const found301 = await read([], '301')
  // itemA1/memberA1 + itemA2/memberA2 => 4 distinct options despite identical number & bot name
  assert.equal(found301.choices.length, 4)
  assert.equal(new Set(found301.choices.map(c => c.key)).size, 4)
  const a1Item = found301.choices.find(c => c.key.startsWith('item-') && c.updated === 1000)
  const a2Item = found301.choices.find(c => c.key.startsWith('item-') && c.updated === 2000)
  assert.ok(a1Item && a2Item && a1Item.key !== a2Item.key)

  // Mixed non-file links must be excluded
  for (const excluded of ['302', '303', '304']) {
    assert.deepEqual((await read([], excluded)).choices, [], 'expected excluded #' + excluded)
  }

  // Zero chat/item body or full session-secret leakage & zero dispatch denominator impact
  assert.equal(new Set(found301.choices.map(c => c.label)).size, 4)
  assert.doesNotMatch(JSON.stringify(members.choices), /1111aaaa|2222bbbb|3333cccc|4444dddd/)
  const linked = await read(found301.choices.map(c => c.key))
  const json = JSON.stringify(linked)
  assert.doesNotMatch(json, /CHAT_TITLE_LEAK|ITEM_DESC_LEAK|ASK_LEAK|SAID_LEAK|secret|1111aaaa|2222bbbb|3333cccc|4444dddd/)
  assert.equal(new Set(linked.links.filter(l => l.key.startsWith('member-')).map(l => l.label)).size, 2)
  assert.equal(linked.tasks.length, 0)
  assert.equal(linked.items.length, 2)
  assert.ok(linked.items.every(i => i.detail === '' && i.tasks.length === 0))

  // Default MCP path ignores manual links completely
  const mcpDefault = await collect({ ...project, kind: 'folder' }, { cliFn })
  assert.equal(mcpDefault.items.length, 0)
  assert.equal(mcpDefault.links.length, 0)
})

test('v2: 混合项目会话排除、关闭成员降级为历史未知态、跨项目隔离', async () => {
  const { read, worktrees, sessionForeign, project } = makeRichSourceFixture()
  const before = await read([], '305')
  assert.equal(before.choices.length, 2)
  const mixedMember = before.choices.find(c => c.key.startsWith('member-'))
  const mixedItem = before.choices.find(c => c.key.startsWith('item-'))
  // Attach sessionForeign to a DIFFERENT repository workspace
  worktrees.push({
    repoId: 'other-repo', worktreeId: 'other-repo::tree',
    botOwner: { originChatSessionId: sessionForeign, botId: 'bot-b1' }
  })
  assert.deepEqual((await read([], '305')).choices, [])
  const afterConflict = await read([mixedMember.key, mixedItem.key])
  assert.equal(afterConflict.items.length, 0)
  assert.ok(afterConflict.warnings.some(w => w.includes('暂不可核实')))

  // Closed member session stays historyOnly / unknown with no live children
  const closedLookup = await read([], '306')
  const closedMember = closedLookup.choices.find(c => c.key.startsWith('member-'))
  assert.ok(closedMember)
  const closedSnap = await read([closedMember.key])
  assert.equal(closedSnap.agents.length, 1)
  assert.equal(closedSnap.agents[0].historyOnly, true)
  assert.equal(closedSnap.agents[0].state, 'unknown')
  assert.equal(closedSnap.agents[0].job, '')

  // Keys scoped to project A yield nothing under project B
  assert.equal((await read([closedMember.key], undefined, project.id + '-other')).items.length, 0)
  assert.equal((await read([closedMember.key], undefined, project.id + '-other')).agents.length, 0)
})

test('v2: changeLink 并发冲突、非法入参、失效源可撤销与损坏记录不覆写', async () => {
  const { read, project } = makeRichSourceFixture()
  const store = memoryStorage()
  const discover = async lookup => (await read([], lookup)).choices
  const [item, member] = await discover('301')
  assert.ok(item && member)

  // Invalid inputs rejected
  await assert.rejects(changeLink(store, project, { id: 'wrong', key: item.key, remove: false, lookup: '301', revision: 0 }, discover), /参数/)
  await assert.rejects(changeLink(store, project, { id: project.id, key: 'bad-key', remove: false, lookup: '301', revision: 0 }, discover), /参数/)
  for (const badLookup of ['#301', '301foo', '0', '../1', '']) {
    await assert.rejects(changeLink(store, project, { id: project.id, key: item.key, remove: false, lookup: badLookup, revision: 0 }, discover), /编号/)
  }

  // Same-revision concurrent add strictly single winner
  const race = await Promise.allSettled([
    changeLink(store, project, { id: project.id, key: item.key, remove: false, lookup: '301', revision: 0 }, discover),
    changeLink(store, project, { id: project.id, key: member.key, remove: false, lookup: '301', revision: 0 }, discover)
  ])
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(race.filter(r => r.status === 'rejected').length, 1)
  const after = await storedLinks(store, project.id)
  assert.equal(after.revision, 1)
  assert.equal(after.keys.length, 1)

  // Revoke succeeds even when discover throws (source gone)
  await changeLink(store, project, { id: project.id, key: after.keys[0], remove: true, revision: 1 }, async () => { throw Error('source unavailable') })
  assert.deepEqual(await storedLinks(store, project.id), { revision: 2, keys: [] })

  // Corrupt sources-<id> preserved untouched
  store.map.set('sources-' + encodeURIComponent(project.id), { revision: 2, keys: ['corrupt-entry'] })
  await assert.rejects(changeLink(store, project, { id: project.id, key: item.key, remove: false, lookup: '301', revision: 2 }, discover), /保留/)
  assert.deepEqual(store.map.get('sources-' + encodeURIComponent(project.id)), { revision: 2, keys: ['corrupt-entry'] })
})

test('v2: 共享文件剥离 link-* 排序引用，本地里程碑改期/清空/完成/验收独立记时', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'board59-v2-'))
  const oldHome = process.env.HOME
  const oldUserProfile = process.env.USERPROFILE
  process.env.HOME = dir
  process.env.USERPROFILE = dir
  const realNow = Date.now
  const RealDate = globalThis.Date
  const pinned = new RealDate(2026, 11, 25, 12, 0, 0).getTime()
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [pinned])) }
    static now() { return pinned }
  }
  try {
    // Shared MCP file strips link-* entries from order
    const pid = 'v2-share-proj'
    await publishLayout(pid, { groups: [{ id: 'local-1', name: 'G', due: '2026-12-27', originalDue: '2026-12-23', accepted: false, tasks: [] }], order: ['link-item-deadbeef', 'local-1'] })
    const shared = await sharedLayout(pid)
    assert.deepEqual(shared.order, ['local-1'])

    // Reschedule 2026-12-23 -> 2026-12-27 on 2026-12-25: NOT overdue
    const store = memoryStorage()
    const base = { id: 'local-shift', name: '延期验收', originalDue: '2026-12-23', due: '2026-12-27', accepted: false, tasks: [] }
    const s1 = await saveOrganizedLayout(store, 'p', { groups: [base], order: ['link-item-abc', base.id] }, 0)
    assert.deepEqual(s1.layout.order, ['link-item-abc', base.id])
    assert.equal(s1.layout.groups[0].originalDue, '2026-12-23')
    const overdue = layout => alerts({ trees: [], agents: [], tasks: [], gates: [] }, makeStages([], [], layout)).filter(a => a.kind === 'overdue')
    assert.equal(overdue(s1.layout).length, 0)

    // Non-later due drops originalDue
    const shrunk = readLayout({ groups: [{ ...base, due: '2026-12-22' }], order: [] })
    assert.equal(shrunk.groups[0].originalDue, undefined)

    // Clearing extension restores originalDue -> overdue on 2026-12-25
    const s2 = await saveOrganizedLayout(store, 'p', { groups: [{ ...base, due: '2026-12-23', originalDue: undefined }], order: [base.id] }, 1)
    assert.equal(s2.layout.groups[0].originalDue, undefined)
    assert.equal(overdue(s2.layout).length, 1)

    // Marking completed records finished separately from acceptedAt & clears overdue
    const s3 = await saveOrganizedLayout(store, 'p', { groups: [{ ...s2.layout.groups[0], completed: true }], order: [base.id] }, 2)
    assert.equal(s3.layout.groups[0].completed, true)
    assert.ok(s3.layout.groups[0].finished)
    assert.equal(s3.layout.groups[0].acceptedAt, undefined)
    assert.equal(overdue(s3.layout).length, 0)

    // Clearing completed deletes finished & restores overdue
    const s4 = await saveOrganizedLayout(store, 'p', { groups: [{ ...s3.layout.groups[0], completed: false }], order: [base.id] }, 3)
    assert.equal(s4.layout.groups[0].finished, undefined)
    assert.equal(s4.layout.groups[0].completed, undefined)
    assert.equal(overdue(s4.layout).length, 1)

    // Legacy accepted without completed does NOT fabricate finished
    const legacy = stampGroups([], [{ id: 'local-old', name: 'Old', due: '2026-12-20', accepted: true, tasks: [] }], pinned)
    assert.equal(legacy[0].finished, undefined)
    assert.equal(legacy[0].acceptedAt, pinned)
  } finally {
    globalThis.Date = RealDate
    Date.now = realNow
    if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome
    if (oldUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = oldUserProfile
    rmSync(dir, { recursive: true, force: true })
  }
})

test('集成：Git 读取失败不污染来源完整性，成员清单失败、身份冲突及工作区截断仍提示', async () => {
  const { cliFn, project, worktrees, sessionA1 } = makeRichSourceFixture()
  worktrees.push({ repoId: project.id, worktreeId: 'proj::main', isMainWorktree: true, agents: [] })
  const read = fn => collect(project, {
    cliFn: fn,
    gitFn: async () => { throw Error('fixture git status failed') },
    links: { keys: [], lookup: '301' }
  })
  const clean = await read(cliFn)
  assert.equal(clean.modules.git.ok, false)
  assert.equal(clean.partial, true)
  assert.equal(clean.choices.length, 4)
  assert.equal(clean.choicesPartial, false)
  const truncated = await read((...args) => args[0] === 'worktree' ? { worktrees, truncated: true } : cliFn(...args))
  assert.equal(truncated.choicesPartial, true)
  assert.equal(truncated.choices.length, 0)
  const broken = await read(async (...args) => {
    if (args[1] === 'chats') throw Error('fixture unavailable')
    return cliFn(...args)
  })
  assert.equal(broken.choicesPartial, true)
  assert.ok(broken.choices.every(c => c.key.startsWith('item-')))
  const mismatch = await read(async (...args) => {
    const rows = await cliFn(...args)
    if (args[1] === 'item') return { items: rows.items.map(item => ({ ...item, owner: { botId: 'unrelated' } })) }
    return rows
  })
  assert.equal(mismatch.choicesPartial, true)
  assert.deepEqual(mismatch.choices, [])
  const ambiguous = async (...args) => {
    if (args[1] === 'chats' && args.includes('bot-a2')) return { chats: [{ id: sessionA1 }] }
    return cliFn(...args)
  }
  const conflicting = await read(ambiguous)
  const savedItem = clean.choices.find(c => c.key.startsWith('item-') && c.updated === 1000)
  const reloaded = await collect(project, { cliFn: ambiguous, gitFn: async () => '', links: { keys: [savedItem.key] } })
  assert.equal(reloaded.items.some(i => i.title === '单事项核对'), false)
  assert.match(reloaded.links[0].label, /待核实/)
  assert.equal(conflicting.choicesPartial, true)
  assert.ok(conflicting.choices.every(c => c.updated !== 1000))
  assert.equal(conflicting.choices.filter(c => c.key.startsWith('member-')).length, 0)
})
