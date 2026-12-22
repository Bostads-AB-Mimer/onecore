import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

import config from '../../../common/config'
import * as leasingAdapter from '../../leasing-adapter'

const mockServer = setupServer()
const url = `${config.tenantsLeasesService.url}/lists/securitas/settings`

const saved = {
  listId: 'securitas',
  recipient: 'a@mimer.nu',
  updatedBy: 'Adam Z',
  updatedAt: '2026-12-08T13:02:00.000Z',
}

describe('list-settings adapter', () => {
  beforeAll(() => mockServer.listen())
  afterEach(() => mockServer.resetHandlers())
  afterAll(() => mockServer.close())

  describe(leasingAdapter.getListSettings, () => {
    it('returns the saved settings', async () => {
      mockServer.use(http.get(url, () => HttpResponse.json({ content: saved })))

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result).toEqual({ ok: true, data: saved })
    })

    it('returns null when the list has no settings', async () => {
      mockServer.use(
        http.get(url, () =>
          HttpResponse.json(
            {
              error: 'List has no settings',
              reason: 'list-settings-not-found',
            },
            { status: 404 }
          )
        )
      )

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result).toEqual({ ok: true, data: null })
    })

    it('gives settings-unavailable, not null, for a 404 without list-settings-not-found (e.g. the route is missing)', async () => {
      mockServer.use(
        http.get(url, () =>
          HttpResponse.json({ error: 'Not Found' }, { status: 404 })
        )
      )

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result).toEqual({ ok: false, err: 'settings-unavailable' })
    })

    it('gives settings-unavailable when leasing answers with settings of another shape', async () => {
      mockServer.use(
        http.get(url, () =>
          HttpResponse.json({ content: { ...saved, recipient: undefined } })
        )
      )

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result).toEqual({ ok: false, err: 'settings-unavailable' })
    })

    it('gives invalid-request, not null, when leasing answers 400', async () => {
      mockServer.use(
        http.get(url, () =>
          HttpResponse.json({ error: 'Invalid body' }, { status: 400 })
        )
      )

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result).toEqual({ ok: false, err: 'invalid-request' })
    })

    it('gives unknown-list when leasing does not know the list', async () => {
      mockServer.use(
        http.get(url, () =>
          HttpResponse.json(
            { error: 'Unknown list', reason: 'unknown-list' },
            { status: 400 }
          )
        )
      )

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result).toEqual({ ok: false, err: 'unknown-list' })
    })

    it('gives settings-unavailable, not null, when leasing answers 500', async () => {
      mockServer.use(
        http.get(url, () => new HttpResponse(null, { status: 500 }))
      )

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result).toEqual({ ok: false, err: 'settings-unavailable' })
    })
  })

  describe(leasingAdapter.updateListSettings, () => {
    it('sends the recipient and who changed it, and returns the saved settings', async () => {
      let body: unknown
      mockServer.use(
        http.put(url, async ({ request }) => {
          body = await request.json()
          return HttpResponse.json({ content: saved })
        })
      )

      const result = await leasingAdapter.updateListSettings('securitas', {
        recipient: 'a@mimer.nu',
        updatedBy: 'Adam Z',
      })

      expect(body).toEqual({ recipient: 'a@mimer.nu', updatedBy: 'Adam Z' })
      expect(result).toEqual({ ok: true, data: saved })
    })

    it('gives invalid-request when leasing answers 400', async () => {
      mockServer.use(
        http.put(url, () =>
          HttpResponse.json({ error: 'Invalid body' }, { status: 400 })
        )
      )

      const result = await leasingAdapter.updateListSettings('securitas', {
        recipient: 'a@mimer.nu',
        updatedBy: null,
      })

      expect(result).toEqual({ ok: false, err: 'invalid-request' })
    })

    it('gives settings-unavailable when leasing answers 500', async () => {
      mockServer.use(
        http.put(url, () => new HttpResponse(null, { status: 500 }))
      )

      const result = await leasingAdapter.updateListSettings('securitas', {
        recipient: 'a@mimer.nu',
        updatedBy: null,
      })

      expect(result).toEqual({ ok: false, err: 'settings-unavailable' })
    })
  })
  describe(leasingAdapter.getListSettingsLog, () => {
    const logUrl = `${url}/log`
    const entry = {
      event: 'recipient-changed',
      previousRecipient: 'a@mimer.nu',
      recipient: 'b@mimer.nu',
      rowCount: null,
      changedBy: 'Adam Z',
      changedAt: '2026-12-09T13:02:00.000Z',
    }

    it('returns the changes', async () => {
      mockServer.use(
        http.get(logUrl, () => HttpResponse.json({ content: [entry] }))
      )

      const result = await leasingAdapter.getListSettingsLog('securitas')

      expect(result).toEqual({ ok: true, data: [entry] })
    })

    it('gives unknown-list when leasing does not know the list', async () => {
      mockServer.use(
        http.get(logUrl, () =>
          HttpResponse.json(
            { error: 'Unknown list', reason: 'unknown-list' },
            { status: 400 }
          )
        )
      )

      const result = await leasingAdapter.getListSettingsLog('securitas')

      expect(result).toEqual({ ok: false, err: 'unknown-list' })
    })

    it('gives settings-unavailable when leasing fails', async () => {
      mockServer.use(
        http.get(logUrl, () => new HttpResponse(null, { status: 500 }))
      )

      const result = await leasingAdapter.getListSettingsLog('securitas')

      expect(result).toEqual({ ok: false, err: 'settings-unavailable' })
    })

    it('gives settings-unavailable when a field is missing', async () => {
      const { recipient: _recipient, ...withoutRecipient } = entry
      mockServer.use(
        http.get(logUrl, () =>
          HttpResponse.json({ content: [withoutRecipient] })
        )
      )

      const result = await leasingAdapter.getListSettingsLog('securitas')

      expect(result).toEqual({ ok: false, err: 'settings-unavailable' })
    })
  })

  describe(leasingAdapter.logListSent, () => {
    const sentUrl = `${url}/log/sent`
    const sent = { recipient: 'a@mimer.nu', rowCount: 42, sentBy: 'Adam Z' }

    it('sends who got the list, by whom and how many rows', async () => {
      let body: unknown
      mockServer.use(
        http.post(sentUrl, async ({ request }) => {
          body = await request.json()
          return HttpResponse.json({ content: null }, { status: 201 })
        })
      )

      const result = await leasingAdapter.logListSent('securitas', sent)

      expect(result).toEqual({ ok: true, data: null })
      expect(body).toEqual(sent)
    })

    it('gives settings-unavailable when leasing fails', async () => {
      mockServer.use(
        http.post(sentUrl, () =>
          HttpResponse.json(
            { error: 'Failed', reason: 'log-list-sent-failed' },
            { status: 500 }
          )
        )
      )

      const result = await leasingAdapter.logListSent('securitas', sent)

      expect(result).toEqual({ ok: false, err: 'settings-unavailable' })
    })
  })
})
