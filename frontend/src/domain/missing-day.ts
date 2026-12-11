// 缺日补测：干扰记录按发生日期查不到实报时，发缺日补测单，由恢复样地领取出队。
// 业务规则（与需求逐条对应）：
// - 有日期且影响面积为 0 的记录仍算正常巡查（实访），该日不算缺日。
// - 查不到当日实报（非撤回记录）才可发缺日补测单。
// - 合格巡护晚交（补交记录）时，尚未出队的出队单取消，不再重复巡查；已覆盖地块不可重派。
// - 每笔真实出队及其原始材料按单号查看。
// - 恢复组长可领取调整任务重核尚未出队的组合范围；接下重核后原组不能抢先按旧单出队。
// - 接件时须辨明缺段是本班可单独领取，还是等待原组合派工范围重审。
// - 所有变更动作在执行时重新核查当前实报与历史出队号，不依赖旧页的快照。
import { listRows } from '@/data/local-store'
import {
  loadMissingDays,
  saveMissingDays,
  type DispatchOrder,
  type MissingDayOrder,
  type MissingSegment,
} from '@/data/missing-day-store'
import type { ActionResult, EntryRow } from '@/data/types'

export const DISTURBANCE_MODULE = 'disturbance'
export const DATE_FIELD = '发生日期'
export const AREA_FIELD = '影响面积'
export const WITHDRAWN_STATUS = '已撤回'

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

export function isValidDateText(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const [year, month, day] = date.split('-').map(Number)
  const parsed = new Date(year, month - 1, day)
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day
}

export function weekdayCN(date: string): string {
  if (!isValidDateText(date)) return ''
  return WEEKDAYS[new Date(`${date}T00:00:00`).getDay()]
}

function compactDate(date: string): string {
  return date.replace(/-/g, '')
}

// 当日实报：发生日期精确等于该日、且未撤回的干扰记录。
// 影响面积等于 0 也算实访（正常巡查），不做数值判断。
export function realReportsForDate(rows: EntryRow[], date: string): EntryRow[] {
  return rows.filter(
    (row) => String(row[DATE_FIELD] ?? '').trim() === date && String(row.status) !== WITHDRAWN_STATUS,
  )
}

// 一条记录是否覆盖某地块：任一文本字段提到该地块名（补交记录常在附注/负责人里写明地块）。
export function recordCoversPlot(row: EntryRow, plot: string): boolean {
  const needle = plot.trim()
  if (!needle) return false
  return Object.values(row).some((value) => typeof value === 'string' && value.includes(needle))
}

export function splitPlots(text: string): string[] {
  return [...new Set(text.split(/[，,、;；\s]+/).map((item) => item.trim()).filter(Boolean))]
}

function cloneData() {
  const data = loadMissingDays()
  return { orders: data.orders, dispatches: data.dispatches }
}

function findOrder(data: ReturnType<typeof cloneData>, orderNo: string) {
  return data.orders.find((order) => order.orderNo === orderNo)
}

function deriveStatus(order: MissingDayOrder): MissingDayOrder['status'] {
  if (order.recheckBy) return '重核中'
  const states = order.segments.map((seg) => seg.status)
  if (states.every((state) => state === '已补报')) return '已取消'
  if (states.every((state) => state === '已补报' || state === '已出队')) return '已完成'
  if (states.some((state) => state === '待出队' || state === '已出队')) return '部分出队'
  return '待领取'
}

// 重新核查某日的实报覆盖：补交或撤回都会重算缺段，并取消受影响的待出队出队单。
// 直接在给定数据上操作，供各动作在执行前调用（并发核查）。
function syncCoverage(data: ReturnType<typeof cloneData>, date: string): boolean {
  if (!isValidDateText(date)) return false
  const orders = data.orders.filter((order) => order.date === date)
  if (!orders.length) return false
  const reports = realReportsForDate(listRows(DISTURBANCE_MODULE), date)
  const covered = (plot: string) => reports.some((row) => recordCoversPlot(row, plot))
  let dirty = false
  for (const order of orders) {
    // 合格巡护晚交：尚未出队的出队单若涉及已覆盖地块，整单取消，未覆盖地块回到缺报。
    for (const dispatch of data.dispatches.filter((item) => item.orderNo === order.orderNo && item.status === '待出队')) {
      if (dispatch.plots.some(covered)) {
        dispatch.status = '已取消'
        dispatch.note = '合格巡护已补交，尚未出队的不再重复巡查'
        for (const seg of order.segments) {
          if (seg.dispatchNo === dispatch.dispatchNo && seg.status === '待出队') {
            seg.status = covered(seg.plot) ? '已补报' : '缺报'
            seg.dispatchNo = null
          }
        }
        dirty = true
      }
    }
    // 未出队的缺段按当前实报重算：补交则已补报，撤回则回到缺报。
    for (const seg of order.segments) {
      if (seg.status === '缺报' || seg.status === '已补报') {
        const next = covered(seg.plot) ? '已补报' : '缺报'
        if (next !== seg.status) {
          seg.status = next
          dirty = true
        }
      }
    }
    const status = deriveStatus(order)
    if (status !== order.status) {
      order.status = status
      dirty = true
    }
  }
  return dirty
}

// 干扰记录登记/流转后调用：让缺日补测单跟上最新实报。
export function syncLateReport(date: string): void {
  const data = cloneData()
  if (syncCoverage(data, date)) saveMissingDays(data)
}

export function listOrders(): MissingDayOrder[] {
  const data = cloneData()
  return [...data.orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export function listDispatches(): DispatchOrder[] {
  const data = cloneData()
  return [...data.dispatches].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export function ordersForDate(date: string): MissingDayOrder[] {
  return listOrders().filter((order) => order.date === date)
}

export function activeOrderForDate(date: string): MissingDayOrder | undefined {
  return ordersForDate(date).find((order) => order.status !== '已取消')
}

// 发缺日补测单：仅当查不到当日实报；同一日期已有有效补测单时不可重复发单。
export function issueMissingDayOrder(date: string, plots: string[], approver: string): ActionResult & { orderNo?: string } {
  const day = date.trim()
  if (!isValidDateText(day)) {
    return { ok: false, message: '缺报日期格式应为 YYYY-MM-DD' }
  }
  const wanted = [...new Set(plots.map((plot) => plot.trim()).filter(Boolean))]
  if (!wanted.length) {
    return { ok: false, message: '请填写缺报地块范围' }
  }
  const leader = approver.trim()
  if (!leader) {
    return { ok: false, message: '缺日补测单须由恢复组长批准，请填写批准人' }
  }
  const reports = realReportsForDate(listRows(DISTURBANCE_MODULE), day)
  if (reports.length) {
    return {
      ok: false,
      message: `${day}（${weekdayCN(day)}）已有 ${reports.length} 条实报记录，影响面积等于 0 也算实访，不属于缺日，不可发缺日补测单`,
    }
  }
  const data = cloneData()
  const dirty = syncCoverage(data, day)
  const active = data.orders.find((order) => order.date === day && order.status !== '已取消')
  if (active) {
    if (dirty) saveMissingDays(data)
    return { ok: false, message: `${day} 已发缺日补测单 ${active.orderNo}（${active.status}），不可重复发单` }
  }
  const seq = String(data.orders.filter((order) => order.date === day).length + 1).padStart(2, '0')
  const orderNo = `QD-${compactDate(day)}-${seq}`
  const order: MissingDayOrder = {
    orderNo,
    date: day,
    segments: wanted.map((plot) => ({ plot, status: '缺报' as const, dispatchNo: null })),
    approver: leader,
    status: '待领取',
    recheckBy: null,
    createdAt: new Date().toISOString(),
  }
  data.orders.push(order)
  saveMissingDays(data)
  return {
    ok: true,
    message: `缺日补测单 ${orderNo} 已由恢复组长批准，恢复样地可在当前待办找到针对该缺日的出队申请`,
    orderNo,
  }
}

// 领取出队：可整单领取剩余缺段，也可单独领取某缺段（如南坡）。
// 执行时重新核查：已补报的地块不可重派；重核中的旧单冻结。
export function claimDispatch(orderNo: string, plots: string[], team: string): ActionResult & { dispatchNo?: string } {
  const data = cloneData()
  const order = findOrder(data, orderNo)
  if (!order) return { ok: false, message: `没有找到单号为 ${orderNo} 的缺日补测单` }
  if (order.recheckBy) {
    return { ok: false, message: `恢复组长 ${order.recheckBy} 已接下重核，组合范围重审中，不能按旧单领取出队` }
  }
  if (order.status === '已完成' || order.status === '已取消') {
    return { ok: false, message: `缺日补测单 ${orderNo} 已${order.status === '已完成' ? '完成' : '取消'}，不能再领取` }
  }
  const wanted = [...new Set(plots.map((plot) => plot.trim()).filter(Boolean))]
  if (!wanted.length) return { ok: false, message: '请先指定要领取的地块' }
  const holder = team.trim()
  if (!holder) return { ok: false, message: '请填写领取班组' }
  const dirty = syncCoverage(data, order.date)
  const fail = (message: string): ActionResult & { dispatchNo?: string } => {
    // 核查产生的同步变更（如晚交覆盖）即使在校验失败时也落盘，状态自愈
    if (dirty) saveMissingDays(data)
    return { ok: false, message }
  }
  for (const plot of wanted) {
    const seg = order.segments.find((item) => item.plot === plot)
    if (!seg) return fail(`地块 ${plot} 不在缺日补测单 ${orderNo} 的范围内`)
    if (seg.status === '已补报') {
      return fail(`${plot} 已有巡查实报（影响面积为 0 也算实访），不可重派`)
    }
    if (seg.status !== '缺报') {
      return fail(`${plot} 已在出队单 ${seg.dispatchNo} 中，不能重复领取`)
    }
  }
  const seq = String(data.dispatches.filter((item) => item.date === order.date).length + 1).padStart(2, '0')
  const dispatchNo = `CD-${compactDate(order.date)}-${seq}`
  const dispatch: DispatchOrder = {
    dispatchNo,
    orderNo: order.orderNo,
    date: order.date,
    plots: wanted,
    team: holder,
    status: '待出队',
    createdAt: new Date().toISOString(),
  }
  data.dispatches.push(dispatch)
  for (const seg of order.segments) {
    if (wanted.includes(seg.plot)) {
      seg.status = '待出队'
      seg.dispatchNo = dispatchNo
    }
  }
  order.status = deriveStatus(order)
  saveMissingDays(data)
  return { ok: true, message: `已领取出队单 ${dispatchNo}（${wanted.join('、')}），出队前会再核查实报`, dispatchNo }
}

// 出队：重核中冻结旧单；执行时重新核查实报，已覆盖地块不再重复巡查。
export function departDispatch(dispatchNo: string): ActionResult {
  const data = cloneData()
  const dispatch = data.dispatches.find((item) => item.dispatchNo === dispatchNo)
  if (!dispatch) return { ok: false, message: `没有找到单号为 ${dispatchNo} 的出队单` }
  if (dispatch.status !== '待出队') {
    return { ok: false, message: `出队单 ${dispatchNo} 当前状态「${dispatch.status}」，不能出队` }
  }
  const order = findOrder(data, dispatch.orderNo)
  if (order?.recheckBy) {
    return { ok: false, message: `恢复组长 ${order.recheckBy} 已接下重核，原组不能抢先按旧单出队` }
  }
  syncCoverage(data, dispatch.date)
  // syncCoverage 可能已把本单取消（合格巡护晚交），重新读取当前状态
  const current = data.dispatches.find((item) => item.dispatchNo === dispatchNo) as DispatchOrder
  if (current.status === '已取消') {
    saveMissingDays(data)
    return { ok: false, message: `${current.plots.join('、')} 已有实报，尚未出队的不再重复巡查` }
  }
  current.status = '已出队'
  if (order) {
    for (const seg of order.segments) {
      if (seg.dispatchNo === current.dispatchNo && seg.status === '待出队') {
        seg.status = '已出队'
      }
    }
    order.status = deriveStatus(order)
  }
  saveMissingDays(data)
  return { ok: true, message: `出队单 ${current.dispatchNo} 已出队（${current.plots.join('、')}）` }
}

// 恢复组长领取调整任务：重核尚未出队的组合范围，接下后旧单冻结。
export function claimRecheck(orderNo: string, leader: string): ActionResult {
  const data = cloneData()
  const order = findOrder(data, orderNo)
  if (!order) return { ok: false, message: `没有找到单号为 ${orderNo} 的缺日补测单` }
  if (order.status === '已完成' || order.status === '已取消') {
    return { ok: false, message: `缺日补测单 ${orderNo} 已${order.status === '已完成' ? '完成' : '取消'}，无需重核` }
  }
  if (order.recheckBy) {
    return { ok: false, message: `调整任务已由 ${order.recheckBy} 接下，重核中` }
  }
  const name = leader.trim()
  if (!name) return { ok: false, message: '请填写领取调整任务的恢复组长' }
  if (name !== order.approver) {
    return { ok: false, message: `调整任务须由批准该单的恢复组长（${order.approver}）领取` }
  }
  order.recheckBy = order.approver
  order.status = deriveStatus(order)
  saveMissingDays(data)
  return { ok: true, message: `${name} 已接下重核，重核尚未出队的组合范围，原组不能抢先按旧单出队` }
}

// 完成重核：按最新实报重核组合范围，解冻后仍缺的地块可继续领取。
export function finishRecheck(orderNo: string, leader: string): ActionResult {
  const data = cloneData()
  const order = findOrder(data, orderNo)
  if (!order) return { ok: false, message: `没有找到单号为 ${orderNo} 的缺日补测单` }
  if (!order.recheckBy) return { ok: false, message: `缺日补测单 ${orderNo} 不在重核中` }
  if (leader.trim() !== order.recheckBy) {
    return { ok: false, message: `须由接下重核的恢复组长（${order.recheckBy}）完成重核` }
  }
  syncCoverage(data, order.date)
  order.recheckBy = null
  order.status = deriveStatus(order)
  saveMissingDays(data)
  const remaining = order.segments.filter((seg) => seg.status === '缺报').map((seg) => seg.plot)
  return {
    ok: true,
    message: remaining.length
      ? `重核完成，仍需补测出队的地块：${remaining.join('、')}`
      : '重核完成，组合范围均已有实报或已出队，无需再出队',
  }
}

// 接件辨明：每个缺段标明是本班可单独领取，还是等待原组合派工范围重审。
export function segmentNote(order: MissingDayOrder, seg: MissingSegment): string {
  if (seg.status === '已补报') return `${seg.plot}：已有实报（含零影响面积实访），不可重派`
  if (seg.status === '待出队') {
    const frozen = order.recheckBy ? '；组长已接下重核，暂不能出队' : ''
    return `${seg.plot}：已领取待出队（出队单 ${seg.dispatchNo}）${frozen}`
  }
  if (seg.status === '已出队') return `${seg.plot}：已出队（出队单 ${seg.dispatchNo}）`
  return order.recheckBy ? `${seg.plot}：等待原组合派工范围重审` : `${seg.plot}：本班可单独领取的缺段`
}

// 按单号查看：出队单及其原始材料（来源补测单、当日实报记录、历史出队号）。
export function dispatchDetailLines(no: string): string[] {
  const target = no.trim()
  if (!target) return ['请输入要查看的单号']
  const data = cloneData()
  const dispatch = data.dispatches.find((item) => item.dispatchNo === target)
  if (dispatch) {
    const order = findOrder(data, dispatch.orderNo)
    const reports = realReportsForDate(listRows(DISTURBANCE_MODULE), dispatch.date).filter((row) =>
      dispatch.plots.some((plot) => recordCoversPlot(row, plot)),
    )
    const history = data.dispatches
      .filter((item) => item.date === dispatch.date)
      .map((item) => `${item.dispatchNo}（${item.status}）`)
    return [
      `出队单 ${dispatch.dispatchNo} · ${dispatch.date}（${weekdayCN(dispatch.date)}）· 状态：${dispatch.status}`,
      `来源缺日补测单：${dispatch.orderNo} · 批准人（恢复组长）：${order?.approver ?? '—'}`,
      `出队地块：${dispatch.plots.join('、')} · 领取：${dispatch.team}`,
      `原始材料（当日实报记录）：${
        reports.length
          ? reports.map((row) => `${String(row['登记编号'] || row.id)} · ${String(row['干扰类型'] ?? '')} · 影响面积 ${String(row[AREA_FIELD] ?? '')}`).join('；')
          : '无'
      }`,
      `历史出队号：${history.join('、') || '无'}`,
    ]
  }
  const order = findOrder(data, target)
  if (order) {
    const history = data.dispatches
      .filter((item) => item.orderNo === order.orderNo)
      .map((item) => `${item.dispatchNo}（${item.status}）`)
    return [
      `缺日补测单 ${order.orderNo} · ${order.date}（${weekdayCN(order.date)}）· 状态：${order.status}`,
      `批准人（恢复组长）：${order.approver}`,
      ...order.segments.map((seg) => segmentNote(order, seg)),
      `历史出队号：${history.join('、') || '无'}`,
    ]
  }
  return [`没有找到单号为 ${target} 的缺日补测单或出队单`]
}
