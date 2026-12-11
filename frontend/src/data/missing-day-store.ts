// 缺日补测单与出队单的本地持久化。
// 与 local-store 不同：这里每次读取都重新解析 localStorage，
// 让并发打开的旧页在动作执行时能核查到刚补交的巡护记录与最新出队号。

// 缺日补测单覆盖的地块区段状态。
// 缺报：当日无实报，可领取出队；已补报：已有实报（含影响面积为 0 的实访），不可重派；
// 待出队：已被领取，等待出队；已出队：已按出队单完成出队。
export type SegmentStatus = '缺报' | '已补报' | '待出队' | '已出队'

export interface MissingSegment {
  plot: string
  status: SegmentStatus
  dispatchNo: string | null
}

// 缺日补测单状态：待领取 → 部分出队 → 已完成；重核中冻结旧单；全部补报则已取消。
export type MissingOrderStatus = '待领取' | '部分出队' | '重核中' | '已完成' | '已取消'

export interface MissingDayOrder {
  orderNo: string
  date: string
  segments: MissingSegment[]
  approver: string
  status: MissingOrderStatus
  recheckBy: string | null
  createdAt: string
}

export interface DispatchOrder {
  dispatchNo: string
  orderNo: string
  date: string
  plots: string[]
  team: string
  status: '待出队' | '已出队' | '已取消'
  note?: string
  createdAt: string
}

export interface MissingDayData {
  orders: MissingDayOrder[]
  dispatches: DispatchOrder[]
}

const STORAGE_KEY = 'eco-monitor:missing-day'

function emptyData(): MissingDayData {
  return { orders: [], dispatches: [] }
}

function normalize(value: unknown): MissingDayData {
  const data = value as Partial<MissingDayData> | null
  return {
    orders: Array.isArray(data?.orders) ? (data.orders as MissingDayOrder[]) : [],
    dispatches: Array.isArray(data?.dispatches) ? (data.dispatches as DispatchOrder[]) : [],
  }
}

// node（测试）环境下没有 localStorage，用内存副本；浏览器环境以 localStorage 为准。
let memoryFallback: MissingDayData | null = null

export function loadMissingDays(): MissingDayData {
  if (typeof window !== 'undefined' && window.localStorage) {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyData()
    try {
      return normalize(JSON.parse(raw))
    } catch {
      return emptyData()
    }
  }
  return normalize(memoryFallback ? JSON.parse(JSON.stringify(memoryFallback)) : null)
}

export function saveMissingDays(data: MissingDayData): void {
  memoryFallback = normalize(JSON.parse(JSON.stringify(data)))
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  }
}

export function resetMissingDays(): MissingDayData {
  const data = emptyData()
  memoryFallback = data
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(STORAGE_KEY)
  }
  return data
}
