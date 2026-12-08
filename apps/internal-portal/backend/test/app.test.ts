import request from 'supertest'

jest.mock('@/services/common/adapters/core-adapter', () => ({
  getFromCore: jest.fn(),
}))

import { getFromCore } from '@/services/common/adapters/core-adapter'
import app from '@/app'

const mockedGetFromCore = getFromCore as jest.Mock

describe('app session gate', () => {
  beforeEach(() => {
    mockedGetFromCore.mockReset()
  })

  it.each([
    ['a business route', '/api/contacts/P123456'],
    ['the same route behind an /auth/ prefix', '/api/auth/contacts/P123456'],
    ['the same route behind a bare /auth/ prefix', '/auth/contacts/P123456'],
  ])(
    'returns 401 without a session and does not reach core for %s',
    async (_name, path) => {
      // Act
      const res = await request(app.callback()).get(path)

      // Assert
      expect(res.status).toBe(401)
      expect(mockedGetFromCore).not.toHaveBeenCalled()
    }
  )
})
