import { flattenRecord } from '../../helpers/flatten'

describe(flattenRecord, () => {
  it('flattens nested objects and joins arrays', () => {
    // Arrange
    const input = {
      a: 1,
      b: { c: 2 },
      d: [{ e: 1 }, { e: 2 }],
      f: ['x', 'y'],
      g: null,
    }

    // Act
    const result = flattenRecord(input)

    // Assert
    expect(result).toEqual({
      a: 1,
      'b.c': 2,
      'd.e': '1; 2',
      f: 'x; y',
      g: null,
    })
  })

  it('keeps booleans and drops undefined values', () => {
    // Act
    const result = flattenRecord({ t: true, u: undefined })

    // Assert
    expect(result).toEqual({ t: true })
  })
})
