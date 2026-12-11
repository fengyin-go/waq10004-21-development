import type { EmptyStateInfo, EntryRow } from '@/data/types'
import {
  activeOrderForDate,
  isValidDateText,
  issueMissingDayOrder,
  realReportsForDate,
  splitPlots,
  syncLateReport,
  weekdayCN,
} from '@/domain/missing-day'
import { listRows } from '@/data/local-store'

export const MODULE = 'disturbance'
export const ENTITY = '干扰记录'
export const NAME = '干扰记录'
export const OPERATION_TERM = "确认记录"
export const FIELDS = ["干扰类型", "影响面积", "发生日期", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["干扰类型", "影响面积", "发生日期"]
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

// 登记或状态流转后，同步该发生日期的缺日补测单：
// 补交的实报会覆盖对应缺段，撤回的记录会让缺段重新打开。
export function afterMutation(row: EntryRow): void {
  const date = String(row['发生日期'] ?? '').trim()
  if (date) syncLateReport(date)
}

// 按发生日期查询得到 0 条时的空态处置：
// 辨认该日是真没有实地巡查（未报日期，可发缺日补测单），还是已有实报。
// 有记录且影响面积等于 0 的照常视为已巡查，不算缺日。
export function emptyState(filters: Record<string, string>): EmptyStateInfo | null {
  const date = filters['发生日期']?.trim() ?? ''
  if (!date) return null
  if (!isValidDateText(date)) {
    return {
      title: `发生日期「${date}」格式应为 YYYY-MM-DD`,
      description: '请按 年-月-日 查询发生日期，才能辨认是否为未报日期。',
      actions: [],
    }
  }
  const weekday = weekdayCN(date)
  const reports = realReportsForDate(listRows(MODULE), date)
  if (reports.length) {
    return {
      title: `${date}（${weekday}）已有 ${reports.length} 条实报记录`,
      description: '该日不算缺日：存在未撤回的干扰记录即算正常巡查，影响面积等于 0 也是实访。',
      notes: reports.map(
        (row) =>
          `${String(row['登记编号'] || row.id)} · ${String(row['干扰类型'] ?? '')} · 影响面积 ${String(row['影响面积'] ?? '')} · ${String(row.status)}`,
      ),
      actions: [],
    }
  }
  const existing = activeOrderForDate(date)
  if (existing) {
    return {
      title: `${date}（${weekday}）没有查到实报干扰记录`,
      description: `该缺日已发缺日补测单 ${existing.orderNo}（状态：${existing.status}）。查询无数据后可进入恢复样地，从当前待办找到针对该缺日的出队申请办出队。`,
      notes: existing.segments.map((seg) => `${seg.plot}：${seg.status}`),
      actions: [{ label: '去恢复样地办出队', testid: 'goto-restoration', to: '/restoration' }],
    }
  }
  return {
    title: `${date}（${weekday}）没有查到实报干扰记录`,
    description:
      '该日属于未报日期：查不到任何未撤回的干扰记录。可提交缺日补测单，由恢复组长批准后，恢复样地即可从当前待办领取出队。',
    notes: ['有日期且影响面积为零的记录仍算正常巡查；只有查不到实报的日子才可发缺日补测单。'],
    fields: [
      { key: 'plots', label: '缺报地块', placeholder: '逗号分隔，如 北坡，南坡', default: '北坡，南坡' },
      { key: 'approver', label: '批准人（恢复组长）', placeholder: '恢复组长', default: '恢复组长' },
    ],
    actions: [
      {
        label: '提交缺日补测单',
        testid: 'issue-missing-day',
        run: (values) =>
          issueMissingDayOrder(date, splitPlots(values.plots ?? ''), (values.approver ?? '').trim() || '恢复组长'),
      },
    ],
  }
}
