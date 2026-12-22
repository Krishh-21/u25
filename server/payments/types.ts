import type { PaymentState } from '../../shared/contracts.ts'

export type Mode = 'test' | 'live'
export type Intent = {
  reference: string
  amount: number
  account: string
  auditRefunds?: boolean
  linkId?: string
  orderId?: string
  paymentId?: string
  transferId?: string
}
export type Observation = Pick<Intent, 'linkId' | 'orderId' | 'paymentId' | 'transferId'> & {
  status: Exclude<PaymentState, 'creating' | 'disputed'>
  refunded?: number
  url?: string
}

export interface CheckoutGateway {
  readonly mode: Mode
  active(account: string, product: string): Promise<boolean>
  create(input: Intent): Promise<Observation>
  inspect(input: Intent): Promise<Observation | null>
  cancel(input: Intent): Promise<Observation>
  verify(raw: Buffer, signature: string): boolean
  referenceFor?(paymentId: string): Promise<string | undefined>
  cleared?(disputeId: string, paymentId: string): Promise<boolean>
  loss?(disputeId: string, paymentId: string): Promise<boolean>
}

export type Payment = {
  reference: string
  collab: string
  payer: string
  maker: string
  version: number
  mode: Mode
  account: string
  product: string | null
  amount: number
  refunded: number
  link_id: string | null
  order_id: string | null
  payment_id: string | null
  transfer_id: string | null
  status: PaymentState
  revision: number
  created_at: string
  updated_at: string
}

export function toIntent(row: Payment): Intent {
  return {
    reference: row.reference,
    amount: row.amount,
    account: row.account,
    auditRefunds: row.status === 'review',
    linkId: row.link_id ?? undefined,
    orderId: row.order_id ?? undefined,
    paymentId: row.payment_id ?? undefined,
    transferId: row.transfer_id ?? undefined,
  }
}
