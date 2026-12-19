// 评审后复算。只枚举每份计划恰好送达两次的有限样本。
import assert from 'node:assert/strict'
import { save, move } from './booking.mjs'
import { dispatch } from './reminder.mjs'

function* deliveries(remaining, prefix = []) {
  if (!remaining.length) {
    yield prefix
    return
  }
  for (const i of new Set(remaining)) {
    const rest = [...remaining]
    rest.splice(rest.indexOf(i), 1)
    yield* deliveries(rest, [...prefix, i])
  }
}

function replay(slots, order) {
  const s = { bookings: new Map(), messages: [], sent: new Set(), outbox: [] }
  save(s, { id: 'A', slot: slots[0], version: 1, cents: 8000 })
  for (const slot of slots.slice(1)) move(s, 'A', slot)
  assert.equal(s.messages.length, slots.length)
  for (const index of order) dispatch(s, s.messages[index])
  return s.outbox
}

const slots = ['09:00', '10:00', '11:00']
for (let n = 1; n <= slots.length; n++) {
  const plan = slots.slice(0, n)
  const ids = plan.map((_, index) => index)
  const expected = plan.at(-1)
  let total = 0, once = 0, latest = 0, witness
  for (const order of deliveries([...ids, ...ids])) {
    const out = replay(plan, order)
    total++
    if (out.length === 1) once++
    if (out.length === 1 && out[0].id === 'A' && out[0].slot === expected) latest++
    else witness ??= { order, expected, out }
  }
  assert.equal(total, [0, 1, 6, 90][n])
  console.log({ moves: n - 1, total, once, latest, failures: total - latest })
  if (witness) console.log('首个不符合 R2 的顺序', JSON.stringify(witness))
}
// 统计程序运行完毕不表示业务通过。单独打印原测试 T2 的实际提醒。
console.log('T2', replay(slots.slice(0, 2), [0, 1, 0, 1]))
