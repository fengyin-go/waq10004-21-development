/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

// 空态面板：查询结果为 0 时由领域模块给出的处置描述，共享页面只负责渲染。
export type EmptyStateField = {
  key: string
  label: string
  placeholder?: string
  default?: string
}

export type EmptyStateAction = {
  label: string
  testid: string
  to?: string
  run?: (values: Record<string, string>) => ActionResult | Promise<ActionResult>
}

export type EmptyStateInfo = {
  title: string
  description: string
  notes?: string[]
  fields?: EmptyStateField[]
  actions: EmptyStateAction[]
}

// 待办面板：模块级待办（如恢复样地的缺日出队申请），动作逻辑同样在领域层。
export type TodoAction = {
  label: string
  testid: string
  run: () => ActionResult | Promise<ActionResult>
}

export type TodoItem = {
  key: string
  title: string
  lines: string[]
  actions: TodoAction[]
}

export type TodoLookup = {
  label: string
  placeholder: string
  testid: string
  run: (no: string) => string[]
}

export type TodoPanel = {
  title: string
  emptyText: string
  items: TodoItem[]
  lookup?: TodoLookup
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
