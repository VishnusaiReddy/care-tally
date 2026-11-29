const completedActions = new Set([
  'saved', 'notSaved', 'deleted', 'notDeleted', 'paymentsCleared', 'wiped', 'paymentUndone', 'noDeleteMatch',
])

export function expireLiveResult(key, reset) {
  if (!completedActions.has(key)) return
  const timer = setTimeout(reset, 3000)
  return () => clearTimeout(timer)
}
