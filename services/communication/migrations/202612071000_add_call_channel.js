/**
 * MIM-1958: adds the 'call' channel — a phone call to a tenant, logged after
 * the fact by the system the call was made from. Nothing is sent, so there
 * are no new columns; the errand link uses the existing workOrderCode.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = function (knex) {
  return knex.transaction(async (trx) => {
    // MSSQL cannot alter a CHECK constraint, so drop + recreate.
    await trx.raw(`ALTER TABLE dispatch DROP CONSTRAINT ck_dispatch_channel;`)
    await trx.raw(`
      ALTER TABLE dispatch ADD CONSTRAINT ck_dispatch_channel
        CHECK (channel IN ('sms','email','my-pages','call'));
    `)
  })
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = function (knex) {
  return knex.transaction(async (trx) => {
    await trx.raw(`ALTER TABLE dispatch DROP CONSTRAINT ck_dispatch_channel;`)
    // Rolling back with 'call' rows present would violate the narrowed
    // constraint, so drop them first (recipients go via ON DELETE CASCADE).
    await trx.raw(`DELETE FROM dispatch WHERE channel = 'call';`)
    await trx.raw(`
      ALTER TABLE dispatch ADD CONSTRAINT ck_dispatch_channel
        CHECK (channel IN ('sms','email','my-pages'));
    `)
  })
}
