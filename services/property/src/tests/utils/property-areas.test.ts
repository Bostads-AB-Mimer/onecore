import { toPropertyCodeKey, withAreas } from '../../utils/property-areas'
import { PropertyRowWithAreaRefsFactory } from '../factories/property-row'

const KVV_AREA_ID = '11111111-1111-1111-1111-111111111111'
const COST_CENTER_ID = '33333333-3333-3333-3333-333333333333'

const lookup = {
  kvvArea: { id: KVV_AREA_ID, code: '61141', name: 'Distrikt Väst: SKÄLBY' },
  costCenter: { id: COST_CENTER_ID, code: '61140', name: 'Distrikt Väst' },
  responsibleKeycloakUserId: 'kc-user-1',
}

describe('toPropertyCodeKey', () => {
  it('trims and upper-cases so padded and differently cased codes match', () => {
    expect(toPropertyCodeKey(' 01801a  ')).toBe('01801A')
  })
})

describe('withAreas', () => {
  it('returns all four area levels and drops the joined Xpand rows', () => {
    const row = PropertyRowWithAreaRefsFactory.build({ code: '01801' })

    const [result] = withAreas([row], new Map([['01801', lookup]]))

    expect(result.areas).toEqual({
      costCenter: { id: COST_CENTER_ID, code: '61140', name: 'Distrikt Väst' },
      kvvArea: {
        id: KVV_AREA_ID,
        code: '61141',
        name: 'Distrikt Väst: SKÄLBY',
      },
      marketArea: { id: '_MARKETAREA1', code: 'MA1', name: 'Centrum' },
      cityDistrict: { id: '_CITYDISTRICT1', code: 'SD1', name: 'Skälby' },
    })
    expect(result).not.toHaveProperty('marketArea')
    expect(result).not.toHaveProperty('district')
    expect(result.code).toBe('01801')
    expect(result.acquisitionDate).toEqual(row.acquisitionDate)
  })

  it('never exposes the responsible kvartersvärd', () => {
    const row = PropertyRowWithAreaRefsFactory.build({ code: '01801' })

    const [result] = withAreas([row], new Map([['01801', lookup]]))

    expect(JSON.stringify(result)).not.toContain('kc-user-1')
    expect(result.areas.kvvArea).not.toHaveProperty('responsibleKeycloakUserId')
  })

  it('matches the KVV link on a normalised code', () => {
    const row = PropertyRowWithAreaRefsFactory.build({ code: '01801a' })

    const [result] = withAreas([row], new Map([['01801A', lookup]]))

    expect(result.areas.kvvArea?.code).toBe('61141')
  })

  it('sets each missing level to null', () => {
    const row = PropertyRowWithAreaRefsFactory.build({
      marketArea: null,
      district: null,
    })

    const [result] = withAreas([row], new Map())

    expect(result.areas).toEqual({
      costCenter: null,
      kvvArea: null,
      marketArea: null,
      cityDistrict: null,
    })
  })
})
