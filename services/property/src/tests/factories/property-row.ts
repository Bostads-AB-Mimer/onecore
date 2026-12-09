import { Factory } from 'fishery'

import type {
  PropertyRow,
  PropertyRowWithAreaRefs,
} from '../../adapters/property-adapter'

// A bafst row as Prisma returns it, already trimmed.
export const PropertyRowFactory = Factory.define<PropertyRow>(
  ({ sequence }) => ({
    id: `_PROP${sequence}`,
    propertyObjectId: `_OBJ${sequence}`,
    marketAreaId: '_MARKETAREA1',
    districtId: '_CITYDISTRICT1',
    propertyDesignationId: null,
    valueAreaId: null,
    code: `0180${sequence}`,
    designation: `BÄVERN ${sequence}`,
    municipality: 'VÄSTERÅS',
    tract: 'BÄVERN',
    block: null,
    sector: null,
    propertyIndexNumber: null,
    congregation: null,
    builtStatus: 1,
    separateAssessmentUnit: 0,
    consolidationNumber: null,
    ownershipType: 'E',
    registrationDate: null,
    acquisitionDate: new Date('1998-05-04T00:00:00.000Z'),
    isLeasehold: 0,
    leaseholdTerminationDate: null,
    area: null,
    purpose: null,
    buildingType: null,
    propertyTaxNumber: null,
    mainPartAssessedValue: 0,
    includeInAssessedValue: 1,
    grading: 0,
    deleteMark: 0,
    fromDate: new Date('1800-01-01T00:00:00.000Z'),
    toDate: new Date('2099-12-31T00:00:00.000Z'),
    timestamp: '0000000001',
  })
)

export const PropertyRowWithAreaRefsFactory =
  Factory.define<PropertyRowWithAreaRefs>(() => ({
    ...PropertyRowFactory.build(),
    marketArea: { id: '_MARKETAREA1', code: 'MA1', name: 'Centrum' },
    district: { id: '_CITYDISTRICT1', code: 'SD1', caption: 'Skälby' },
  }))
