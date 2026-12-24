declare module 'orca/worker' {
  export type JsonValue =
    | string
    | number
    | boolean
    | null
    | JsonValue[]
    | { [key: string]: JsonValue }

  export type Disposable = { dispose(): void }

  export type PanelCaller = {
    id: string
    surface: 'panel' | 'editor'
    contributionId: string
  }

  export type PanelRequestContext = {
    panel: PanelCaller
    signal: AbortSignal
  }

  export type HostCallOptions = { signal?: AbortSignal }

  export type HostMethods = {
    'workspace.readContext': {
      params: Record<string, never> | undefined
      result: {
        workspaceId?: string
        branch: string
        displayName: string
        terminals: { id: string; title?: string }[]
      } | null
    }
    'workspace.list': {
      params: { includeStatus?: boolean } | undefined
      result: {
        workspaces: {
          id: string
          kind: 'worktree' | 'folder'
          name: string
          project?: string | null
          projectId?: string | null
          path: string
          branch: string | null
          hostId: string | null
        }[]
        truncated: boolean
      }
    }
    'agent.listSessions': {
      params: { workspaceId?: string; limit?: number } | undefined
      result: {
        sessions: {
          sessionId: string
          agent: string
          title: string
          workspaceId: string | null
          hostId: string
          branch: string | null
          createdAt: number | null
          updatedAt: number
          messageCount: number
          totalTokens: number
          running: boolean
        }[]
        truncated: boolean
      }
    }
  }

  export type OrcaWorkerApi = {
    readonly host: {
      call<M extends keyof HostMethods>(
        method: M,
        params?: HostMethods[M]['params'],
        options?: HostCallOptions
      ): Promise<HostMethods[M]['result']>
      has(method: string): boolean
    }
    readonly panels: {
      handle(
        name: string,
        handler: (input: JsonValue | undefined, context: PanelRequestContext) => unknown
      ): Disposable
    }
    readonly storage: {
      get(key: string): Promise<JsonValue | undefined>
      set(key: string, value: JsonValue): Promise<void>
      delete(key: string): Promise<void>
    }
    log?(message: string): void
  }
}
