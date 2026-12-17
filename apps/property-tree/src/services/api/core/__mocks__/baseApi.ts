import { vi, type Mock } from 'vitest'

// Used by `vi.mock('.../baseApi')` in tests. The real baseApi reads the app
// environment at import, which is not available in unit tests.

export const GET: Mock = vi.fn()
export const POST: Mock = vi.fn()
export const PUT: Mock = vi.fn()
export const DELETE: Mock = vi.fn()
export const PATCH: Mock = vi.fn()

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}
