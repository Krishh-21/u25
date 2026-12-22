import { randomBytes } from 'node:crypto'
import type { LaunchSite } from '../shared/contracts.ts'
import type { Delivery } from '../server/people/mail.ts'
import type { CheckoutGateway, Observation } from '../server/payments/types.ts'

export const secret = () => randomBytes(24).toString('base64url')
export function productionInputs(database: string) {
  return {
    NODE_ENV: 'production',
    PUBLIC_ORIGIN: 'https://site.example.test',
    FEATFOLK_DB: database,
    FEATFOLK_OPERATOR: 'Operator for isolated checks',
    FEATFOLK_SUPPORT_EMAIL: 'operator@example.test',
    FEATFOLK_MAIL_FROM: 'accounts@example.test',
    RESEND_API_KEY: 're_' + secret(),
    FEATFOLK_MAIL_KEY: randomBytes(32).toString('hex'),
  }
}

export function mailHarness() {
  const messages: Delivery[] = []
  const mail = {
    key: randomBytes(32),
    send: async (item: Delivery) => {
      messages.push(item)
    },
  }
  const site: LaunchSite = {
    operator: 'Operator for isolated checks',
    supportEmail: 'operator@example.test',
    payments: 'off',
    policyVersion: 'release-1',
    rehearsal: true,
  }
  return { messages, launch: { mail, site } }
}

/** This exists only in the isolated tests. No live site option creates or imports it. */
export function checkoutHarness() {
  const account = 'acc_TestCreator001'
  const product = 'acc_prd_TestProduct001'
  const url = 'https://rzp.io/i/isolated'
  const linkId = 'plink_TestReceipt001'
  let attempts = 0
  let observation: Observation = { status: 'open', linkId, url }
  const gateway: CheckoutGateway = {
    mode: 'test',
    active: async (a, p) => a === account && p === product,
    create: async () => {
      attempts++
      return observation
    },
    inspect: async () => observation,
    cancel: async () => ({ status: 'cancelled', linkId }),
    verify: () => false,
  }
  const settle = () => {
    observation = {
      status: 'settled',
      linkId,
      orderId: 'order_TestReceipt001',
      paymentId: 'pay_TestReceipt001',
      transferId: 'trf_TestReceipt001',
    }
  }
  return { account, product, url, gateway, attempts: () => attempts, settle }
}
