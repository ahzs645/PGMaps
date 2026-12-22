/**
 * Timber sales: the blocks BC Timber Sales offers together under one timber sale licence. A block is in
 * at most one sale (`Block.sale`), so a sale needs no list of its own to keep in step. A plan with no
 * sales writes and reads as it did before.
 *
 * Offers use BC Timber Sales' own calendar, as its sales schedule publishes it: fiscal 2027 runs from
 * April 2026 to March 2027, and Q1 starts in April.
 *
 * DOM- and network-free.
 */
import { int, object, oneOf, optional, text } from '@/lib/jsonGuards'
import { nextId } from './fieldPlan'
import type { Plan } from './plan'

export const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'] as const
export type Quarter = (typeof QUARTERS)[number]
export interface Offer {
  /** The year the fiscal year ends, as `AUCTION_FISCAL` in the province's sales schedule. */
  fiscal: number
  quarter: Quarter
}
export interface Sale {
  id: string
  /** The licence number once there is one, or any working name. */
  name: string
  /** When it is to be advertised. */
  offer?: Offer
}

export function parseSale(value: unknown, i: number): Sale {
  const label = `timber sale ${i + 1}`
  const s = object(value, label)
  const offer = optional(s, 'offer', (v): Offer => {
    const o = object(v, `${label} offer`)
    return {
      fiscal: int(o.fiscal, `${label} fiscal year`, 1900, 2300),
      quarter: oneOf(o.quarter, `${label} quarter`, QUARTERS),
    }
  })
  return { id: text(s.id, `${label} id`), name: text(s.name, `${label} name`), ...(offer ? { offer } : {}) }
}

/** `2026/27`, from the year the fiscal year ends. */
export const fiscalLabel = (fiscal: number) => `${fiscal - 1}/${String(fiscal % 100).padStart(2, '0')}`
const MONTHS = { Q1: 'Apr–Jun', Q2: 'Jul–Sep', Q3: 'Oct–Dec', Q4: 'Jan–Mar' } as const
/** The calendar year a quarter falls in. */
export const offerYear = ({ fiscal, quarter }: Offer) => (quarter === 'Q4' ? fiscal : fiscal - 1)
/** The first year worth planning a cut in: the same year for a spring or summer offer, else the next. */
export const firstCutYear = ({ fiscal, quarter }: Offer) => (quarter === 'Q1' || quarter === 'Q2' ? fiscal - 1 : fiscal)
export const quarterLabel = (quarter: Quarter) => `${quarter} · ${MONTHS[quarter]}`
export const offerLabel = (offer: Offer) => `${offer.quarter} ${fiscalLabel(offer.fiscal)}`

export const saleOf = (plan: Plan, blockId: string) => {
  const id = plan.blocks.find((b) => b.id === blockId)?.sale
  return id === undefined ? undefined : plan.sales?.find((s) => s.id === id)
}

/** Put blocks in a sale, taking them out of any other, or in none. */
export function setBlockSale(plan: Plan, blockIds: readonly string[], sale: string | undefined): Plan {
  if (sale !== undefined && !plan.sales?.some((s) => s.id === sale)) throw Error('That timber sale is not in the plan.')
  return {
    ...plan,
    blocks: plan.blocks.map((block) => {
      if (!blockIds.includes(block.id) || block.sale === sale) return block
      const next = { ...block, sale }
      if (sale === undefined) delete next.sale
      return next
    }),
  }
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** A new sale holding `blockIds`. Without a name it takes the next free "Sale 1", "Sale 2". */
export function addSale(plan: Plan, blockIds: readonly string[], name = ''): { plan: Plan; id: string } {
  const sales = plan.sales ?? []
  const id = nextId(
    'sale',
    sales.map((s) => s.id),
  )
  let called = name.trim()
  for (let n = 1; !called; n++) if (!sales.some((s) => sameName(s.name, `Sale ${n}`))) called = `Sale ${n}`
  return { plan: setBlockSale({ ...plan, sales: [...sales, { id, name: called }] }, blockIds, id), id }
}

/** Rename a sale or change its offer. `offer: null` clears it. Two sales cannot share a name. */
export function updateSale(plan: Plan, id: string, change: { name?: string; offer?: Offer | null }): Plan {
  const name = change.name?.trim()
  if (name && plan.sales?.some((s) => s.id !== id && sameName(s.name, name)))
    throw Error(`Another timber sale is already called ${name}.`)
  return {
    ...plan,
    sales: plan.sales?.map((s) => {
      if (s.id !== id) return s
      const offer = change.offer === undefined ? s.offer : (change.offer ?? undefined)
      return { id: s.id, name: name || s.name, ...(offer ? { offer } : {}) }
    }),
  }
}

/** Remove a sale. Its blocks stay in the plan, in no sale. */
export function removeSale(plan: Plan, id: string): Plan {
  const { sales = [], ...rest } = setBlockSale(
    plan,
    plan.blocks.filter((b) => b.sale === id).map((b) => b.id),
    undefined,
  )
  const left = sales.filter((s) => s.id !== id)
  return left.length ? { ...rest, sales: left } : rest
}

/** Blocks in no sale whose file gave a licence number. */
export const licensedBlocks = (plan: Plan) => plan.blocks.filter((b) => b.licence && !b.sale)

/** Group blocks by the licence number their file gave, into the sale of that name where there is one. */
export function groupByLicence(plan: Plan, blockIds?: readonly string[], offers?: ReadonlyMap<string, Offer>): Plan {
  let next = plan
  for (const block of licensedBlocks(plan)) {
    if (blockIds && !blockIds.includes(block.id)) continue
    const held = next.sales?.find((s) => sameName(s.name, block.licence!))
    if (held) next = setBlockSale(next, [block.id], held.id)
    else {
      const made = addSale(next, [block.id], block.licence)
      const offer = offers?.get(block.licence!)
      next = offer ? updateSale(made.plan, made.id, { offer }) : made.plan
    }
  }
  return next
}
