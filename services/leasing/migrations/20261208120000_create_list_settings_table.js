/**
 * Settings for the company's fixed lists (Listor in property-tree), one row
 * per list: who the list is sent to, and who changed that last.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
  return knex.transaction(async (trx) => {
    await trx.raw(`
  CREATE TABLE list_settings (
    ListId nvarchar(50) NOT NULL PRIMARY KEY,
    Recipient nvarchar(320) NOT NULL,
    UpdatedBy nvarchar(255) NULL,
    UpdatedAt datetimeoffset NOT NULL DEFAULT SYSDATETIMEOFFSET()
  );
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
    DROP TABLE list_settings;
`)
  })
}
