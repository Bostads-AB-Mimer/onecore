import listSettingsAdapter from '../../adapters/list-settings-adapter'
import { withContext } from '../testUtils'

describe('list-settings-adapter', () => {
  describe(listSettingsAdapter.get, () => {
    it('returns undefined when the list has no settings', () =>
      withContext(async (ctx) => {
        const result = await listSettingsAdapter.get('securitas', ctx.db)

        expect(result).toBeUndefined()
      }))
  })

  describe(listSettingsAdapter.upsert, () => {
    it('creates the settings for a list', () =>
      withContext(async (ctx) => {
        await listSettingsAdapter.upsert(
          { listId: 'securitas', recipient: 'a@mimer.nu', updatedBy: 'Adam Z' },
          ctx.db
        )

        const result = await listSettingsAdapter.get('securitas', ctx.db)

        expect(result).toMatchObject({
          listId: 'securitas',
          recipient: 'a@mimer.nu',
          updatedBy: 'Adam Z',
        })
        expect(result?.updatedAt).toBeInstanceOf(Date)
      }))

    it('replaces the settings of a list that already has them', () =>
      withContext(async (ctx) => {
        const first = await listSettingsAdapter.upsert(
          { listId: 'securitas', recipient: 'a@mimer.nu', updatedBy: 'Adam Z' },
          ctx.db
        )
        await new Promise((resolve) => setTimeout(resolve, 20))

        const second = await listSettingsAdapter.upsert(
          { listId: 'securitas', recipient: 'b@mimer.nu', updatedBy: null },
          ctx.db
        )

        const rows = await ctx
          .db('list_settings')
          .where({ ListId: 'securitas' })
        expect(rows).toHaveLength(1)
        expect(second).toMatchObject({
          listId: 'securitas',
          recipient: 'b@mimer.nu',
          updatedBy: null,
        })
        expect(second.updatedAt.getTime()).toBeGreaterThan(
          first.updatedAt.getTime()
        )
      }))
  })
  describe(listSettingsAdapter.getLog, () => {
    it('logs each new recipient with the one before, newest first', () =>
      withContext(async (ctx) => {
        await listSettingsAdapter.upsert(
          { listId: 'securitas', recipient: 'a@mimer.nu', updatedBy: 'Adam Z' },
          ctx.db
        )
        await new Promise((resolve) => setTimeout(resolve, 20))
        await listSettingsAdapter.upsert(
          { listId: 'securitas', recipient: 'b@mimer.nu', updatedBy: 'Lisa B' },
          ctx.db
        )

        const log = await listSettingsAdapter.getLog('securitas', ctx.db)

        expect(log).toEqual([
          {
            event: 'recipient-changed',
            previousRecipient: 'a@mimer.nu',
            recipient: 'b@mimer.nu',
            rowCount: null,
            changedBy: 'Lisa B',
            changedAt: expect.any(Date),
          },
          {
            event: 'recipient-changed',
            previousRecipient: null,
            recipient: 'a@mimer.nu',
            rowCount: null,
            changedBy: 'Adam Z',
            changedAt: expect.any(Date),
          },
        ])
      }))

    it('logs nothing when the same recipient is saved again', () =>
      withContext(async (ctx) => {
        await listSettingsAdapter.upsert(
          { listId: 'securitas', recipient: 'a@mimer.nu', updatedBy: 'Adam Z' },
          ctx.db
        )
        await listSettingsAdapter.upsert(
          { listId: 'securitas', recipient: 'a@mimer.nu', updatedBy: 'Lisa B' },
          ctx.db
        )

        const log = await listSettingsAdapter.getLog('securitas', ctx.db)

        expect(log).toHaveLength(1)
      }))

    it('gives only the changes of the list asked for', () =>
      withContext(async (ctx) => {
        await listSettingsAdapter.upsert(
          { listId: 'securitas', recipient: 'a@mimer.nu', updatedBy: null },
          ctx.db
        )

        const log = await listSettingsAdapter.getLog('student-parking', ctx.db)

        expect(log).toEqual([])
      }))
  })

  describe(listSettingsAdapter.logSent, () => {
    it('logs the send after the recipient change, newest first', () =>
      withContext(async (ctx) => {
        await listSettingsAdapter.upsert(
          { listId: 'securitas', recipient: 'a@mimer.nu', updatedBy: 'Adam Z' },
          ctx.db
        )
        await new Promise((resolve) => setTimeout(resolve, 20))
        await listSettingsAdapter.logSent(
          {
            listId: 'securitas',
            recipient: 'a@mimer.nu',
            rowCount: 42,
            sentBy: 'Lisa B',
          },
          ctx.db
        )

        const log = await listSettingsAdapter.getLog('securitas', ctx.db)

        expect(log).toEqual([
          {
            event: 'sent',
            previousRecipient: null,
            recipient: 'a@mimer.nu',
            rowCount: 42,
            changedBy: 'Lisa B',
            changedAt: expect.any(Date),
          },
          expect.objectContaining({ event: 'recipient-changed' }),
        ])
      }))
  })
})
