import { describe, it, expect, beforeEach } from 'vitest'
import { createEntry, emptyStateFor, listEntries, runAction, todoPanelFor } from '@/api/local-service'
import { listRows, resetRows, saveRows } from '@/data/local-store'
import { resetMissingDays } from '@/data/missing-day-store'
import { MODULES } from '@/data/modules'
import {
  activeOrderForDate,
  claimDispatch,
  claimRecheck,
  departDispatch,
  dispatchDetailLines,
  finishRecheck,
  issueMissingDayOrder,
  listDispatches,
  realReportsForDate,
  segmentNote,
  splitPlots,
  weekdayCN,
} from '@/domain/missing-day'
import type { EntryRow } from '@/data/types'

// 缺日补测单业务链路测试：空态发单 → 恢复样地待办 → 领取出队 → 补交冲突 → 重核冻结。
const WEDNESDAY = '2026-04-15' // 周三，样例中不存在
const TUESDAY = '2026-04-14' // 周二

function resetAll() {
  MODULES.forEach((m) => resetRows(m.key))
  resetMissingDays()
}

function issueWednesday(plots = ['北坡', '南坡']) {
  return issueMissingDayOrder(WEDNESDAY, plots, '恢复组长')
}

function lateReport(plot: string, date = WEDNESDAY, area = '3') {
  return createEntry('disturbance', {
    干扰类型: '人为踩踏',
    影响面积: area,
    发生日期: date,
    登记编号: '',
    负责人: '原巡护员',
    生效版本: '',
    附注: `补交${plot}实地巡查`,
  })
}

beforeEach(resetAll)

describe('未报日期空态处置', () => {
  it('2026-04-15 是周三', () => {
    expect(weekdayCN(WEDNESDAY)).toBe('周三')
    expect(weekdayCN(TUESDAY)).toBe('周二')
  })

  it('按发生日期查询得 0 条时，空态给出未报日期说明与发单动作', () => {
    const result = listEntries('disturbance', { 发生日期: WEDNESDAY })
    expect(result.total).toBe(0)
    const info = emptyStateFor('disturbance', { 发生日期: WEDNESDAY })
    expect(info).not.toBeNull()
    expect(info!.title).toContain(WEDNESDAY)
    expect(info!.title).toContain('周三')
    expect(info!.actions.some((a) => a.testid === 'issue-missing-day')).toBe(true)
    // 未发单前恢复样地待办为空
    expect(todoPanelFor('restoration')!.items.length).toBe(0)
  })

  it('提交缺日补测单后，恢复样地当前待办能找到针对缺日的出队申请', async () => {
    const info = emptyStateFor('disturbance', { 发生日期: WEDNESDAY })!
    const action = info.actions.find((a) => a.testid === 'issue-missing-day')!
    const result = await action.run!({ plots: '北坡，南坡', approver: '恢复组长' })
    expect(result.ok).toBe(true)
    const order = activeOrderForDate(WEDNESDAY)
    expect(order).toBeDefined()
    expect(order!.segments.map((s) => s.plot)).toEqual(['北坡', '南坡'])
    const panel = todoPanelFor('restoration')!
    expect(panel.items.some((item) => item.key === order!.orderNo)).toBe(true)
    // 空态变为已发单，并指引去恢复样地办出队
    const after = emptyStateFor('disturbance', { 发生日期: WEDNESDAY })!
    expect(after.actions.some((a) => a.to === '/restoration')).toBe(true)
  })

  it('影响面积为零的记录仍算实访，该日不可发缺日补测单', () => {
    const created = createEntry('disturbance', {
      干扰类型: '例行巡查',
      影响面积: '0',
      发生日期: TUESDAY,
      登记编号: '',
      负责人: '巡护员',
      生效版本: '',
      附注: '周二零影响面积实访',
    })
    expect(created.ok).toBe(true)
    const result = issueMissingDayOrder(TUESDAY, ['北坡'], '恢复组长')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('实访')
    // 空态也辨明该日已有实报
    const info = emptyStateFor('disturbance', { 发生日期: TUESDAY })!
    expect(info.title).toContain('已有')
    expect(info.actions.length).toBe(0)
  })

  it('已撤回的记录不算实报，撤回后该日可发缺日补测单', () => {
    const created = createEntry('disturbance', {
      干扰类型: '例行巡查',
      影响面积: '0',
      发生日期: WEDNESDAY,
      登记编号: '',
      负责人: '巡护员',
      生效版本: '',
      附注: '北坡',
    })
    expect(created.ok).toBe(true)
    expect(issueMissingDayOrder(WEDNESDAY, ['北坡'], '恢复组长').ok).toBe(false)
    const row = listRows('disturbance').find((r) => r['发生日期'] === WEDNESDAY)!
    const withdrawn = runAction('disturbance', Number(row.id), '撤回记录')
    expect(withdrawn.ok).toBe(true)
    expect(issueMissingDayOrder(WEDNESDAY, ['北坡'], '恢复组长').ok).toBe(true)
  })

  it('同一日期已有有效补测单时不可重复发单', () => {
    expect(issueWednesday().ok).toBe(true)
    const again = issueWednesday()
    expect(again.ok).toBe(false)
    expect(again.message).toContain('不可重复发单')
  })

  it('没有批准人（恢复组长）不可发单', () => {
    const result = issueMissingDayOrder(WEDNESDAY, ['北坡'], '  ')
    expect(result.ok).toBe(false)
  })
})

describe('领取出队与按单号查看', () => {
  it('整单领取后生成出队单号，出队及其原始材料可按单号查看', () => {
    const { orderNo } = issueWednesday()
    const claim = claimDispatch(orderNo!, ['北坡', '南坡'], '恢复组')
    expect(claim.ok).toBe(true)
    expect(claim.dispatchNo).toMatch(/^CD-20260415-/)
    const lines = dispatchDetailLines(claim.dispatchNo!)
    expect(lines.join('\n')).toContain(orderNo)
    expect(lines.join('\n')).toContain('北坡')
    expect(lines.join('\n')).toContain('南坡')
    // 恢复样地待办里能看到待出队的出队单
    const panel = todoPanelFor('restoration')!
    expect(panel.items.some((item) => item.key === claim.dispatchNo)).toBe(true)
  })

  it('出队后状态流转，补测单完成', () => {
    const { orderNo } = issueWednesday()
    const claim = claimDispatch(orderNo!, ['北坡', '南坡'], '恢复组')
    const departed = departDispatch(claim.dispatchNo!)
    expect(departed.ok).toBe(true)
    const order = activeOrderForDate(WEDNESDAY)
    expect(order).toBeDefined()
    expect(order!.status).toBe('已完成')
    // 已完成的单不再出现在恢复样地当前待办
    const panel = todoPanelFor('restoration')!
    expect(panel.items.some((item) => item.key === orderNo)).toBe(false)
    const dispatch = listDispatches().find((d) => d.dispatchNo === claim.dispatchNo)!
    expect(dispatch.status).toBe('已出队')
  })
})

describe('排班冲突与晚交补报', () => {
  it('原巡护员补交北坡后，北坡不可重派，南坡仍可独立出队', () => {
    const { orderNo } = issueWednesday()
    expect(lateReport('北坡').ok).toBe(true)
    const order = activeOrderForDate(WEDNESDAY)!
    const north = order.segments.find((s) => s.plot === '北坡')!
    const south = order.segments.find((s) => s.plot === '南坡')!
    expect(north.status).toBe('已补报')
    expect(south.status).toBe('缺报')
    // 北坡已有巡查不可重派
    const dup = claimDispatch(orderNo!, ['北坡'], '恢复组')
    expect(dup.ok).toBe(false)
    expect(dup.message).toContain('不可重派')
    // 南坡当日仍缺且可独立出队
    const claim = claimDispatch(orderNo!, ['南坡'], '当班现场员')
    expect(claim.ok).toBe(true)
    expect(departDispatch(claim.dispatchNo!).ok).toBe(true)
  })

  it('合格巡护晚交时，尚未出队的出队单取消，不再做相同巡查', () => {
    const { orderNo } = issueWednesday()
    const claim = claimDispatch(orderNo!, ['北坡', '南坡'], '恢复组')
    expect(claim.ok).toBe(true)
    // 原巡护员补交北坡的真实记录
    expect(lateReport('北坡').ok).toBe(true)
    const dispatch = listDispatches().find((d) => d.dispatchNo === claim.dispatchNo)!
    expect(dispatch.status).toBe('已取消')
    const order = activeOrderForDate(WEDNESDAY)!
    expect(order.segments.find((s) => s.plot === '北坡')!.status).toBe('已补报')
    // 南坡未覆盖，回到缺报可重新领取
    expect(order.segments.find((s) => s.plot === '南坡')!.status).toBe('缺报')
    // 已取消的出队单不能再出队
    expect(departDispatch(claim.dispatchNo!).ok).toBe(false)
  })

  it('持有原申请的旧页与刚补交的记录并发：按旧范围领取被核查拦下', () => {
    const { orderNo } = issueWednesday()
    // 旧页仍持有 [北坡, 南坡] 的原申请，此时北坡已被补交覆盖
    expect(lateReport('北坡').ok).toBe(true)
    const stale = claimDispatch(orderNo!, ['北坡', '南坡'], '恢复组')
    expect(stale.ok).toBe(false)
    expect(stale.message).toContain('北坡')
    // 分别核查后，南坡仍可领取
    expect(claimDispatch(orderNo!, ['南坡'], '恢复组').ok).toBe(true)
  })

  it('补交记录被撤回后，对应缺段重新打开', () => {
    const { orderNo } = issueWednesday()
    expect(lateReport('北坡').ok).toBe(true)
    expect(activeOrderForDate(WEDNESDAY)!.segments.find((s) => s.plot === '北坡')!.status).toBe('已补报')
    const row = listRows('disturbance').find((r) => r['发生日期'] === WEDNESDAY)!
    expect(runAction('disturbance', Number(row.id), '撤回记录').ok).toBe(true)
    expect(activeOrderForDate(WEDNESDAY)!.segments.find((s) => s.plot === '北坡')!.status).toBe('缺报')
    expect(claimDispatch(orderNo!, ['北坡'], '恢复组').ok).toBe(true)
  })
})

describe('组长重核与旧单冻结', () => {
  it('组长接下重核后，原组不能抢先按旧单出队，也不能再领取', () => {
    const { orderNo } = issueWednesday()
    const claim = claimDispatch(orderNo!, ['北坡', '南坡'], '恢复组')
    expect(claim.ok).toBe(true)
    const recheck = claimRecheck(orderNo!, '恢复组长')
    expect(recheck.ok).toBe(true)
    // 旧单冻结：待出队的出队单不能出队
    const depart = departDispatch(claim.dispatchNo!)
    expect(depart.ok).toBe(false)
    expect(depart.message).toContain('不能抢先按旧单出队')
    // 也不能按旧单领取新出队
    expect(claimDispatch(orderNo!, ['南坡'], '恢复组').ok).toBe(false)
    // 接件辨明：待出队的缺段提示暂不能出队
    const order = activeOrderForDate(WEDNESDAY)!
    expect(order.status).toBe('重核中')
    expect(segmentNote(order, order.segments.find((s) => s.plot === '南坡')!)).toContain('暂不能出队')
  })

  it('重核中尚未领取的缺段提示等待原组合派工范围重审', () => {
    const { orderNo } = issueWednesday()
    expect(claimRecheck(orderNo!, '恢复组长').ok).toBe(true)
    const order = activeOrderForDate(WEDNESDAY)!
    expect(segmentNote(order, order.segments.find((s) => s.plot === '南坡')!)).toContain('等待原组合派工范围重审')
  })

  it('调整任务须由批准该单的同一个组长领取', () => {
    const { orderNo } = issueWednesday()
    const wrong = claimRecheck(orderNo!, '别人')
    expect(wrong.ok).toBe(false)
    expect(claimRecheck(orderNo!, '恢复组长').ok).toBe(true)
    // 已接下后不能重复领取
    expect(claimRecheck(orderNo!, '恢复组长').ok).toBe(false)
  })

  it('完成重核后按最新实核范围解冻，仍缺的南坡可单独领取', () => {
    const { orderNo } = issueWednesday()
    expect(claimRecheck(orderNo!, '恢复组长').ok).toBe(true)
    // 重核期间补交北坡
    expect(lateReport('北坡').ok).toBe(true)
    const finish = finishRecheck(orderNo!, '恢复组长')
    expect(finish.ok).toBe(true)
    expect(finish.message).toContain('南坡')
    const order = activeOrderForDate(WEDNESDAY)!
    expect(order.status).toBe('待领取')
    expect(order.segments.find((s) => s.plot === '北坡')!.status).toBe('已补报')
    // 接件辨明：南坡是本班可单独领取的缺段
    expect(segmentNote(order, order.segments.find((s) => s.plot === '南坡')!)).toContain('本班可单独领取')
    expect(claimDispatch(orderNo!, ['南坡'], '当班现场员').ok).toBe(true)
  })

  it('非接单人不能完成重核', () => {
    const { orderNo } = issueWednesday()
    expect(claimRecheck(orderNo!, '恢复组长').ok).toBe(true)
    expect(finishRecheck(orderNo!, '其他人').ok).toBe(false)
  })
})

describe('辅助函数', () => {
  it('splitPlots 支持逗号、顿号与空白分隔并去重', () => {
    expect(splitPlots('北坡，南坡, 北坡、西沟；  东谷')).toEqual(['北坡', '南坡', '西沟', '东谷'])
  })

  it('realReportsForDate 只算未撤回且日期精确匹配的记录', () => {
    const rows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, 发生日期: WEDNESDAY, 影响面积: '0' },
      { id: 2, status: '已撤回', pending: false, abnormal: true, 发生日期: WEDNESDAY },
      { id: 3, status: '已确认', pending: false, abnormal: false, 发生日期: '2026-04-15 ' },
    ] as unknown as EntryRow[]
    expect(realReportsForDate(rows, WEDNESDAY).map((r) => r.id)).toEqual([1, 3])
  })
})

describe('性能预算', () => {
  it('3100 条干扰记录下查询不存在日期并计算空态，不超过 85ms', () => {
    const rows: EntryRow[] = []
    for (let i = 1; i <= 3100; i += 1) {
      rows.push({
        id: i,
        status: i % 3 === 0 ? '已确认' : '草稿',
        pending: i % 3 !== 0,
        abnormal: false,
        干扰类型: `类型${i % 7}`,
        影响面积: String(i % 5),
        发生日期: `2026-03-${String((i % 28) + 1).padStart(2, '0')}`,
        登记编号: `DIST-${String(i).padStart(4, '0')}`,
        负责人: `巡护员${i % 9}`,
        生效版本: 'v1',
        附注: `样例${i}`,
      } as unknown as EntryRow)
    }
    // 直接写入模块数据，模拟生产环境已打开 3100 条记录
    saveRows('disturbance', rows)

    const start = performance.now()
    const result = listEntries('disturbance', { 发生日期: WEDNESDAY })
    const info = emptyStateFor('disturbance', { 发生日期: WEDNESDAY })
    const elapsed = performance.now() - start

    expect(result.total).toBe(0)
    expect(info).not.toBeNull()
    expect(info!.actions.some((a) => a.testid === 'issue-missing-day')).toBe(true)
    expect(elapsed).toBeLessThan(85)
  })
})
