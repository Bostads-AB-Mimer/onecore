import { z } from 'zod'
import {
  zodToOpenApiSchemas,
  type OpenApiSchemaObject,
} from '@/openapi/zod-to-openapi'

// Converter output is untyped JSON; nested lookups narrow it to the shape a test reads
const propertiesOf = (
  schema: OpenApiSchemaObject
): Record<string, OpenApiSchemaObject> =>
  schema.properties as Record<string, OpenApiSchemaObject>

const toNumber = (value: unknown) =>
  typeof value === 'string' ? Number(value) : value

describe('zodToOpenApiSchemas', () => {
  it.each([
    [
      'a nullable string in OpenAPI 3.0 form',
      z.string().nullable(),
      { type: 'string', nullable: true },
    ],
    [
      'a date as a date-time string',
      z.date(),
      { type: 'string', format: 'date-time' },
    ],
    [
      'a coerced date as a date-time string',
      z.coerce.date(),
      { type: 'string', format: 'date-time' },
    ],
    [
      'a preprocessed number as its output number',
      z.preprocess(toNumber, z.number()),
      { type: 'number' },
    ],
    [
      'a transformed string as its input string',
      z.string().transform((value) => value.trim()),
      { type: 'string' },
    ],
  ])('writes %s', (_label, schema, expected) => {
    // Act
    const result = zodToOpenApiSchemas('Field', schema)

    // Assert
    expect(result).toEqual({ Field: expected })
  })

  it('writes a guid as a uuid-formatted string', () => {
    // Act
    const result = zodToOpenApiSchemas('Id', z.guid())

    // Assert
    expect(result.Id).toMatchObject({ type: 'string', format: 'uuid' })
  })

  it('leaves optional and defaulted fields out of required', () => {
    // Arrange
    const schema = z.object({
      note: z.string().optional(),
      count: z.number().default(1),
      name: z.string(),
    })

    // Act
    const result = zodToOpenApiSchemas('Thing', schema)

    // Assert
    expect(Object.keys(propertiesOf(result.Thing))).toEqual([
      'note',
      'count',
      'name',
    ])
    expect(result.Thing.required).toEqual(['name'])
  })

  it('registers each definition and points at it with a components ref', () => {
    // Arrange
    const Key = z.object({ id: z.string(), keyName: z.string() })
    const KeyDetails = z.object({ key: Key, note: z.string() })

    // Act
    const result = zodToOpenApiSchemas('KeyDetails', KeyDetails, { Key })

    // Assert
    expect(Object.keys(result).sort()).toEqual(['Key', 'KeyDetails'])
    expect(propertiesOf(result.KeyDetails).key).toEqual({
      $ref: '#/components/schemas/Key',
    })
    expect(propertiesOf(result.KeyDetails).note).toEqual({ type: 'string' })
    expect(propertiesOf(result.Key)).toEqual({
      id: { type: 'string' },
      keyName: { type: 'string' },
    })
  })

  it('writes a sub-schema used twice out in full each time', () => {
    // Arrange
    const Address = z.object({ street: z.string() })
    const schema = z.object({ home: Address, work: Address })

    // Act
    const result = zodToOpenApiSchemas('Person', schema)

    // Assert
    const properties = propertiesOf(result.Person)
    expect(properties.home).toMatchObject({
      type: 'object',
      properties: { street: { type: 'string' } },
      required: ['street'],
    })
    expect(properties.work).toEqual(properties.home)
    expect(JSON.stringify(result)).not.toContain('$ref')
    expect(result.Person).not.toHaveProperty('$defs')
  })

  it('leaves out the $schema key on every schema it returns', () => {
    // Arrange
    const Key = z.object({ id: z.string() })
    const KeyDetails = z.object({ key: Key })

    // Act
    const result = zodToOpenApiSchemas('KeyDetails', KeyDetails, { Key })

    // Assert
    expect(result.KeyDetails).not.toHaveProperty('$schema')
    expect(result.Key).not.toHaveProperty('$schema')
  })
})
