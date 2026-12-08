import request from 'supertest'

// Core is reached only through this one function; mock it so a handler that
// runs is observable and nothing hits the network.
jest.mock('@/services/common/adapters/core-adapter', () => ({
  getFromCore: jest.fn(),
}))

import { getFromCore } from '@/services/common/adapters/core-adapter'
import app from '@/app'

const mockedGetFromCore = getFromCore as jest.Mock

describe('app session gate', () => {
  beforeEach(() => {
    delete process.env.DISABLE_AUTHENTICATION
    mockedGetFromCore.mockReset()
    mockedGetFromCore.mockResolvedValue({
      data: { content: { contactCode: 'P123456' } },
    })
  })

  describe('without a session', () => {
    it.each([
      ['a business route', '/api/contacts/P123456'],
      ['the same route behind an /auth/ prefix', '/api/auth/contacts/P123456'],
      ['the same route behind a bare /auth/ prefix', '/auth/contacts/P123456'],
    ])('returns 401 and does not reach core for %s', async (_name, path) => {
      // Act
      const res = await request(app.callback()).get(path)

      // Assert
      expect(res.status).toBe(401)
      expect(mockedGetFromCore).not.toHaveBeenCalled()
    })

    it('still reaches the public auth routes', async () => {
      // Act: /auth/profile is mounted before the gate, so it runs its own
      // handler (which answers 401 with a body) rather than being blocked.
      const res = await request(app.callback()).get('/auth/profile')

      // Assert
      expect(res.status).toBe(401)
      expect(res.body).toMatchObject({ error: 'Unauthorized' })
    })
  })

  describe('with DISABLE_AUTHENTICATION set', () => {
    it('lets a business route through', async () => {
      // Arrange
      process.env.DISABLE_AUTHENTICATION = 'true'

      // Act
      const res = await request(app.callback()).get('/api/contacts/P123456')

      // Assert
      expect(res.status).toBe(200)
      expect(mockedGetFromCore).toHaveBeenCalled()
    })
  })
})
