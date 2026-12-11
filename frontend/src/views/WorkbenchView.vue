<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <section v-if="todoPanel" class="todo-panel" data-testid="todo-panel">
      <h3 class="panel-title">{{ todoPanel.title }}</h3>
      <p v-if="!todoPanel.items.length" class="panel-empty">{{ todoPanel.emptyText }}</p>
      <article v-for="item in todoPanel.items" :key="item.key" class="todo-item" :data-testid="`todo-${item.key}`">
        <strong class="todo-title">{{ item.title }}</strong>
        <ul class="todo-lines">
          <li v-for="line in item.lines" :key="line">{{ line }}</li>
        </ul>
        <div v-if="item.actions.length" class="row-actions">
          <button
            v-for="action in item.actions"
            :key="action.testid"
            class="link"
            type="button"
            :data-testid="action.testid"
            @click="runTodoAction(action)"
          >
            {{ action.label }}
          </button>
        </div>
      </article>
      <div v-if="todoPanel.lookup" class="lookup-bar">
        <input
          v-model="lookupNo"
          :placeholder="todoPanel.lookup.placeholder"
          :data-testid="`${todoPanel.lookup.testid}-input`"
        />
        <button class="btn" type="button" :data-testid="`${todoPanel.lookup.testid}-run`" @click="runLookup">
          {{ todoPanel.lookup.label }}
        </button>
      </div>
      <ul v-if="lookupLines.length" class="lookup-result" data-testid="dispatch-lookup-result">
        <li v-for="line in lookupLines" :key="line">{{ line }}</li>
      </ul>
    </section>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in displayRows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>
    <p v-if="rows.length > MAX_DISPLAY_ROWS" class="table-cap" data-testid="rows-cap">
      共 {{ rows.length }} 条匹配，仅显示前 {{ MAX_DISPLAY_ROWS }} 条，可用查询条件缩小范围
    </p>

    <section v-if="emptyInfo" class="empty-panel" data-testid="empty-state-panel">
      <h3 class="panel-title">{{ emptyInfo.title }}</h3>
      <p class="panel-desc">{{ emptyInfo.description }}</p>
      <ul v-if="emptyInfo.notes?.length" class="panel-notes">
        <li v-for="note in emptyInfo.notes" :key="note">{{ note }}</li>
      </ul>
      <div v-if="emptyInfo.fields?.length" class="empty-fields">
        <label v-for="field in emptyInfo.fields" :key="field.key" class="filter-item">
          <span>{{ field.label }}</span>
          <input
            v-model="emptyValues[field.key]"
            :placeholder="field.placeholder"
            :data-testid="`empty-field-${field.key}`"
          />
        </label>
      </div>
      <div v-if="emptyInfo.actions.length" class="page-actions">
        <template v-for="action in emptyInfo.actions" :key="action.testid">
          <RouterLink v-if="action.to" :to="action.to" class="btn" :data-testid="action.testid">
            {{ action.label }}
          </RouterLink>
          <button v-else class="btn primary" type="button" :data-testid="action.testid" @click="runEmptyAction(action)">
            {{ action.label }}
          </button>
        </template>
      </div>
    </section>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="noticeMessage" class="notice-text" data-testid="notice">{{ noticeMessage }}</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  emptyStateFor,
  listEntries,
  moduleMeta,
  runAction as applyAction,
  todoPanelFor,
} from '@/api/local-service'
import type { EmptyStateAction, EmptyStateInfo, EntryRow, TodoAction, TodoPanel } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const noticeMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const emptyInfo = ref<EmptyStateInfo | null>(null)
const emptyValues = ref<Record<string, string>>({})
const todoPanel = ref<TodoPanel | null>(null)
const lookupNo = ref('')
const lookupLines = ref<string[]>([])

// 渲染上限：大量记录时只渲染前若干行，保证查询与空态切换在性能预算内完成。
const MAX_DISPLAY_ROWS = 200
const displayRows = computed(() => rows.value.slice(0, MAX_DISPLAY_ROWS))

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

async function runEmptyAction(action: EmptyStateAction) {
  errorMessage.value = ''
  noticeMessage.value = ''
  if (!action.run) return
  try {
    const result = await action.run({ ...emptyValues.value })
    if (result.ok) {
      noticeMessage.value = result.message
    } else {
      errorMessage.value = result.message
    }
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

async function runTodoAction(action: TodoAction) {
  errorMessage.value = ''
  noticeMessage.value = ''
  try {
    const result = await action.run()
    if (result.ok) {
      noticeMessage.value = result.message
    } else {
      errorMessage.value = result.message
    }
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

function runLookup() {
  errorMessage.value = ''
  lookupLines.value = todoPanel.value?.lookup?.run(lookupNo.value) ?? []
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    const info = payload.items.length === 0 ? emptyStateFor(meta.key, { ...filters.value }) : null
    emptyInfo.value = info
    emptyValues.value = Object.fromEntries((info?.fields ?? []).map((field) => [field.key, field.default ?? '']))
    todoPanel.value = todoPanelFor(meta.key)
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>
