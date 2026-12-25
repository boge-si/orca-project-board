// Deliberately synthetic. Only used by the offline preview and date regression suite.
export function calendarFixture(now=new Date()){
  const at=(delta,h,m)=>new Date(now.getFullYear(),now.getMonth(),now.getDate()+delta,h,m).getTime()
  const previous=new Date(now.getFullYear()-1,11,18,9,15).getTime()
  const localDate=n=>{
    const d=new Date(n)
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
  }
  const task=(id,name,status,created,finished,owner,extra={})=>({
    id,name,status,created:created?new Date(created).toISOString():'',finished:finished?new Date(finished).toISOString():'',
    run:'sample',runName:'交互验收样例',space:'demo-main',spaceName:'主工作区',coordinator:'示例协调员',
    ownerIds:owner?[owner]:[],deps:[],current:'dispatch-'+id,agentId:'',result:'',
    attempts:[{id:'dispatch-'+id,state:status,space:'demo-main',agent:'示例执行器'}],...extra
  })
  const tasks=[
    task('unknown','旧任务缺少创建时间','waiting',0,0,'legacy',{updated:new Date(at(-1,18,10)).toISOString()}),
    task('previous','年度归档与跨年日期核对','completed',previous,previous+3600000,'closed',{result:'示例归档条目已生成，可通过关联事项核对。'}),
    task('long','跨年历史任务标题特别特别长，确认在窄屏下可以完整换行且不会挤压右侧状态标签','completed',at(-10,10,30),at(-9,15,10),'closed',{result:'示例文本在目标宽度下未遮挡状态。'}),
    task('overnight','修复会话归属并核对上下级关系','completed',at(-1,16,20),at(0,9,10),'closed',{result:'示例结论：两条子会话均已挂到正确的上级。尚未核对其他项目。'}),
    task('same','检查窄屏日期换行','completed',at(0,9,15),at(0,9,35),'active',{result:'示例结论：320 像素下日期独立成行，状态可读。'}),
    task('work','整理验收记录','working',at(0,10,5),0,'active',{agentId:'child'})
  ]
  const items=[
    {id:'active',title:'工作总览与交付日期',state:'in_progress',created:at(-1,14,31),updated:at(0,10,5),owner:'样例',number:3,
      detail:'检查跨日日期、窄屏和任务结论。',tasks:['same','work']},
    {id:'closed',title:'智能体协作视图与工作区归属核对',state:'done',created:at(-1,16,20),finished:at(0,9,10),updated:at(0,9,10),
      owner:'样例',number:2,detail:'本条只记录任务完成。',outcome:'示例事项已完成，验收和发布另行确认。',tasks:['overnight','long','previous']},
    {id:'legacy',title:'旧记录迁移',state:'planned',created:0,updated:at(-1,18,10),owner:'样例',number:1,detail:'这条样例只有更新时间。',tasks:['unknown']}
  ]
  const common={provider:'示例执行器',workspace:'',updated:at(0,10,10),botId:'demo-bot',source:'group-chat',job:'',session:''}
  return {
    project:{id:'demo',name:'模拟项目 · 日期与交付验收',kind:'git'},
    tasks,items,trees:[{id:'demo-main',name:'主工作区',state:'active',branch:'main',main:true,agents:[],terminals:0}],
    agents:[{...common,id:'root',updated:at(-1,16,20),name:'工作总览负责人',state:'working',parent:''},
      {...common,id:'child',name:'验收记录整理',state:'working',parent:'root',primaryTaskId:'work'},
      {...common,id:'finished',updated:previous,name:'窄屏复核',state:'done',parent:''}],
    parents:[],bots:[{id:'demo-bot',name:'示例协调员',state:'working'}],warnings:[],modules:{},partial:false,dispatchCount:tasks.length,
    usage:[{id:'demo-main',count:5,recorded:2,tokens:36500,messages:12}],
    gates:[{task:'work',state:'open',title:'确认本轮验收范围'}],updated:now.getTime(),
    layout:{groups:[
      {id:'local-due',name:'截止日期与跨年显示',created:previous,accepted:false,due:localDate(at(1,0,0)),tasks:[]},
      {id:'local-today',name:'汇总今日验收意见',created:at(-1,15,0),accepted:false,due:localDate(at(0,0,0)),tasks:[]},
      {id:'local-late',name:'跟进未完成的复核',created:at(-3,14,0),accepted:false,due:localDate(at(-1,0,0)),tasks:[]},
      {id:'local-done',name:'已验收的历史分组',created:at(-10,11,0),accepted:true,acceptedAt:at(-2,16,0),due:localDate(at(-1,0,0)),tasks:[]}
    ],order:[],revision:0}
  }
}
