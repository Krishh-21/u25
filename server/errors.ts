import type { ErrorRequestHandler, Response } from 'express'
import { ZodError } from 'zod'

export class Problem extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function check(value: unknown, message: string, status = 400, code = 'INVALID'): asserts value {
  if (!value) throw new Problem(status, code, message)
}

export function missing(value: unknown, name = 'Item'): asserts value {
  check(value, name + ' is unavailable.', 404, 'NOT_FOUND')
}

export function conflict(message: string): never {
  throw new Problem(409, 'CONFLICT', message)
}

export function success<T>(res: Response, data: T, status = 200) {
  res.status(status).json({ success: true, data })
}

function normalizedError(error: unknown) {
  if (error instanceof Problem) return error
  if (error instanceof ZodError) {
    const issue = error.issues[0]
    const label = issue.path
      .join(' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
    const message =
      issue.code === 'custom'
        ? issue.message
        : label
          ? 'Check ' + label + '. ' + issue.message
          : 'Check the fields and try again.'
    return new Problem(400, 'INVALID', message)
  }
  const status = (error as { status?: number })?.status
  if (status === 413) return new Problem(413, 'TOO_LARGE', 'File or request is too large.')
  if (status === 415) return new Problem(415, 'FORMAT', 'Unsupported content format.')
  if (status === 400) return new Problem(400, 'INVALID', 'The request could not be read.')
  console.error('Request failed', error instanceof Error ? error.name : 'unknown error')
  return new Problem(500, 'SERVER', 'Something went wrong. Please try again.')
}

export const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  const { status, code, message } = normalizedError(error)
  res.status(status).json({ success: false, error: { code, message } })
}
