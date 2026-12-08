import nock from 'nock'
import config from '../../../common/config'
import * as leasingAdapter from '../../leasing-adapter'

const saved = {
  listId: 'securitas',
  recipient: 'a@mimer.nu',
  updatedBy: 'Adam Z',
  updatedAt: '2026-12-08T13:02:00.000Z',
}

describe('list-settings adapter', () => {
  afterEach(() => nock.cleanAll())

  describe(leasingAdapter.getListSettings, () => {
    it('returns the saved settings', async () => {
      nock(config.tenantsLeasesService.url)
        .get('/lists/securitas/settings')
        .reply(200, { content: saved })

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result).toEqual({ ok: true, data: saved })
    })

    it('returns null when the list has no settings', async () => {
      nock(config.tenantsLeasesService.url)
        .get('/lists/securitas/settings')
        .reply(404, { error: 'List has no settings' })

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result).toEqual({ ok: true, data: null })
    })

    it('fails, rather than giving null, when leasing answers 400', async () => {
      nock(config.tenantsLeasesService.url)
        .get('/lists/securitas/settings')
        .reply(400, { error: 'Unknown list' })

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result.ok).toBe(false)
    })

    it('fails, rather than giving null, when leasing answers 500', async () => {
      nock(config.tenantsLeasesService.url)
        .get('/lists/securitas/settings')
        .reply(500)

      const result = await leasingAdapter.getListSettings('securitas')

      expect(result.ok).toBe(false)
    })
  })

  describe(leasingAdapter.updateListSettings, () => {
    it('sends the recipient and who changed it, and returns the saved settings', async () => {
      nock(config.tenantsLeasesService.url)
        .put('/lists/securitas/settings', {
          recipient: 'a@mimer.nu',
          updatedBy: 'Adam Z',
        })
        .reply(200, { content: saved })

      const result = await leasingAdapter.updateListSettings('securitas', {
        recipient: 'a@mimer.nu',
        updatedBy: 'Adam Z',
      })

      expect(result).toEqual({ ok: true, data: saved })
    })

    it('fails when leasing answers 400', async () => {
      nock(config.tenantsLeasesService.url)
        .put('/lists/securitas/settings')
        .reply(400, { error: 'Unknown list' })

      const result = await leasingAdapter.updateListSettings('securitas', {
        recipient: 'a@mimer.nu',
        updatedBy: null,
      })

      expect(result.ok).toBe(false)
    })
  })
})
