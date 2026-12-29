import {McpServer} from '@modelcontextprotocol/server'
import {StdioServerTransport} from '@modelcontextprotocol/server/stdio'
import * as z from 'zod/v4'
import {query,tools,type Tool} from './queries.ts'
import manifest from '../orca-plugin.json' with {type:'json'}

const server=new McpServer({name:'orca-project-board',version:manifest.version})
const paging={offset:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  limit:z.number().int().min(1).max(100).optional()}
const scope={projectId:z.string().regex(/^[a-f0-9]{24}$/).describe('Opaque ID from list_projects')}
const error=(text:string)=>({isError:true,content:[{type:'text' as const,text}]})

for(const name of Object.keys(tools) as Tool[]){
  const fields=name==='list_projects'?paging:name==='get_project_overview'?scope:{...scope,...paging}
  server.registerTool(name,{
    description:tools[name],
    inputSchema:z.strictObject(fields),
    annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}
  },async args=>{
    try{
      const result=await query(name,args)
      if(!result)return error('Unknown project. Refresh list_projects and use its projectId.')
      return {content:[{type:'text' as const,text:JSON.stringify(result)}],structuredContent:result}
    }catch{
      return error('Cannot read local project data. Check Orca, its CLI, Git and the sharing setting.')
    }
  })
}

await server.connect(new StdioServerTransport())
