import type { PropertyKvvAreaLookup } from '@src/types/kvv-area'
import type { PropertyAreas } from '@src/types/property'
import type {
  PropertyRow,
  PropertyRowWithAreaRefs,
} from '@src/adapters/property-adapter'

// Xpand property codes are space-padded char columns and SQL compares them
// ignoring trailing blanks and case; JavaScript does not, so both sides of a
// lookup go through this.
export const toPropertyCodeKey = (code: string): string =>
  code.trim().toUpperCase()

export type PropertyWithAreas = PropertyRow & { areas: PropertyAreas }

// Replaces the joined Xpand rows (marketArea, district) with the API's areas
// object and adds the KVV-area and cost center (distrikt) from the OneCore
// link table. The responsible kvartersvärd is deliberately left out.
export const withAreas = (
  rows: PropertyRowWithAreaRefs[],
  kvvAreasByCode: Map<string, PropertyKvvAreaLookup>
): PropertyWithAreas[] =>
  rows.map(({ marketArea, district, ...property }) => {
    const kvv = kvvAreasByCode.get(toPropertyCodeKey(property.code))

    return {
      ...property,
      areas: {
        costCenter: kvv?.costCenter ?? null,
        kvvArea: kvv?.kvvArea ?? null,
        marketArea: marketArea
          ? { id: marketArea.id, code: marketArea.code, name: marketArea.name }
          : null,
        cityDistrict: district
          ? { id: district.id, code: district.code, name: district.caption }
          : null,
      },
    }
  })
