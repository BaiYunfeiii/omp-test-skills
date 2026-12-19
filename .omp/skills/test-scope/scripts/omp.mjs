// Import in an OMP JavaScript Eval cell. The host keeps its normal LSP approval policy.
import { readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { collect, list } from './scope.mjs'
export { list, audit, record } from './scope.mjs'

function locate({ file, line, symbol, column }) {
  if (
    !file ||
    !Number.isInteger(line) ||
    line < 1 ||
    typeof symbol !== 'string' ||
    !/^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u.test(symbol)
  )
    throw Error('目标需要 file、从 1 开始的 line 和单个 symbol')
  const path = resolve(file)
  const local = relative(realpathSync('.'), realpathSync(path))
  if (isAbsolute(local) || local.split(sep).some(s => s === '..' || s === '.archived'))
    throw Error('目标须在当前工作区内')
  const source = readFileSync(path, 'utf8').split(/\r?\n/)[line - 1]
  if (!source) throw Error('没有该行 ' + file + ':' + line)
  const positions = []
  const ident = c => !!c && /[\p{ID_Continue}$]/u.test(c)
  for (let i = source.indexOf(symbol); i >= 0; i = source.indexOf(symbol, i + symbol.length)) {
    if (!ident(source[i - 1]) && !ident(source[i + symbol.length])) positions.push(i)
  }
  const character = column === undefined && positions.length === 1 ? positions[0] : column - 1
  if (!positions.includes(character)) throw Error(file + ':' + line + ' 请核对符号或指定从 1 开始的 column')
  return {
    selection: positions.length === 1 ? symbol : symbol + '#' + (positions.indexOf(character) + 1),
    payload: {
      textDocument: { uri: pathToFileURL(path).href },
      position: { line: line - 1, character },
      context: { includeDeclaration: false }
    }
  }
}

async function query(lsp, target, { selection, payload }) {
  const { file, line, symbol } = target
  const method = 'textDocument/references'
  let previousEmptyServer
  // Warm the same project and compare the declaration-inclusive count locally.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise(done => setTimeout(done, 1000 * attempt))
    const warm = await lsp({ action: 'references', file, line, symbol: selection, timeout: 60 })
    if (!warm?.details?.success) throw Error('OMP references 失败，检查项目、符号与索引')
    const result = await lsp({
      action: 'request',
      file,
      query: method,
      payload: JSON.stringify(payload),
      timeout: 60
    })
    const server = result?.details?.serverName
    const prefix = server + ' ← ' + method + ':\n'
    if (!server || !result?.details?.success || !result.text?.startsWith(prefix))
      throw Error('OMP 原始引用请求失败或格式不符，检查会话权限和服务器')
    const rows = JSON.parse(result.text.slice(prefix.length))
    if (!Array.isArray(rows)) throw Error('LSP 未返回完整位置数组，不推断零引用')
    const status = await lsp({ action: 'status' })
    const count = Number(/Found (\d+) reference\(s\)/.exec(warm.text)?.[1])
    const ready = status?.details?.success && status.text.includes(server + ' (ready)')
    const consistent =
      !!ready &&
      server === warm.details.serverName &&
      [0, 1].includes(count - rows.length) &&
      !/still indexing|cannot load the checkout/i.test(warm.text)
    // An empty array can be a cold index. Require two ready answers with a declaration.
    const empty = consistent && rows.length === 0 && count === 1
    const complete = consistent && (rows.length > 0 || (empty && previousEmptyServer === server))
    previousEmptyServer = empty ? server : undefined
    if (complete || attempt === 2)
      return {
        rows,
        origin: {
          server,
          file,
          line,
          symbol,
          position: payload.position,
          withDeclaration: Number.isFinite(count) ? count : null,
          attempts: attempt + 1,
          complete
        }
      }
  }
}

export async function capture(lsp, { dir, rev, targets, base }) {
  if (!dir || !rev || !Array.isArray(targets) || !targets.length) throw Error('需要 dir、rev 和 targets')
  const packet = Object.create(null)
  const origins = new Map()
  for (const target of targets) {
    const payload = locate(target)
    const name = target.name ?? target.symbol
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim() !== name ||
      name.includes(',') ||
      origins.has(name)
    )
      throw Error('每个目标需要唯一、无逗号的 name')
    const { rows, origin } = await query(lsp, target, payload)
    packet[name] = rows
    origins.set(name, origin)
  }
  const counts = collect(packet, dir, { rev, base, keys: [...origins.keys()].join(','), origins })
  const { page, next } = list(dir, { byFile: true })
  return {
    ...counts,
    queries: [...origins].map(([name, o]) => ({
      name,
      server: o.server,
      count: packet[name].length,
      attempts: o.attempts
    })),
    files: page.map(({ uri, ...rest }) => ({ file: uri.split('/').at(-1), ...rest })),
    next
  }
}
