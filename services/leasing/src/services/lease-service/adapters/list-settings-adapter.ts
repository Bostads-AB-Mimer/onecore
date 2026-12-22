import { leasing } from '@onecore/types'
import { logger } from '@onecore/utilities'

import { db } from './db'

export type ListSettings = {
  listId: string
  recipient: string
  updatedBy: string | null
  updatedAt: Date
}

type DbListSettings = {
  ListId: string
  Recipient: string
  UpdatedBy: string | null
  UpdatedAt: Date
}

const transformFromDb = (row: DbListSettings): ListSettings => ({
  listId: row.ListId,
  recipient: row.Recipient,
  updatedBy: row.UpdatedBy,
  updatedAt: new Date(row.UpdatedAt),
})

const get = async (
  listId: string,
  dbConnection = db
): Promise<ListSettings | undefined> => {
  try {
    const row = await dbConnection<DbListSettings>('list_settings')
      .where({ ListId: listId })
      .first()

    return row ? transformFromDb(row) : undefined
  } catch (err) {
    logger.error({ err, listId }, 'listSettingsAdapter.get')
    throw err
  }
}

export type ListSettingsLogEntry = {
  event: leasing.ListLogEvent
  previousRecipient: string | null
  recipient: string
  rowCount: number | null
  changedBy: string | null
  changedAt: Date
}

type DbListSettingsLogEntry = {
  Id: number
  ListId: string
  Event: leasing.ListLogEvent
  PreviousRecipient: string | null
  Recipient: string
  RowsSent: number | null
  ChangedBy: string | null
  ChangedAt: Date
}

/**
 * Creates the list's settings, or replaces them if it already has some. A
 * new recipient is logged in list_settings_log in the same transaction;
 * saving the same address again logs nothing.
 */
const upsert = async (
  input: { listId: string; recipient: string; updatedBy: string | null },
  dbConnection = db
): Promise<ListSettings> => {
  try {
    return await dbConnection.transaction(async (trx) => {
      const result = await trx.raw(
        `
      MERGE list_settings WITH (HOLDLOCK) AS target
      USING (SELECT ? AS ListId, ? AS Recipient, ? AS UpdatedBy) AS source
      ON target.ListId = source.ListId
      WHEN MATCHED THEN
        UPDATE SET Recipient = source.Recipient,
                   UpdatedBy = source.UpdatedBy,
                   UpdatedAt = SYSDATETIMEOFFSET()
      WHEN NOT MATCHED THEN
        INSERT (ListId, Recipient, UpdatedBy)
        VALUES (source.ListId, source.Recipient, source.UpdatedBy)
      OUTPUT deleted.Recipient AS PreviousRecipient, inserted.*;
      `,
        [input.listId, input.recipient, input.updatedBy]
      )
      const row: DbListSettings & { PreviousRecipient: string | null } =
        result[0]

      if (row.PreviousRecipient !== row.Recipient) {
        await trx('list_settings_log').insert({
          ListId: row.ListId,
          PreviousRecipient: row.PreviousRecipient,
          Recipient: row.Recipient,
          ChangedBy: row.UpdatedBy,
          ChangedAt: row.UpdatedAt,
        })
      }

      return transformFromDb(row)
    })
  } catch (err) {
    logger.error({ err, listId: input.listId }, 'listSettingsAdapter.upsert')
    throw err
  }
}

/** Records that the list was sent: to whom, by whom and how many rows. */
const logSent = async (
  input: {
    listId: string
    recipient: string
    rowCount: number
    sentBy: string | null
  },
  dbConnection = db
): Promise<void> => {
  try {
    await dbConnection('list_settings_log').insert({
      ListId: input.listId,
      Event: 'sent' satisfies leasing.ListLogEvent,
      Recipient: input.recipient,
      RowsSent: input.rowCount,
      ChangedBy: input.sentBy,
    })
  } catch (err) {
    logger.error({ err, listId: input.listId }, 'listSettingsAdapter.logSent')
    throw err
  }
}

/** Every change of the list's recipient and every send, newest first. */
const getLog = async (
  listId: string,
  dbConnection = db
): Promise<ListSettingsLogEntry[]> => {
  try {
    const rows = await dbConnection<DbListSettingsLogEntry>('list_settings_log')
      .select(
        'Event',
        'PreviousRecipient',
        'Recipient',
        'RowsSent',
        'ChangedBy',
        'ChangedAt'
      )
      .where({ ListId: listId })
      // Id breaks ties between changes in the same instant.
      .orderBy([
        { column: 'ChangedAt', order: 'desc' },
        { column: 'Id', order: 'desc' },
      ])

    return rows.map((row) => ({
      event: row.Event,
      previousRecipient: row.PreviousRecipient,
      recipient: row.Recipient,
      rowCount: row.RowsSent,
      changedBy: row.ChangedBy,
      changedAt: new Date(row.ChangedAt),
    }))
  } catch (err) {
    logger.error({ err, listId }, 'listSettingsAdapter.getLog')
    throw err
  }
}

export default { get, upsert, getLog, logSent }
