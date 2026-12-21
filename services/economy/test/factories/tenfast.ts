import { Factory } from 'fishery'

import {
  TenfastTenant,
  TenfastInvoice,
  TenfastInvoiceRow,
  TenfastLease,
  TenfastRentalProperty,
  TenfastRentArticle,
  TenfastInvoicesByTenantIdResponse,
  type TenfastAccountConfiguration,
  type TenfastAutogiroConsent,
  type TenfastOutboundExport,
} from '@src/common/adapters/tenfast/schemas'

export const TenfastTenantFactory = Factory.define<TenfastTenant>(
  ({ sequence }) => ({
    _id: 'sequence',
    externalId: `P${sequence}`,
    name: {
      first: 'Test',
      last: 'Persson',
    },
    phone: '123456789',
    alternatePhones: [],
    comments: [],
    onlineInboxes: {},
    signeringsMetod: 'BankID',
    hyresvard: 'hyresvard-123',
    isCompany: false,
    idbeteckning: `P${sequence}`,
    postadress: 'Test Street 123',
    postnummer: '12345',
    stad: 'Test City',
    borgenarer: [],
    firmatecknare: [],
    displayName: 'Test Persson',
    moms: 25,
  })
)

export const TenfastInvoiceRowFactory = Factory.define<TenfastInvoiceRow>(
  ({ sequence }) => ({
    _id: `row-${sequence}`,
    amount: 1000,
    article: 'HYRAB',
    from: '2024-01-01',
    to: '2024-01-31',
    vat: 0,
    consolidationLabel: 'Hyra bostad',
    label: 'Hyra bostad',
    hyresobjekt: 'property-123',
    accountingRows: [],
  })
)

export const TenfastInvoiceFactory = Factory.define<TenfastInvoice>(
  ({ sequence }) => ({
    _id: `invoice-${sequence}`,
    id: `invoice-${sequence}`,
    ocrNumber: '55123456',
    amount: 1000,
    amountPaid: 0,
    interval: {
      from: '2024-01-01',
      to: '2024-01-31',
    },
    activatedAt: '2024-01-15T10:00:00Z',
    expectedInvoiceDate: '2024-01-15T10:00:00Z',
    due: '2024-02-15T10:00:00Z',
    hyresvard: 'hyresvard-123',
    avtal: [
      {
        _id: 'lease-123',
        id: 'lease-123',
        externalId: `306-008-01-0${sequence.toString().padStart(3, '0')}/01`,
        hyresobjekt: [
          {
            _id: `obj-${sequence}`,
            nummer: '123',
            skvNummer: null,
            postadress: 'Test Street 123',
            externalId: 'prop-123',
            displayName: 'Test Property',
            subType: 'apartment',
            states: [],
          },
        ],
        hyresgaster: [
          {
            name: { first: 'Test', last: 'Persson' },
            _id: `tenant-${sequence}`,
            externalId: `P${sequence}`,
            company: '',
            isCompany: false,
            displayName: 'Test Persson',
          },
        ],
        reference: 123456,
        stage: 'active',
        canDelete: false,
        canVoid: false,
      },
    ],
    vatEnabled: false,
    propertyTax: false,
    simpleHyra: true,
    acceptDiff: false,
    aviseringsTyp: 'email',
    sentAutomatically: true,
    partiell: false,
    emails: [],
    ekoNotifications: [],
    skipEmail: false,
    markedAsLate: false,
    reference: '55123456',
    createdAt: '2024-01-01T10:00:00Z',
    updatedAt: '2024-01-01T10:00:00Z',
    __v: 0,
    late: false,
    state: 'ny',
    hyror: [],
  })
)

export const TenfastLeaseFactory = Factory.define<TenfastLease>(
  ({ sequence }) => ({
    _id: `lease-${sequence}`,
    id: `lease-${sequence}`,
    externalId: `306-008-01-0${sequence.toString().padStart(3, '0')}/01`,
    startDate: new Date('2020-01-01'),
    endDate: null,
    stage: 'active',
    hyresgaster: [
      {
        _id: `tenant-${sequence}`,
        externalId: `P${sequence}`,
        displayName: 'Test Persson',
      },
    ],
    hyresobjekt: [
      {
        externalId: `306-008-01-0${sequence.toString().padStart(3, '0')}`,
        nummer: '123',
        skvNummer: null,
        typ: 'apartment',
        kvm: 50,
        postadress: 'Test Street 123',
        postnummer: '12345',
        stad: 'Test City',
        updatedAt: new Date('2024-01-01'),
      },
    ],
    reference: 123456,
  })
)

export const TenfastRentalPropertyFactory =
  Factory.define<TenfastRentalProperty>(({ sequence }) => ({
    externalId: `306-008-01-0${sequence.toString().padStart(3, '0')}`,
    nummer: '0001',
    skvNummer: null,
    typ: 'lägenhet',
    kvm: 65,
    postadress: 'Testgatan 1',
    postnummer: '72231',
    stad: 'VÄSTERÅS',
    updatedAt: new Date('2024-01-01'),
  }))

export const TenfastAccountConfigurationFactory =
  Factory.define<TenfastAccountConfiguration>(() => ({
    accountNr: 3011,
    categoryCode: 'Intäkter',
    debitType: 'HYRA',
    costCenter: '',
    property: '',
    freeText: '',
    projectCode: '',
  }))

export const TenfastRentArticleFactory = Factory.define<TenfastRentArticle>(
  ({ sequence }) => ({
    _id: `${sequence}`,
    label: 'Hyra bostad',
    type: 'rent',
    accountNr: '3012',
    createdAt: '2024-01-01T10:00:00Z',
    hyresvard: 'test-hyresvard',
    code: 'HYRAB',
    title: 'Hyra bostad',
    includeInContract: true,
  })
)

export const TenfastInvoicesByTenantIdResponseFactory =
  Factory.define<TenfastInvoicesByTenantIdResponse>(() => ({
    records: [
      TenfastInvoiceFactory.build({
        hyror: [TenfastInvoiceRowFactory.build()],
      }),
    ],
    prev: null,
    next: null,
    totalCount: 1,
  }))

export const TenfastAutogiroConsentFactory =
  Factory.define<TenfastAutogiroConsent>(({ sequence }) => ({
    _id: `consent-${sequence}`,
    payerSSN: '199001011234',
    status: 'ACTIVE',
  }))
export const TenfastInvoiceByOcrResponseFactory =
  Factory.define<TenfastInvoice>(() =>
    TenfastInvoiceFactory.build({
      amountPaid: 500,
      hyror: [TenfastInvoiceRowFactory.build()],
    })
  )

export const TenfastOutboundExportFactory =
  Factory.define<TenfastOutboundExport>(({ sequence }) => ({
    _id: `export-id-${sequence}`,
    provider: 'stralfors',
    type: 'stralfors_invoice',
    format: 'xml',
    status: 'NEW',
    size: 1024,
    filename: `job-${sequence}.xml`,
    invoicesCount: 2,
    sentAt: null,
    failedAt: null,
    createdAt: '2026-06-09T13:41:20.378Z',
    updatedAt: '2026-06-09T13:41:20.378Z',
  }))
