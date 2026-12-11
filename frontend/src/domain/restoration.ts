import type { EntryRow, TodoItem, TodoPanel } from '@/data/types'
import {
  claimDispatch,
  claimRecheck,
  departDispatch,
  dispatchDetailLines,
  finishRecheck,
  listDispatches,
  listOrders,
  segmentNote,
  weekdayCN,
} from '@/domain/missing-day'

export const MODULE = 'restoration'
export const ENTITY = '恢复样地'
export const NAME = '恢复样地'
export const OPERATION_TERM = "确认记录"
export const FIELDS = ["恢复措施", "实施年份", "覆盖面积", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["恢复措施", "实施年份", "覆盖面积"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认记录": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

// 恢复样地当前待办：针对缺日的出队申请（缺日补测单）与已领取的真实出队。
// 每笔出队及其原始材料可按单号查看；接件时辨明缺段是本班可单独领取，还是等待组合范围重审。
export function todoPanel(): TodoPanel {
  const items: TodoItem[] = []
  const orders = listOrders().filter((order) => order.status !== '已完成' && order.status !== '已取消')
  for (const order of orders) {
    const lines = [
      `批准人（恢复组长）：${order.approver} · 状态：${order.status}${order.recheckBy ? ` · ${order.recheckBy} 已接下重核` : ''}`,
      ...order.segments.map((seg) => segmentNote(order, seg)),
    ]
    const actions: TodoItem['actions'] = []
    if (order.recheckBy) {
      actions.push({
        label: '完成重核',
        testid: `recheck-finish-${order.orderNo}`,
        run: () => finishRecheck(order.orderNo, order.recheckBy as string),
      })
    } else {
      for (const seg of order.segments.filter((item) => item.status === '缺报')) {
        actions.push({
          label: `单独领取${seg.plot}`,
          testid: `claim-${order.orderNo}-${seg.plot}`,
          run: () => claimDispatch(order.orderNo, [seg.plot], '当班现场员'),
        })
      }
      const missing = order.segments.filter((item) => item.status === '缺报').map((item) => item.plot)
      if (missing.length > 1) {
        actions.push({
          label: '整单领取剩余缺段',
          testid: `claim-${order.orderNo}-all`,
          run: () => claimDispatch(order.orderNo, missing, '恢复组'),
        })
      }
      actions.push({
        label: '领取调整任务（重核组合范围）',
        testid: `recheck-${order.orderNo}`,
        run: () => claimRecheck(order.orderNo, order.approver),
      })
    }
    items.push({
      key: order.orderNo,
      title: `缺日补测单 ${order.orderNo} · ${order.date}（${weekdayCN(order.date)}）`,
      lines,
      actions,
    })
  }
  for (const dispatch of listDispatches()) {
    const lines = [
      `来源缺日补测单：${dispatch.orderNo} · 地块：${dispatch.plots.join('、')} · 领取：${dispatch.team} · 状态：${dispatch.status}`,
    ]
    if (dispatch.note) lines.push(dispatch.note)
    const actions: TodoItem['actions'] = []
    if (dispatch.status === '待出队') {
      actions.push({
        label: '出队',
        testid: `depart-${dispatch.dispatchNo}`,
        run: () => departDispatch(dispatch.dispatchNo),
      })
    }
    items.push({
      key: dispatch.dispatchNo,
      title: `出队单 ${dispatch.dispatchNo} · ${dispatch.date}（${weekdayCN(dispatch.date)}）`,
      lines,
      actions,
    })
  }
  return {
    title: '缺日补测待办',
    emptyText: '当前没有针对缺日的出队申请。在干扰记录按发生日期查询到无数据时，可提交缺日补测单。',
    items,
    lookup: {
      label: '按单号查看',
      placeholder: '输入缺日补测单号或出队单号',
      testid: 'dispatch-lookup',
      run: (no) => dispatchDetailLines(no),
    },
  }
}
