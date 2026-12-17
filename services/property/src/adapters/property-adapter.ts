import { Prisma } from '@prisma/client'
import { map } from 'lodash'
import { logger } from '@onecore/utilities'

import { trimStrings } from '@src/utils/data-conversion'

import { OPERATING_COMPANY_CODES } from './company-scope'
import { prisma } from './db'

export type PropertyWithObject = Prisma.PropertyGetPayload<{
  include: {
    propertyObject: true
  }
}>

//todo: use actual type and mapper
const getPropertyByCode = async (
  code: string
): Promise<PropertyWithObject | null> => {
  try {
    const result = await prisma.property.findUnique({
      where: {
        code: code,
      },
      include: {
        district: {
          select: {
            id: true,
            code: true,
            caption: true,
          },
        },
        marketArea: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
        propertyObject: {
          select: {
            id: true,
            deleteMark: true,
            timestamp: true,
            objectTypeId: true,
            barcode: true,
            barcodeType: true,
            condition: true,
            conditionInspectionDate: true,
            vatAdjustmentPrinciple: true,
            energyClass: true,
            energyRegistered: true,
            energyReceived: true,
            energyIndex: true,
            heatingNature: true,
          },
        },
      },
    })

    return trimStrings(result)
  } catch (err) {
    logger.error({ err }, 'property-adapter.getPropertyByCode')
    throw err
  }
}

const getPropertyValuesByPropertyObjectId = async (
  propertyObjectId: string
) => {
  try {
    const result = await prisma.quantityValue
      .findMany({
        select: {
          value: true,
          quantityType: {
            select: {
              name: true,
              unitId: true,
            },
          },
        },
        where: {
          code: propertyObjectId,
        },
      })
      .then(trimStrings)
      .then((values) =>
        values.map((item) => ({
          value: item.value,
          unitId: item.quantityType.unitId,
          name: item.quantityType.name,
        }))
      )

    return result
  } catch (err) {
    logger.error(
      { err },
      'property-adapter.getPropertyValuesByPropertyObjectId'
    )
    throw err
  }
}

export type Property = Prisma.PropertyStructureGetPayload<{
  select: {
    id: true
    companyId: true
    companyName: true
    name: true
    code: true
    tract: true
    propertyId: true
  }
}>

export type PropertyRow = Prisma.PropertyGetPayload<undefined>

// Market area (babya) and city district (babyb), the two area levels that
// Xpand links straight from the property row.
const areaRefsInclude = {
  marketArea: { select: { id: true, code: true, name: true } },
  district: { select: { id: true, code: true, caption: true } },
} satisfies Prisma.PropertyInclude

export type PropertyRowWithAreaRefs = Prisma.PropertyGetPayload<{
  include: typeof areaRefsInclude
}>

// The property-level structure rows of a company (all other levels null),
// optionally narrowed to designations containing the tract.
const getCompanyPropertyObjectIds = async (
  companyCode: string,
  tract: string | undefined
): Promise<string[]> => {
  const propertyStructures = await prisma.propertyStructure.findMany({
    where: {
      companyCode,
      propertyId: { not: null },
      buildingId: null,
      managementUnitId: null,
      landAreaId: null,
      roomId: null,
      maintenanceUnitId: null,
      systemId: null,
      ...(tract ? { name: { contains: tract } } : {}),
    },
    select: { propertyObjectId: true },
  })

  return map(propertyStructures, 'propertyObjectId')
}

const getProperties = async (
  companyCode: string,
  tract: string | undefined
): Promise<PropertyRow[]> => {
  try {
    const propertyObjectIds = await getCompanyPropertyObjectIds(
      companyCode,
      tract
    )

    return await prisma.property
      .findMany({ where: { propertyObjectId: { in: propertyObjectIds } } })
      .then(trimStrings)
  } catch (err) {
    logger.error({ err }, 'property-adapter.getProperties')
    throw err
  }
}

const getPropertiesWithAreaRefs = async (
  companyCode: string,
  tract: string | undefined
): Promise<PropertyRowWithAreaRefs[]> => {
  try {
    const propertyObjectIds = await getCompanyPropertyObjectIds(
      companyCode,
      tract
    )

    return await prisma.property
      .findMany({
        where: { propertyObjectId: { in: propertyObjectIds } },
        include: areaRefsInclude,
      })
      .then(trimStrings)
  } catch (err) {
    logger.error({ err }, 'property-adapter.getPropertiesWithAreaRefs')
    throw err
  }
}

const searchProperties = (
  q: string
): Promise<Prisma.PropertyGetPayload<undefined>[]> => {
  try {
    return prisma.property
      .findMany({
        where: {
          OR: [
            { designation: { contains: q.toUpperCase() } },
            { code: { contains: q.toUpperCase() } },
          ],
          propertyObject: {
            propertyStructures: {
              some: { companyCode: { in: [...OPERATING_COMPANY_CODES] } },
            },
          },
        },
        orderBy: { code: 'asc' },
      })
      .then(trimStrings)
  } catch (err) {
    logger.error({ err }, 'property-adapter.searchProperties')
    throw err
  }
}

export {
  getPropertyByCode,
  getProperties,
  getPropertiesWithAreaRefs,
  getPropertyValuesByPropertyObjectId,
  searchProperties,
}
