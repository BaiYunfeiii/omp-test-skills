import test from 'node:test'
import assert from 'node:assert/strict'
import { save, move, slotLabel, receipt } from './booking.mjs'
import { dispatch } from './reminder.mjs'

function fixture() {
  const state = { bookings: new Map(), messages: [], sent: new Set(), outbox: [] }
  save(state, { id: 'A', slot: '09:00', version: 1, cents: 8000 })
  return state
}

test('T1 改期两次保留同一预约和票价', () => {
  const s = fixture()
  move(s, 'A', '10:00')
  move(s, 'A', '11:00')
  assert.equal(s.bookings.size, 1)
  const current = s.bookings.get('A')
  assert.equal(slotLabel(current), '11:00')
  assert.deepEqual(receipt(current), { id: 'A', cents: 8000 })
})

test('T2 改期后只发一次', () => {
  const s = fixture()
  move(s, 'A', '10:00')
  for (const message of [...s.messages, ...s.messages]) dispatch(s, message)
  assert.equal(s.outbox.length, 1)
})
