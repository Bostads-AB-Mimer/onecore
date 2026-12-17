/**
 * Every change of who a fixed list (Listor in property-tree) is sent to:
 * the address before and after, who changed it and when. Written in the same
 * transaction as list_settings, so a saved change is never missing here.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
  return knex.transaction(async (trx) => {
    await trx.raw(`
  CREATE TABLE list_settings_log (
    Id int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    ListId nvarchar(50) NOT NULL,
    PreviousRecipient nvarchar(320) NULL,
    Recipient nvarchar(320) NOT NULL,
    ChangedBy nvarchar(255) NULL,
    ChangedAt datetimeoffset NOT NULL DEFAULT SYSDATETIMEOFFSET()
  );
  CREATE INDEX IX_list_settings_log_ListId_ChangedAt
    ON list_settings_log (ListId, ChangedAt DESC);
`)
  })
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = function (knex) {
  return knex.transaction(async (trx) => {
    await trx.raw(`
    DROP TABLE list_settings_log;
`)
  })
}
