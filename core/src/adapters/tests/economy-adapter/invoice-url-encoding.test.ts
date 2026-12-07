import nock from 'nock'

import config from '../../../common/config'
import { getInvoiceByOcr, getInvoicePdf } from '../../economy-adapter'

afterEach(nock.cleanAll)

// An id with path characters must stay one path segment, so it cannot
// address another route on the economy service.
const TRAVERSAL_ID = '../../x'
const ENCODED_ID = '..%2F..%2Fx'

describe('economy-adapter invoice URL encoding', () => {
  it('getInvoiceByOcr encodes the OCR as one path segment', async () => {
    const scope = nock(config.economyService.url)
      .get(`/invoices/by-ocr/${ENCODED_ID}`)
      .reply(404)

    const result = await getInvoiceByOcr(TRAVERSAL_ID)

    expect(result).toEqual({ ok: false, err: 'not-found' })
    expect(scope.isDone()).toBe(true)
  })

  it('getInvoicePdf encodes the OCR as one path segment', async () => {
    const scope = nock(config.economyService.url)
      .get(`/invoices/${ENCODED_ID}/pdf`)
      .reply(404)

    const result = await getInvoicePdf(TRAVERSAL_ID)

    expect(result).toEqual({ ok: false, err: 'not-found' })
    expect(scope.isDone()).toBe(true)
  })
})
