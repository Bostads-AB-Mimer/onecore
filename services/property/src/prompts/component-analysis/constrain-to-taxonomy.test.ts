import { constrainToTaxonomy } from './constrain-to-taxonomy'

const analysis = {
  componentCategory: 'Vitvara',
  componentType: 'Kylskåp',
  componentTypeId: null,
  componentSubtype: null,
  manufacturer: 'Bosch',
  model: null,
  serialNumber: null,
  estimatedAge: null,
  condition: null,
  specifications: null,
  dimensions: null,
  warrantyMonths: null,
  ncsCode: null,
  additionalInformation: null,
  confidence: 0.8,
}

const fridgeId = '11111111-1111-1111-1111-111111111111'
const fanId = '33333333-3333-3333-3333-333333333333'

const taxonomy = {
  categoryName: 'Vitvaror',
  types: [
    { id: fridgeId, typeName: 'Kylskåp' },
    { id: '22222222-2222-2222-2222-222222222222', typeName: 'Diskmaskin' },
    { id: fanId, typeName: 'Köksfläkt' },
  ],
}

describe('constrainToTaxonomy', () => {
  it('pins componentCategory to the selected category', () => {
    expect(constrainToTaxonomy(analysis, taxonomy).componentCategory).toBe(
      'Vitvaror'
    )
  })

  it('keeps a componentType that is in the category and returns its id', () => {
    const result = constrainToTaxonomy(analysis, taxonomy)
    expect(result.componentType).toBe('Kylskåp')
    expect(result.componentTypeId).toBe(fridgeId)
  })

  it('returns the library spelling and id when the model changed case or padding', () => {
    const result = constrainToTaxonomy(
      { ...analysis, componentType: '  KÖKSFLÄKT ' },
      taxonomy
    )
    expect(result.componentType).toBe('Köksfläkt')
    expect(result.componentTypeId).toBe(fanId)
  })

  it('matches a library name that contains a line break', () => {
    const result = constrainToTaxonomy(
      { ...analysis, componentType: 'Kyl och frys' },
      {
        categoryName: 'Vitvaror',
        types: [{ id: fridgeId, typeName: 'Kyl och\nfrys' }],
      }
    )
    expect(result.componentType).toBe('Kyl och\nfrys')
    expect(result.componentTypeId).toBe(fridgeId)
  })

  it('nulls a componentType that is not in the category', () => {
    const result = constrainToTaxonomy(
      { ...analysis, componentType: 'Kyl/frys' },
      taxonomy
    )
    expect(result.componentType).toBeNull()
    expect(result.componentTypeId).toBeNull()
  })

  it('leaves a null componentType as null', () => {
    const result = constrainToTaxonomy(
      { ...analysis, componentType: null },
      taxonomy
    )
    expect(result.componentType).toBeNull()
    expect(result.componentTypeId).toBeNull()
  })

  it('leaves componentType untouched, without an id, when the category has no types', () => {
    const result = constrainToTaxonomy(
      { ...analysis, componentType: 'Kyl/frys' },
      { categoryName: 'VVS', types: [] }
    )
    expect(result.componentCategory).toBe('VVS')
    expect(result.componentType).toBe('Kyl/frys')
    expect(result.componentTypeId).toBeNull()
  })

  it('does not change the other fields', () => {
    expect(constrainToTaxonomy(analysis, taxonomy)).toEqual({
      ...analysis,
      componentCategory: 'Vitvaror',
      componentTypeId: fridgeId,
    })
  })
})
