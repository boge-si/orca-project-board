// Isolated UI adapter. No CLI, persisted state, project identifiers or real conversations.
export function demoSources(sample){
  const at=new Date(sample.updated)
  const day=delta=>new Date(at.getFullYear(),at.getMonth(),at.getDate()+delta)
  const ymd=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
  sample.layout.groups.push({id:'local-shifted',name:'调整后的验收计划',created:+day(-5),accepted:false,
    originalDue:ymd(day(-2)),due:ymd(day(2)),tasks:[]})
  sample.trees[0].git={head:'bc42fe9'.padEnd(40,'1'),base:'main',upstream:'origin/main',ahead:3,behind:0,changes:0,dirtyFiles:[]}
  Object.assign(sample.tasks.find(t=>t.id==='long'),{name:'历史巡检 · 核对状态与旧版本记录',
    result:'巡检记录（HEAD 34acf92）发现旧版存在待复核问题。\n**原始文本** <em>示例内容</em>，当前版本未验证。'})
  sample.tasks.find(t=>t.id==='previous').name='年度归档与跨年日期检查 · 超长标题示例用于验证窄屏下的换行与省略以及状态和时间是否完整'
  const item={key:'item-'+'1'.repeat(24),label:'示例统筹 · 事项 #207',updated:+at,count:1}
  const member={key:'member-'+'2'.repeat(24),label:'示例统筹 · 成员 a2d4401e',updated:+at,count:1}
  const another={key:'member-'+'3'.repeat(24),label:'示例校对 · 成员 392aedf1',updated:+day(-1),count:0}
  const options=lookup=>lookup==='207'?[item,member]:lookup==='members'?[member,another]:[]
  const links=new Map()
  let revision=0
  const read=()=>{
    const items=[...sample.items],agents=[...sample.agents]
    if(links.has(item.key)||links.has(member.key))items.push({id:'link-'+item.key,title:'补录示例 · 完成项目联调',
      number:207,state:'done',created:+day(-1),finished:+at,owner:'示例统筹',tasks:[],outcome:'样例联调已完成，等待独立核对。'})
    const bots=[...sample.bots]
    for(const m of [member,another]){
      if(!links.has(m.key))continue
      bots.push({id:m.key,name:m.label.split(' · ')[0]})
      agents.push({...sample.agents[0],id:'demo-'+m.key,name:'主会话 '+m.label.slice(-8),updated:m.updated,
        botId:m.key,state:m===another?'unknown':'working',historyOnly:m===another})
    }
    return {...sample,bots,items,agents,links:[...links.values()],linkRevision:revision,shareFile:'unknown'}
  }
  function change({revision:expected,lookup,key,remove}){
    if(expected!==revision)throw Error('版本冲突，请刷新')
    if(remove)links.delete(key)
    else{
      const found=options(lookup).find(o=>o.key===key)
      if(!found)throw Error('模拟来源不存在')
      links.set(key,found)
    }
    return {revision:++revision}
  }
  return {read,change,options}
}
