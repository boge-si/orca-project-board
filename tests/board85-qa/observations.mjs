import assert from 'node:assert/strict'

// Start from the known task, its verified execution link and the fixture's Bot.
// A painted label, the order in a list or a hashed guess cannot identify a session.
export function only(rows,where,label){
  const hits=rows.filter(where)
  assert.equal(hits.length,1,label)
  return hits[0]
}

export function linked(board,taskId,botId){
  const task=only(board.tasks,t=>t.id===taskId,'任务 '+taskId)
  assert.equal(task.agentLinkSource,'id')
  assert.ok(task.agentId&&!task.agentLinkInferred&&task.verifiedAgent!==false)
  const node=only(board.agents,a=>a.id===task.agentId,'执行 '+taskId)
  assert.equal(node.botId,botId)
  assert.equal(node.primaryTaskId,taskId)
  assert.equal(node.state,'working')
  return node
}

export function chain(board){
  const first=linked(board,'same','bot85-b'),last=linked(board,'check','bot85-c')
  const root=only(board.agents,n=>n.botId==='bot85-a'&&n.state==='working','发起人')
  const native=only(board.agents,n=>n.nativeChild===true,'原生子级')
  assert.equal(native.parent,first.id)
  assert.equal(new Set([root.id,first.id,last.id,native.id]).size,4)
  assert.deepEqual([first.issuedBy,first.issuerBotId,last.issuedBy,last.issuerBotId],[root.id,'bot85-a',first.id,'bot85-b'])
  assert.ok(!native.issuedBy&&!native.issuerBotId)
  for(const agent of board.agents){
    assert.match(agent.id,/^observed-[a-f0-9]{24}$/)
    if(agent.parent)assert.match(agent.parent,/^observed-[a-f0-9]{24}$/)
  }
  return {root,first,last,native}
}

export function branch(board,name){
  const tree=only(board.trees,w=>w.branch===name,name)
  assert.match(tree.id,/^observed-[a-f0-9]{24}$/)
  const row=only(board.branches.trees,w=>w.id===tree.id,'匿名树关联 '+name)
  assert.equal(row.branch,name)
  return row
}
