import { DurableObject } from 'cloudflare:workers'
import { initialize, reserve, notify } from './budget.mjs'
export { default } from './gateway.mjs'

export class ReadBudget extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    initialize(ctx.storage.sql)
  }
  reserve() {
    return reserve(this.ctx.storage, Date.now())
  }
  alarm() {
    return notify(this.ctx.storage, this.env, Date.now())
  }
}
