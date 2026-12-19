// Optional local handoff. No browser, model, network or automatic workspace discovery.
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
function regular(path) {
  if (!lstatSync(path).isFile()) throw Error('只接受普通文件 ' + path)
  const data = readFileSync(path)
  const body = new TextDecoder('utf-8', {fatal:true}).decode(data)
  if (body.includes('\0') || !body.trim()) throw Error('材料不得为空或为二进制文件 ' + path)
  return data
}
const writeNew = (path, body) => writeFileSync(path, body, {flag:'wx',mode:0o600})

export function start(brief, dir) {
  const data = regular(brief)
  mkdirSync(dir, {mode:0o700})
  writeNew(join(dir,'brief.md'),data)
  const digest = hash(data)
  writeNew(join(dir,'start.sha256'),digest + '\n')
  return digest
}

function fingerprints(dir) {
  if (!lstatSync(dir).isDirectory()) throw Error('交接目录无效')
  const brief = hash(regular(join(dir,'brief.md')))
  if (brief !== regular(join(dir,'start.sha256')).toString().trim()) throw Error('任务书已变更')
  return {brief, blackbox:hash(regular(join(dir,'blackbox.md')))}
}

export function seal(dir) {
  const record = {...fingerprints(dir), sealedAt:new Date().toISOString()}
  const data = JSON.stringify(record, null, 2) + '\n'
  writeNew(join(dir,'sealed.json'),data)
  return hash(data)
}

export function verify(dir, expected) {
  const now = fingerprints(dir)
  const data = regular(join(dir,'sealed.json'))
  const stamp = hash(data)
  if (expected !== undefined && stamp !== expected) throw Error('封存摘要与外部留存值不符')
  const saved = JSON.parse(data.toString())
  if (saved.brief !== now.brief || saved.blackbox !== now.blackbox) throw Error('任务书或黑盒记录与封存时不符')
  return stamp
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [op,a,b,...extra] = process.argv.slice(2)
  try {
    if (extra.length || !a) throw Error('参数数量不符')
    if (op === 'start' && b) console.log('任务书 SHA-256',start(a,b))
    else if (op === 'seal' && b === undefined) console.log('封存 SHA-256',seal(a))
    else if (op === 'verify') console.log(b ? '外部摘要与正文一致' : '正文与本地记录一致，未对照外部摘要',verify(a,b))
    else throw Error('命令或参数不符')
  } catch (e) {
    console.error(e.message)
    console.error('用法  start brief.md newDir | seal dir | verify dir [sha256]')
    process.exitCode = 1
  }
}
