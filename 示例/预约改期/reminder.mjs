// MOVE-1 与 MOVE-2 共用的串行消费者。outbox 表示实际发出的提醒。
export function dispatch(state, message) {
  if (message.topic !== 'appointment.saved.v1') return
  if (state.sent.has(message.key)) return
  state.outbox.push({ id: message.key, slot: message.payload.slot })
  state.sent.add(message.key)
}
