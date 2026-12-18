/**
 * Lets procurement_invoice_export also record invoices that could not be
 * imported (Status 'failed'). They are handled manually by the economy
 * department and must not be imported later. They have no voucher number or
 * exported file, so those columns become nullable. For failed invoices
 * ExportedDate is when the failure was recorded.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('procurement_invoice_export', (table) => {
    table.string('Status', 20).notNullable().defaultTo('exported')
    table.string('FailureReason', 500).nullable()
  })
  await knex.schema.alterTable('procurement_invoice_export', (table) => {
    table.string('VoucherNo', 20).nullable().alter()
    table.string('ExportedFilename', 255).nullable().alter()
  })
}

/**
 * Refuses while failed invoices are recorded: they were handled manually, and
 * without their rows the old code would import them again.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function (knex) {
  const [{ failed }] = await knex('procurement_invoice_export')
    .where('Status', 'failed')
    .count({ failed: '*' })
  if (Number(failed) > 0) {
    throw new Error(
      `procurement_invoice_export has ${failed} failed invoices. They were handled manually and must not be imported again, so they cannot be deleted by a rollback.`
    )
  }
  // SQL Server cannot make an indexed column NOT NULL
  await knex.schema.alterTable('procurement_invoice_export', (table) => {
    table.dropIndex(['VoucherNo'])
  })
  await knex.schema.alterTable('procurement_invoice_export', (table) => {
    table.string('VoucherNo', 20).notNullable().alter()
    table.string('ExportedFilename', 255).notNullable().alter()
  })
  await knex.schema.alterTable('procurement_invoice_export', (table) => {
    table.index(['VoucherNo'])
  })
  await knex.schema.alterTable('procurement_invoice_export', (table) => {
    table.dropColumn('Status')
    table.dropColumn('FailureReason')
  })
}
