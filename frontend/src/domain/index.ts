import * as plot from './plot'
import * as quadrat from './quadrat'
import * as soil from './soil'
import * as watersample from './watersample'
import * as airquality from './airquality'
import * as wildlife from './wildlife'
import * as phenology from './phenology'
import * as canopy from './canopy'
import * as litter from './litter'
import * as root from './root'
import * as insect from './insect'
import * as bird from './bird'
import * as amphibian from './amphibian'
import * as habitat from './habitat'
import * as disturbance from './disturbance'
import * as restoration from './restoration'
import * as carbon from './carbon'
import * as summary from './summary'

const DOMAINS = {
  plot,
  quadrat,
  soil,
  watersample,
  airquality,
  wildlife,
  phenology,
  canopy,
  litter,
  root,
  insect,
  bird,
  amphibian,
  habitat,
  disturbance,
  restoration,
  carbon,
  summary,
}

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}

// 各模块可选的领域钩子：共享页面与本地服务通过这里取用，不写业务判断。
import type { EmptyStateInfo, EntryRow, TodoPanel } from '@/data/types'

export interface OptionalDomainHooks {
  afterMutation?: (row: EntryRow) => void
  emptyState?: (filters: Record<string, string>) => EmptyStateInfo | null
  todoPanel?: () => TodoPanel
}

export function optionalHooks(key: string): OptionalDomainHooks {
  return domainFor(key) as unknown as OptionalDomainHooks
}
