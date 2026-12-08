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

/** Creates the list's settings, or replaces them if it already has some. */
const upsert = async (
  input: { listId: string; recipient: string; updatedBy: string | null },
  dbConnection = db
): Promise<ListSettings> => {
  try {
    const result = await dbConnection.raw(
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
      OUTPUT inserted.*;
      `,
      [input.listId, input.recipient, input.updatedBy]
    )

    return transformFromDb(result[0])
  } catch (err) {
    logger.error({ err, listId: input.listId }, 'listSettingsAdapter.upsert')
    throw err
  }
}

export default { get, upsert }
