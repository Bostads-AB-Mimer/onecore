/**
 * The list log (list_settings_log) also records each time a list is sent:
 * Event says what happened, and RowsSent how many rows the sent file had.
 * Rows already in the table are recipient changes.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
  return knex.transaction(async (trx) => {
    await trx.raw(`
  ALTER TABLE list_settings_log ADD
    Event nvarchar(20) NOT NULL
      CONSTRAINT DF_list_settings_log_Event DEFAULT 'recipient-changed',
    RowsSent int NULL;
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
    DELETE FROM list_settings_log WHERE Event <> 'recipient-changed';
    ALTER TABLE list_settings_log DROP CONSTRAINT DF_list_settings_log_Event;
    ALTER TABLE list_settings_log DROP COLUMN Event, RowsSent;
`)
  })
}
