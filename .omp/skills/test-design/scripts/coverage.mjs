// Count design evidence in finite decision tables. No code or paths from input are executed.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}
function text(value, field) {
  requireThat(typeof value === 'string' && value.trim(), field + ' 必须为非空字符串')
}
function object(value, field, allowed) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value), field + ' 需要对象')
  if (allowed) for (const key of Object.keys(value)) {
    requireThat(allowed.includes(key), field + ' 未知字段 ' + key)
  }
}
function array(value, field, min = 0) {
  requireThat(Array.isArray(value) && value.length >= min, field + ' 至少需要 ' + min + ' 项')
  return value
}
function identifier(value, field) {
  text(value, field)
  requireThat(/^[\p{L}\p{N}_.-]+$/u.test(value), field + ' 标识不合法 ' + value)
}
function index(items, field, keys, min = 0) {
  const entries = new Map()
  for (const item of array(items, field, min)) {
    object(item, field, keys)
    identifier(item.id, field + '.id')
    requireThat(!entries.has(item.id), field + ' 重复 ID ' + item.id)
    entries.set(item.id, item)
  }
  return entries
}
function outcome(value, field) {
  object(value, field)
  requireThat(Object.keys(value).length, field + ' 不可为空')
  for (const [key, v] of Object.entries(value)) {
    text(key, field)
    if (typeof v !== 'boolean' && !Number.isFinite(v)) text(v, field + '.' + key)
  }
}
const matches = (input, when) => Object.keys(when).every(k => input[k] === when[k])

// The reviewer sees no derived table names, point labels, rule model or author answers.
export function blindView(scenarios) {
  object(scenarios, 'scenarios', ['version', 'cases'])
  text(scenarios.version, 'version')
  const cases = index(scenarios.cases, 'scenarios', ['id', 'given', 'when', 'points'])
  return { version: scenarios.version, cases: [...cases.values()].map(({id, given, when}) => {
    text(given, id + '.given')
    text(when, id + '.when')
    return { id, given, when }
  }) }
}

function enumerate(table) {
  const { id, axes, rows } = table
  object(axes, id + '.axes')
  const keys = Object.keys(axes)
  requireThat(keys.length, id + ' 缺少维度')
  let inputs = [{}]
  for (const key of keys) {
    identifier(key, id + ' 维度')
    const values = array(axes[key], id + '.' + key, 1)
    values.forEach(v => text(v, id + '.' + key))
    requireThat(new Set(values).size === values.length, id + ' 维度值重复 ' + key)
    requireThat(inputs.length * values.length <= 4096, id + ' 超过 4096 格，请拆表')
    inputs = inputs.flatMap(input => values.map(v => ({ ...input, [key]: v })))
  }
  for (const row of array(rows, id + '.rows', 1)) {
    object(row, id + ' 规则', ['rule', 'source', 'when', 'expected', 'exclude'])
    identifier(row.rule, id + '.rule')
    text(row.source, row.rule + '.source')
    object(row.when, row.rule + '.when', keys)
    for (const [k, v] of Object.entries(row.when)) {
      requireThat(axes[k].includes(v), row.rule + ' 条件值超出维度 ' + k)
    }
    requireThat(Object.hasOwn(row, 'expected') !== Object.hasOwn(row, 'exclude'),
      row.rule + ' 应在 expected / exclude 中选一项')
    if (Object.hasOwn(row, 'exclude')) text(row.exclude, row.rule + '.exclude')
    else outcome(row.expected, row.rule + '.expected')
  }
  const cells = new Map()
  const excluded = []
  const keyFor = input => JSON.stringify(keys.map(k => input[k]))
  for (const input of inputs) {
    const rules = rows.filter(row => matches(input, row.when))
    requireThat(rules.length === 1, id + ' ' + JSON.stringify(input) +
      (rules.length ? ' 规则重叠' : ' 缺少规则'))
    const { rule, source, exclude, expected } = rules[0]
    if (exclude) excluded.push({ input, rule, source, exclude })
    else cells.set(keyFor(input), { input, rule, source, expected, touchedBy: [], coveredBy: [] })
  }
  requireThat(cells.size, id + ' 没有可行目标')
  return { id, cells, excluded, find(input) {
    object(input, id + '.input', keys)
    requireThat(keys.every(k => Object.hasOwn(input, k)), id + ' 输入维度不完整')
    const cell = cells.get(keyFor(input))
    requireThat(cell, id + ' 输入被排除或不存在 ' + JSON.stringify(input))
    return cell
  } }
}

export function assess(model, scenarios, oracles) {
  object(model, 'model', ['version', 'tables', 'open'])
  text(model.version, 'version')
  for (const q of index(model.open, 'open', ['id', 'source', 'question']).values()) {
    text(q.source, q.id + '.source')
    text(q.question, q.id + '.question')
  }
  const definitions = index(model.tables, 'tables', ['id', 'axes', 'rows'], 1)
  const tables = new Map([...definitions].map(([id, t]) => [id, enumerate(t)]))
  const issues = []
  const modelOnly = scenarios === undefined && oracles === undefined
  if (!modelOnly) {
    for (const file of [scenarios, oracles]) {
      object(file, '用例文件', ['version', 'cases'])
      requireThat(file.version === model.version, '材料版本不一致')
    }
    const cases = index(scenarios.cases, 'scenarios', ['id', 'given', 'when', 'points'])
    const answers = index(oracles.cases, 'oracles', ['id', 'then', 'checks'])
    for (const id of answers.keys()) requireThat(cases.has(id), '答案引用未知用例 ' + id)
    for (const [id, test] of cases) {
      text(test.given, id + '.given')
      text(test.when, id + '.when')
      const points = index(test.points, id + '.points', ['id', 'table', 'input'], 1)
      const answer = answers.get(id)
      const checks = new Map()
      if (answer) {
        text(answer.then, id + '.then')
        for (const check of array(answer.checks, id + '.checks')) {
          object(check, id + ' 检查', ['points', 'expected', 'evidence'])
          text(check.evidence, id + '.evidence')
          outcome(check.expected, id + '.expected')
          for (const pid of array(check.points, id + ' 检查对象', 1)) {
            requireThat(points.has(pid) && !checks.has(pid), id + ' 引用未知或重复检查点 ' + pid)
            checks.set(pid, check)
          }
        }
      }
      // A contradictory or incomplete case cannot establish coverage, even for its other points.
      const before = issues.length
      const candidates = []
      for (const [pid, point] of points) {
        const ref = id + '/' + pid
        const table = tables.get(point.table)
        requireThat(table, ref + ' 未知表 ' + point.table)
        const cell = table.find(point.input)
        const check = checks.get(pid)
        cell.touchedBy.push(ref)
        if (!check || !isDeepStrictEqual(check.expected, cell.expected)) {
          issues.push({ ref, rule: cell.rule, source: cell.source, reason: check ? '预期冲突' : '缺少检查',
            required: cell.expected, proposed: check?.expected ?? null })
        } else candidates.push({ cell, ref, evidence: check.evidence })
      }
      if (before === issues.length) {
        for (const { cell, ref, evidence } of candidates) cell.coveredBy.push({ ref, evidence })
      }
    }
  }
  const groups = [...tables.values()].map(({ id, cells, excluded }) => {
    const targets = [...cells.values()]
    const missing = targets.filter(c => !c.coveredBy.length).map(c => c.input)
    return { id, total: targets.length, touched: targets.filter(c => c.touchedBy.length).length,
      covered: targets.length - missing.length, missing, excluded, targets }
  })
  return { version: model.version, mode: modelOnly ? 'model' : 'design', groups, issues, open: model.open }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const args = process.argv.slice(2)
    const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    if (args[0] === '--blind') {
      requireThat(args.length === 2, '用法：node coverage.mjs --blind scenarios.json')
      console.log(JSON.stringify(blindView(read(args[1])), null, 2))
    } else {
      const strict = args.at(-1) === '--strict'
      if (strict) args.pop()
      requireThat(args.length === 3 || (args.length === 1 && !strict),
        '用法：node coverage.mjs model.json [scenarios.json oracles.json [--strict]]')
      const report = assess(...args.map(read))
      console.log(JSON.stringify(report, null, 2))
      if (strict && (report.issues.length || report.open.length || report.groups.some(g => g.missing.length))) {
        process.exitCode = 2
      }
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
