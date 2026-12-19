// Offline accounting for one code snapshot. No source reads, server, or model.
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const usage = `node scope.mjs collect INPUT DIR --rev VERSION (--keys field,getter | --label Q1) [--complete] [--base PREVIOUS_DIR]
node scope.mjs list DIR [--by-file] [--offset 0] [--limit 20] [--unassigned]
node scope.mjs audit DIR`
const read = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const write = (file, value) =>
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
const digest = value =>
  createHash('sha256')
    .update(JSON.stringify(value))
    .digest('hex')
const text = s => typeof s === 'string' && s.trim().length > 0
const natural = i => Number.isSafeInteger(i) && i >= 0
const check = (ok, message) => {
  if (!ok) throw Error(message)
}

// Exact LSP URI and range within the same revision. Repeated queries retain provenance.
function position(row) {
  const { uri, range } = row ?? {}
  const { start: s, end: e } = range ?? {}
  check(
    text(uri) &&
      [s?.line, s?.character, e?.line, e?.character].every(natural) &&
      (s.line < e.line || (s.line === e.line && s.character <= e.character)),
    '无效的 LSP Location'
  )
  return [uri, s.line, s.character, e.line, e.character]
}

export function index(snapshot) {
  const queries = new Map(),
    entries = new Map()
  const present = new Set()
  let hits = 0
  for (const { name, complete, rows } of snapshot.batches) {
    check(!queries.get(name), '已收齐的查询不能追加，请换查询名或重建快照 ' + name)
    queries.set(name, complete)
    if (rows.length) present.add(name)
    for (const row of rows) {
      const key = JSON.stringify(position(row))
      if (!entries.has(key))
        entries.set(key, { id: entries.size + 1, uri: row.uri, range: row.range, via: [] })
      const { via } = entries.get(key)
      if (!via.includes(name)) via.push(name)
      hits++
    }
  }
  const partial = [...queries.keys()].filter(name => !queries.get(name))
  const empty = [...queries.keys()].filter(name => queries.get(name) && !present.has(name))
  return { hits, refs: [...entries.values()], partial, empty }
}

function load(dir) {
  const snapshot = read(join(dir, 'snapshot.json'))
  const work = read(join(dir, 'work.json'))
  check(
    text(snapshot.rev) && snapshot.rev === work.rev && digest(snapshot) === work.snapshot,
    '快照与清单版本或内容不匹配，不能沿用位置编号'
  )
  check(Array.isArray(work.items), 'work.json 缺少 items 数组')
  return { snapshot, items: work.items }
}

export function collect(input, dir, opts) {
  check(text(opts.rev) && (opts.keys === undefined) !== (opts.label === undefined), usage)
  const { snapshot, items } = opts.base
    ? load(opts.base)
    : { snapshot: { rev: opts.rev, batches: [] }, items: [] }
  check(snapshot.rev === opts.rev, '只可续接同一版本。版本变化请创建独立快照')
  // Reject any old out-of-range assignments before adding new positions.
  if (opts.base) inspect({ snapshot, items })
  const payload = typeof input === 'string' ? read(input) : input
  check(!payload?.error && !payload?.summary?.errors?.length, '查询或项目报告错误，请先核实')
  const keys = opts.keys !== undefined ? opts.keys.split(',').map(s => s.trim()) : [opts.label.trim()]
  check(keys.every(text) && new Set(keys).size === keys.length, '查询名为空或重复')
  for (const name of keys) {
    const rows = opts.keys ? payload?.[name] : Array.isArray(payload) ? payload : payload?.result
    check(Array.isArray(rows), name + ' 需要 Location[]，缺失或 null 不能当作零命中')
    const origin = opts.origins?.get(name)
    snapshot.batches.push({
      name,
      complete: origin ? origin.complete : !!opts.complete,
      rows,
      ...(origin && { origin })
    })
  }
  const { hits, refs, partial, empty } = index(snapshot)
  mkdirSync(dir, { mode: 0o700 })
  write(join(dir, 'snapshot.json'), snapshot)
  write(join(dir, 'work.json'), { rev: snapshot.rev, snapshot: digest(snapshot), items })
  return {
    rev: snapshot.rev,
    hits,
    unique: refs.length,
    repeated: hits - refs.length,
    partial,
    empty,
    items: items.length
  }
}

function spans(numbers) {
  const result = []
  for (let i = 0; i < numbers.length; i++) {
    const first = numbers[i]
    while (numbers[i + 1] === numbers[i] + 1) i++
    result.push(first === numbers[i] ? String(first) : first + '-' + numbers[i])
  }
  return result.join(',')
}

export function inspect({ snapshot, items }) {
  const { hits, refs, partial, empty } = index(snapshot)
  const owners = refs.map(() => []),
    nodes = new Map(),
    errors = [],
    open = []
  for (const item of items) {
    const { id, status, decision, evidence, next, risk, into } = item
    check(text(id) && !nodes.has(id), '调查编号为空或重复 ' + id)
    nodes.set(id, item)
    check(['待查', '在查', '暂缓', '并入', '已查'].includes(status), id + ' 进度无效')
    check(typeof item.refs === 'string', id + ' 缺少 refs')
    if (!item.refs && !text(item.source)) errors.push(id + ' 无引用项须注明来源 source')
    for (const part of item.refs ? item.refs.split(',') : []) {
      const match = /^(\d+)(?:-(\d+))?$/.exec(part.trim())
      check(match, id + ' 引用格式无效 ' + part)
      const a = Number(match[1]),
        b = Number(match[2] ?? match[1])
      check(a >= 1 && a <= b && b <= refs.length, id + ' 引用越界 ' + part)
      for (let i = a; i <= b; i++) owners[i - 1].push(id)
    }
    const done = status === '已查'
    const merged = status === '并入' || decision === '合并'
    if (!text(risk)) errors.push(id + ' 缺少风险编号 risk')
    if (status !== '待查' && !text(evidence)) errors.push(id + ' 缺少证据或缺口 evidence')
    if (done && !['补测', '复用', '合并', '排除', '待核实'].includes(decision))
      errors.push(id + ' 范围决定无效')
    if (!done && decision !== undefined) errors.push(id + ' 未查完不应写最终决定')
    if (merged ? !text(into) : into !== undefined) errors.push(id + ' 并入目标 into 与决定不符')
    const unresolved = (!done && status !== '并入') || decision === '待核实'
    if (unresolved) open.push({ id, status, decision, next })
    if ((unresolved || decision === '排除') && !text(next)) errors.push(id + ' 缺少下一步或重开条件 next')
  }
  const terminal = new Map()
  for (const start of nodes.keys()) {
    const path = new Set()
    let id = start
    while (text(id) && !terminal.has(id)) {
      if (path.has(id)) {
        errors.push('循环 ' + [...path, id].join(' → '))
        break
      }
      if (!nodes.has(id)) {
        errors.push([...path].at(-1) + ' 并入目标不存在 ' + id)
        break
      }
      path.add(id)
      id = nodes.get(id).into
    }
    const end = terminal.get(id) ?? [...path].at(-1)
    for (const key of path) terminal.set(key, end)
  }
  // A shared test still needs a retained owner. Investigation aliases may share an exclusion.
  for (const { id, decision } of items) {
    const end = terminal.get(id)
    if (decision === '合并' && nodes.get(end)?.decision === '排除')
      errors.push(id + ' 的合并最终指向已排除的 ' + end + '，请保留能实际验证该结果的目标')
  }
  const missing = [],
    duplicate = []
  owners.forEach((ids, i) => {
    if (!ids.length) missing.push(i + 1)
    if (ids.length > 1) duplicate.push({ ref: i + 1, owners: ids })
  })
  const state =
    errors.length || duplicate.length
      ? '冲突'
      : partial.length || open.length || missing.length || !refs.length
      ? '待续查'
      : '结构核对通过'
  const report = {
    rev: snapshot.rev,
    state,
    hits,
    unique: refs.length,
    repeated: hits - refs.length,
    partial,
    empty,
    unassigned: spans(missing),
    duplicate,
    errors,
    open
  }
  return { report, refs, owners }
}

function byFile(refs) {
  const files = new Map()
  for (const { uri, id } of refs) {
    if (!files.has(uri)) files.set(uri, [])
    files.get(uri).push(id)
  }
  return [...files].map(([uri, ids]) => ({ uri, count: ids.length, refs: spans(ids) }))
}

// Eval and the CLI share the same snapshot checks, IDs, pagination and audit.
export function audit(dir) {
  return inspect(load(dir)).report
}

export function record(dir, changes) {
  const { snapshot, items } = load(dir)
  check(Array.isArray(changes) && changes.length, '需要非空调查项数组')
  const updates = new Map(
    changes.map(row => {
      if (!Array.isArray(row.refs)) return [row.id, row]
      check(row.refs.every(natural), row.id + ' 的 refs 数组须为位置编号')
      // Keep repetitions: audit must detect a duplicate even within the same row.
      const refs = spans([...row.refs].sort((a, b) => a - b))
      return [row.id, { ...row, refs }]
    })
  )
  check(updates.size === changes.length, '本批调查编号重复')
  const next = items.map(row => {
    const replacement = updates.get(row.id)
    updates.delete(row.id)
    return replacement ?? row
  })
  next.push(...updates.values())
  const { report } = inspect({ snapshot, items: next })
  if (report.state === '冲突') return { saved: false, ...report }
  const dest = join(dir, 'work.json')
  const tmp = join(dir, 'work-' + randomUUID() + '.tmp')
  write(tmp, { ...read(dest), items: next })
  renameSync(tmp, dest)
  return { saved: true, ...audit(dir) }
}

export function list(dir, { offset = 0, limit = 20, unassigned = false, byFile: group = false } = {}) {
  const { report, refs, owners } = inspect(load(dir))
  check(natural(offset) && natural(limit) && limit > 0 && limit <= 200, 'offset ≥ 0，limit 为 1–200')
  const selected = unassigned ? refs.filter(r => !owners[r.id - 1].length) : refs
  const rows = group ? byFile(selected) : selected
  const slice = rows.slice(offset, offset + limit)
  return {
    rev: report.rev,
    partial: report.partial,
    total: rows.length,
    offset,
    next: offset + limit < rows.length ? offset + limit : null,
    page: group ? slice : slice.map(r => ({ ...r, owners: owners[r.id - 1] }))
  }
}

function run(args) {
  if (args[0] === '--help') {
    console.log(usage)
    return
  }
  const [op, ...rest] = args
  const options =
    op === 'collect'
      ? {
          rev: { type: 'string' },
          keys: { type: 'string' },
          label: { type: 'string' },
          base: { type: 'string' },
          complete: { type: 'boolean' }
        }
      : op === 'list'
      ? {
          offset: { type: 'string' },
          limit: { type: 'string' },
          unassigned: { type: 'boolean' },
          'by-file': { type: 'boolean' }
        }
      : {}
  const { values, positionals: paths } = parseArgs({ args: rest, options, allowPositionals: true })
  if (op === 'collect' && paths.length === 2) return collect(paths[0], paths[1], values)
  check(paths.length === 1 && ['list', 'audit'].includes(op), usage)
  if (op === 'audit') {
    const report = audit(paths[0])
    process.exitCode = { 结构核对通过: 0, 待续查: 2, 冲突: 1 }[report.state]
    return report
  }
  return list(paths[0], {
    offset: Number(values.offset ?? 0),
    limit: Number(values.limit ?? 20),
    unassigned: values.unassigned,
    byFile: values['by-file']
  })
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const output = run(process.argv.slice(2))
    if (output) console.log(JSON.stringify(output, null, 2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
