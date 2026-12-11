import request from 'supertest'
import Koa from 'koa'
import KoaRouter from '@koa/router'
import bodyParser from 'koa-bodyparser'

import { routes } from '../../routes/list-settings'
import listSettingsAdapter from '../../adapters/list-settings-adapter'

const app = new Koa()
const router = new KoaRouter()
routes(router)
app.use(bodyParser())
app.use(router.routes())

beforeEach(jest.restoreAllMocks)

const saved = {
  listId: 'securitas',
  recipient: 'a@mimer.nu',
  updatedBy: 'Adam Z',
  updatedAt: new Date('2026-12-08T13:02:00Z'),
}

describe('list settings routes', () => {
  describe('GET /lists/:listId/settings', () => {
    it('responds with the saved settings', async () => {
      jest.spyOn(listSettingsAdapter, 'get').mockResolvedValueOnce(saved)

      const res = await request(app.callback()).get('/lists/securitas/settings')

      expect(res.status).toBe(200)
      expect(res.body.content.recipient).toBe('a@mimer.nu')
      expect(res.body.content.updatedBy).toBe('Adam Z')
      expect(res.body.content.updatedAt).toBe('2026-12-08T13:02:00.000Z')
    })

    it('responds with 404 when the list has no settings', async () => {
      jest.spyOn(listSettingsAdapter, 'get').mockResolvedValueOnce(undefined)

      const res = await request(app.callback()).get('/lists/securitas/settings')

      expect(res.status).toBe(404)
      expect(res.body.reason).toBe('list-settings-not-found')
    })

    it('responds with 400 for an unknown list without reading it', async () => {
      const get = jest.spyOn(listSettingsAdapter, 'get')

      const res = await request(app.callback()).get('/lists/okand/settings')

      expect(res.status).toBe(400)
      expect(res.body.reason).toBe('unknown-list')
      expect(get).not.toHaveBeenCalled()
    })

    it.each(['student-apartments', 'student-parking'])(
      'knows the student list %s',
      async (listId) => {
        jest.spyOn(listSettingsAdapter, 'get').mockResolvedValueOnce(undefined)

        const res = await request(app.callback()).get(
          `/lists/${listId}/settings`
        )

        expect(res.status).toBe(404)
      }
    )

    it('responds with 500 when the database fails', async () => {
      jest
        .spyOn(listSettingsAdapter, 'get')
        .mockRejectedValueOnce(new Error('db down'))

      const res = await request(app.callback()).get('/lists/securitas/settings')

      expect(res.status).toBe(500)
      expect(res.body.reason).toBe('get-list-settings-failed')
    })
  })

  describe('PUT /lists/:listId/settings', () => {
    it('saves the recipient and who changed it', async () => {
      const upsert = jest
        .spyOn(listSettingsAdapter, 'upsert')
        .mockResolvedValueOnce(saved)

      const res = await request(app.callback())
        .put('/lists/securitas/settings')
        .send({ recipient: 'a@mimer.nu', updatedBy: 'Adam Z' })

      expect(res.status).toBe(200)
      expect(upsert).toHaveBeenCalledWith({
        listId: 'securitas',
        recipient: 'a@mimer.nu',
        updatedBy: 'Adam Z',
      })
      expect(res.body.content.recipient).toBe('a@mimer.nu')
    })

    it('responds with 400 without a recipient', async () => {
      const upsert = jest.spyOn(listSettingsAdapter, 'upsert')

      const res = await request(app.callback())
        .put('/lists/securitas/settings')
        .send({ updatedBy: 'Adam Z' })

      expect(res.status).toBe(400)
      expect(upsert).not.toHaveBeenCalled()
    })

    it('responds with 400 for an unknown list without saving', async () => {
      const upsert = jest.spyOn(listSettingsAdapter, 'upsert')

      const res = await request(app.callback())
        .put('/lists/okand/settings')
        .send({ recipient: 'a@mimer.nu', updatedBy: null })

      expect(res.status).toBe(400)
      expect(upsert).not.toHaveBeenCalled()
    })

    it('responds with 500 when the database fails', async () => {
      jest
        .spyOn(listSettingsAdapter, 'upsert')
        .mockRejectedValueOnce(new Error('db down'))

      const res = await request(app.callback())
        .put('/lists/securitas/settings')
        .send({ recipient: 'a@mimer.nu', updatedBy: null })

      expect(res.status).toBe(500)
      expect(res.body.reason).toBe('save-list-settings-failed')
    })
  })
  describe('GET /lists/:listId/settings/log', () => {
    it('responds with the changes, dates as ISO strings', async () => {
      jest.spyOn(listSettingsAdapter, 'getLog').mockResolvedValueOnce([
        {
          previousRecipient: 'a@mimer.nu',
          recipient: 'b@mimer.nu',
          changedBy: 'Adam Z',
          changedAt: new Date('2026-12-09T13:02:00Z'),
        },
      ])

      const res = await request(app.callback()).get(
        '/lists/securitas/settings/log'
      )

      expect(res.status).toBe(200)
      expect(res.body.content).toEqual([
        {
          previousRecipient: 'a@mimer.nu',
          recipient: 'b@mimer.nu',
          changedBy: 'Adam Z',
          changedAt: '2026-12-09T13:02:00.000Z',
        },
      ])
    })

    it('responds with 400 for an unknown list without reading it', async () => {
      const getLog = jest.spyOn(listSettingsAdapter, 'getLog')

      const res = await request(app.callback()).get('/lists/okand/settings/log')

      expect(res.status).toBe(400)
      expect(res.body.reason).toBe('unknown-list')
      expect(getLog).not.toHaveBeenCalled()
    })

    it('responds with 500 when the log cannot be read', async () => {
      jest
        .spyOn(listSettingsAdapter, 'getLog')
        .mockRejectedValueOnce(new Error('db down'))

      const res = await request(app.callback()).get(
        '/lists/securitas/settings/log'
      )

      expect(res.status).toBe(500)
      expect(res.body.reason).toBe('get-list-settings-log-failed')
    })
  })
})
