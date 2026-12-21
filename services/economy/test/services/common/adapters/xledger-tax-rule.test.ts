import { setInvoiceRowsTaxRule } from '@src/services/common/adapters/xledger-adapter'
import { InvoiceWithAccounting } from '@src/common/types/typesv2'
import * as factory from '@test/factories'

describe(setInvoiceRowsTaxRule, () => {
  it.each([
    { account: '3012', vat: 0.25, taxRule: '208N' },
    { account: '3014', vat: 0.25, taxRule: '208N' },
    { account: '3016', vat: 0.25, taxRule: '208N' },
    { account: '3098', vat: 0.25, taxRule: '208N' },
    { account: '3015', vat: 0.25, taxRule: '2N' },
    { account: '3098', vat: 0, taxRule: undefined },
  ])(
    'sets tax rule $taxRule on account $account with VAT $vat',
    ({ account, vat, taxRule }) => {
      // Arrange
      const invoice: InvoiceWithAccounting = {
        ...factory.invoice.build(),
        invoiceRows: [{ ...factory.invoiceRow.build({ vat }), account }],
      }

      // Act
      setInvoiceRowsTaxRule(invoice)

      // Assert
      expect(invoice.invoiceRows[0].taxRule).toBe(taxRule)
    }
  )
})
