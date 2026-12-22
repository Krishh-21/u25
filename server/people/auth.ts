import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { parseCookie, stringifySetCookie } from 'cookie'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { roles } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { now } from '../db/store.ts'
import { isRestricted } from '../db/moderation.ts'
import { check, conflict, missing } from '../errors.ts'
import { blankProfile, createPerson, displayName, oid } from './profiles.ts'
import { canReset, emailAddress, redeem, requestCode } from './mail.ts'
import { acquire } from '../launch/quota.ts'
import type { Ownership } from './ownership.ts'
import { acceptTerms, consentFields, passwordNotice, verified, verify } from './ownership.ts'

const lifetime = 14 * 24 * 60 * 60
const pwd = z
  .string()
  .min(10)
  .max(128)
  .refine((value) => value.trim().length >= 10, 'Use at least 10 non-padding characters.')
const login = z.strictObject({
  role: z.enum(roles),
  email: emailAddress,
  password: z.string().min(1).max(128),
})
const registration = login.extend({ name: displayName, password: pwd })
const change = z.strictObject({ current: z.string().min(1).max(128), password: pwd })
const confirmation = change.pick({ current: true })
const recoverInput = login.extend({ password: pwd, code: z.string().min(1).max(128) })
const demoLogin = z.strictObject({ profileId: oid })
const securePassword = pwd.refine(
  (value) => Array.from(value.trim()).length >= 15,
  'Use at least 15 characters for your new password.',
)
const emailCode = z.string().regex(/^[0-9]{8}$/)
const signup = registration.extend({ ...consentFields, password: securePassword, emailCode })
const reset = recoverInput.extend({ password: securePassword, code: emailCode })

// OWASP's 32 MiB scrypt profile. The random salt and algorithm version are stored per account.
const withPasswordCapacity = acquire(10)
const derive = (password: string, salt: string) =>
  withPasswordCapacity(
    () =>
      new Promise<Buffer>((resolve, reject) => {
        scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 }, (err, key) =>
          err ? reject(err) : resolve(key),
        )
      }),
  )
const token = () => randomBytes(32).toString('base64url')
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const fakeSalt = token()

function recoveryDigest(code: string) {
  return digest('featfolk-recovery-v1:' + code.toUpperCase().replace(/[\s-]/g, ''))
}

function replaceCode(store: Store, id: string) {
  const code = randomBytes(16).toString('hex').toUpperCase().match(/.{4}/g)!.join('-')
  store.run(
    `INSERT INTO recovery (person,digest,issued_at) VALUES(?,?,?)
    ON CONFLICT(person) DO UPDATE SET digest=excluded.digest, issued_at=excluded.issued_at`,
    id,
    recoveryDigest(code),
    now(),
  )
  return { code }
}

async function seal(password: string) {
  const salt = token()
  return ['scrypt1', salt, (await derive(password, salt)).toString('hex')].join('$')
}

async function matches(password: string, hash?: string | null) {
  const [version, salt, expected] = hash?.split('$') ?? []
  const actual = await derive(password, salt || fakeSalt)
  const reference = expected ? Buffer.from(expected, 'hex') : Buffer.alloc(64)
  return reference.length === actual.length && timingSafeEqual(actual, reference) && version === 'scrypt1'
}

export type AuthSettings = { secure: boolean; demo: boolean; launch?: Ownership }
type Account = { id: string; password: string | null; role: string; demo: number }
export function authService(store: Store, settings: AuthSettings) {
  const launch = settings.launch
  // Cookies on one loopback host are shared across ports. Do not replace a member login in practice mode.
  const name = settings.secure
    ? '__Host-featfolk'
    : settings.demo
      ? 'featfolk-demo'
      : launch
        ? 'featfolk-rehearsal'
        : 'featfolk'
  const key = (req: Request) => digest(parseCookie(req.headers.cookie ?? '')[name] ?? '')
  const upgradeName = name + '-upgrade'
  const upgradeKey = (req: Request) => digest(parseCookie(req.headers.cookie ?? '')[upgradeName] ?? '')
  const upgradeCookie = (value: string) =>
    stringifySetCookie({
      name: upgradeName,
      value,
      httpOnly: true,
      secure: settings.secure,
      sameSite: 'strict',
      path: '/',
      maxAge: value ? 900 : 0,
    })
  function current(req: Request) {
    return store.one<{ person: string }>(
      `SELECT s.person FROM sessions s JOIN people p ON p.id=s.person
      WHERE s.digest=? AND s.expires>? AND (p.demo=0 OR ?=1)
      AND NOT EXISTS (SELECT 1 FROM closed_members c WHERE c.person=p.id)
      AND NOT EXISTS (SELECT 1 FROM restrictions r WHERE r.person=p.id AND r.reinstated_at IS NULL)`,
      key(req),
      Date.now(),
      Number(settings.demo),
    )?.person
  }
  function requireId(req: Request) {
    const id = current(req)
    check(id, 'Sign in to continue.', 401, 'AUTH')
    return id
  }
  function issue(req: Request, res: Response, id?: string) {
    const value = id ? token() : ''
    store.run('DELETE FROM sessions WHERE digest=? OR expires<=?', key(req), Date.now())
    if (id) store.run('INSERT INTO sessions VALUES(?,?,?)', digest(value), id, Date.now() + lifetime * 1000)
    res.set(
      'Set-Cookie',
      stringifySetCookie({
        name,
        value,
        httpOnly: true,
        sameSite: 'lax',
        secure: settings.secure,
        path: '/',
        maxAge: id ? lifetime : 0,
      }),
    )
    if (launch && parseCookie(req.headers.cookie ?? '')[upgradeName]) {
      store.run('DELETE FROM migration_proofs WHERE digest=?', upgradeKey(req))
      res.append('Set-Cookie', upgradeCookie(''))
    }
    return id
  }
  async function register(req: Request, res: Response) {
    if (launch) {
      const user = signup.parse(req.body)
      const password = await seal(user.password)
      return redeem(store, launch.mail, { ...user, purpose: 'signup', code: user.emailCode }, () => {
        check(
          !store.one('SELECT 1 FROM people WHERE email=?', user.email),
          'Please use a fresh code.',
          401,
          'EMAIL_CODE',
        )
        const id = createPerson(store, user.role, blankProfile(user.name), { email: user.email, password })
        verify(store, id)
        acceptTerms(store, id, launch.site, { adult: user.adult, policyVersion: user.policyVersion })
        return issue(req, res, id)
      })
    }
    const user = registration.parse(req.body)
    const password = await seal(user.password)
    return store.transaction(() => {
      if (store.one('SELECT id FROM people WHERE email=?', user.email)) {
        conflict('This email is already in use. Try logging in.')
      }
      const id = createPerson(store, user.role, blankProfile(user.name), { email: user.email, password })
      return issue(req, res, id)
    })
  }
  async function signIn(req: Request, res: Response) {
    const input = login.parse(req.body)
    const account = store.one<Account>('SELECT id,password,role FROM people WHERE email=?', input.email)
    const valid = await matches(input.password, account?.password)
    check(
      valid && account && account.role === input.role,
      'Check your email, password and account type.',
      401,
      'AUTH',
    )
    const signedIn = store.transaction(() => {
      check(
        store.one('SELECT id FROM people WHERE id=? AND password=?', account.id, account.password),
        'Your login details changed. Please try again.',
        401,
        'AUTH',
      )
      check(
        !isRestricted(store, account.id),
        'Access is restricted. Contact the site operator for a review.',
        403,
        'RESTRICTED',
      )
      if (launch && !verified(store, account.id)) {
        // A pilot address was never proved. Neither the mailbox nor the old password
        // alone is enough to take ownership of someone else's historical agreements.
        const value = token()
        store.run(
          `INSERT INTO migration_proofs VALUES(?,?,?)
          ON CONFLICT(person) DO UPDATE SET digest=excluded.digest,expires=excluded.expires`,
          account.id,
          digest(value),
          Date.now() + 900_000,
        )
        res.set('Set-Cookie', upgradeCookie(value))
        return
      }
      return issue(req, res, account.id)
    })
    check(
      signedIn,
      'Reset by email in this browser within 15 minutes to verify your account.',
      403,
      'EMAIL_REQUIRED',
    )
    return signedIn
  }
  function sample(req: Request, res: Response) {
    missing(settings.demo, 'Demo')
    const { profileId } = demoLogin.parse(req.body)
    missing(store.one('SELECT id FROM people WHERE id=? AND demo=1', profileId), 'Demo')
    return store.transaction(() => issue(req, res, profileId))
  }
  async function confirmPassword(req: Request, password: string) {
    const id = requireId(req)
    const person = store.one<Account>('SELECT password,demo FROM people WHERE id=?', id)!
    check(!person.demo, 'Sample accounts have no password.', 403, 'DEMO')
    check(await matches(password, person.password), 'Check your current password.', 401, 'AUTH')
    check(current(req) === id, 'Sign in again.', 401, 'AUTH')
    return id
  }
  async function confirmed<T>(req: Request, fn: (id: string) => T): Promise<T> {
    const { current: password } = confirmation.parse(req.body)
    const id = await confirmPassword(req, password)
    return store.transaction(() => {
      check(current(req) === id, 'Sign in again.', 401, 'AUTH')
      return fn(id)
    })
  }
  async function changePassword(req: Request, res: Response) {
    const { current: old, password } = change.parse(req.body)
    if (launch) securePassword.parse(password)
    const id = await confirmPassword(req, old)
    check(password !== old, 'Choose a different password.')
    const next = await seal(password)
    return store.transaction(() => {
      check(current(req) === id, 'Sign in again.', 401, 'AUTH')
      store.run('UPDATE people SET password=? WHERE id=?', next, id)
      store.run('DELETE FROM sessions WHERE person=?', id)
      store.run('DELETE FROM recovery WHERE person=?', id)
      if (launch) passwordNotice(store, id, 'password')
      return issue(req, res, id)
    })
  }
  function requireGuestForReset(req: Request) {
    check(!launch || !current(req), 'Log out before resetting a password.', 409, 'ACCOUNT_CHANGED')
  }
  async function recover(req: Request) {
    requireGuestForReset(req)
    const input = recoverInput.parse(req.body)
    if (launch) securePassword.parse(input.password)
    const hash = recoveryDigest(input.code)
    // Do the same password work for an unknown email, wrong role or stale code. Check and rotate
    // the recovery record only inside the transaction, even if two devices submitted it together.
    const next = await seal(input.password)
    return store.transaction(() => {
      const match = store.one<{ id: string }>(
        `SELECT p.id FROM people p JOIN recovery r ON p.id=r.person
        WHERE p.email=? AND p.role=? AND p.demo=0 AND r.digest=?`,
        input.email,
        input.role,
        hash,
      )
      check(match, 'Check your email, account type and saved recovery code.', 401, 'AUTH')
      store.run('UPDATE people SET password=? WHERE id=?', next, match.id)
      store.run('DELETE FROM sessions WHERE person=?', match.id)
      if (launch) passwordNotice(store, match.id, 'password')
      return replaceCode(store, match.id)
    })
  }
  async function resetEmail(req: Request, res: Response) {
    missing(launch, 'Email recovery')
    requireGuestForReset(req)
    const input = reset.parse(req.body)
    const hash = await seal(input.password)
    return redeem(store, launch.mail, { ...input, purpose: 'reset' }, (id) => {
      check(
        id &&
          canReset(store, id, upgradeKey(req)) &&
          store.run(
            'UPDATE people SET password=? WHERE id=? AND role=? AND email=?',
            hash,
            id,
            input.role,
            input.email,
          ).changes === 1,
        'Request a new code.',
        401,
        'EMAIL_CODE',
      )
      verify(store, id)
      store.run('DELETE FROM migration_proofs WHERE person=?', id)
      store.run('DELETE FROM recovery WHERE person=?', id)
      store.run('DELETE FROM sessions WHERE person=?', id)
      passwordNotice(store, id, 'password')
      issue(req, res)
      return { changed: true }
    })
  }
  return {
    current,
    key,
    requireId,
    register,
    signIn,
    sample,
    changePassword,
    confirmed,
    recover,
    resetEmail,
    requestCode: (req: Request) => {
      missing(launch, 'Email verification')
      if (launch.site.rehearsal)
        check(
          emailAddress.parse(req.body?.email).endsWith('@example.test'),
          'Use an address ending in @example.test in this local rehearsal.',
        )
      return requestCode(store, launch.mail, req.body, upgradeKey(req))
    },
    issueRecovery: (req: Request) =>
      confirmed(req, (id) => {
        if (launch) passwordNotice(store, id, 'recovery')
        return replaceCode(store, id)
      }),
    logout: (req: Request, res: Response) => store.transaction(() => issue(req, res)),
  }
}
