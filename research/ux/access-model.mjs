// Executable proposal only. No routes, cookies, USB or payment provider.
// principal and order represent *verified server records*, never request data.
const plans = new Map([['month',20],['term',100]])
const operations = new Set(['hand.apply','image.trace','page.render','series.prepare','ai.generate'])
const no = Object.freeze({allow:false})
const yes = Object.freeze({allow:true})

export function decide({principal,order,now}, request) {
  // Public output is one immutable resource. No file, document or job payload.
  if (request?.operation==='sample' && Object.keys(request).length===1) {
    return {allow:true,asset:'sample-v1'}
  }
  if (!operations.has(request?.operation) ||
      !principal?.id || principal.kind!=='customer' ||
      order?.owner!==principal.id || order.status!=='paid' ||
      !plans.has(order.plan) || !Number.isSafeInteger(order.starts) ||
      !Number.isSafeInteger(order.ends) || !Number.isSafeInteger(now) ||
      now<order.starts || now>=order.ends) return no
  if (request.operation==='ai.generate') {
    if (!Number.isSafeInteger(order.used) || order.used<0 || order.used>=plans.get(order.plan)) return no
    // The actual store must reserve in a transaction before calling a provider.
    return {allow:true,requiresReservation:true}
  }
  return yes
}
