// MOVE-2，练习中的时段均在未来，且可预约。
export function save(state, row) {
  state.bookings.set(row.id, row)
  state.messages.push({
    topic: 'appointment.saved.v1',
    key: row.id,
    payload: { id: row.id, slot: row.slot, version: row.version }
  })
}

export function move(state, id, slot) {
  const row = state.bookings.get(id)
  save(state, { ...row, slot, version: row.version + 1 })
}

export const slotLabel = row => row.slot
export const receipt = row => ({ id: row.id, cents: row.cents })
