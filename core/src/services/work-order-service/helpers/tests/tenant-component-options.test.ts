import * as factory from '../../../../../test/factories'
import { toTenantComponentOptions } from '../tenant-component-options'

const buildComponent = ({
  id,
  typeName,
  subTypeName = 'Fristående',
  modelName = 'Modell X',
  manufacturer = 'Electrolux',
  installationDate = '2024-01-01T00:00:00.000Z',
}: {
  id?: string
  typeName: string
  subTypeName?: string
  modelName?: string
  manufacturer?: string
  installationDate?: string
}) =>
  factory.component.build({
    ...(id ? { id } : {}),
    subtype: factory.componentSubtype.build({
      subTypeName,
      componentType: factory.componentType.build({ typeName }),
    }),
    model: factory.componentModel.build({ modelName, manufacturer }),
    componentInstallations: [
      factory.componentInstallation.build({ installationDate }),
    ],
  })

describe(toTenantComponentOptions, () => {
  it('returns a kitchen dishwasher as one option with code DM', () => {
    // Arrange
    const kitchen = factory.room.build({ name: 'Kök' })
    const dishwasher = buildComponent({
      typeName: 'Diskmaskin',
      subTypeName: 'Integrerad',
      modelName: 'Modell X',
    })

    // Act
    const result = toTenantComponentOptions([kitchen], {
      [kitchen.id]: [dishwasher],
    })

    // Assert
    expect(result).toEqual([
      {
        id: dishwasher.id,
        typeName: 'Diskmaskin',
        subtypeName: 'Integrerad',
        modelName: 'Modell X',
        manufacturer: 'Electrolux',
        roomId: kitchen.id,
        roomName: 'Kök',
        equipmentCodes: ['DM'],
      },
    ])
  })

  it('gives a fridge the manufacturer of its model', () => {
    // Arrange
    const room = factory.room.build()
    const fridge = buildComponent({ typeName: 'Kyl', manufacturer: 'Cylinda' })

    // Act
    const result = toTenantComponentOptions([room], {
      [room.id]: [fridge],
    })

    // Assert
    expect(result.map((option) => option.manufacturer)).toEqual(['Cylinda'])
  })

  it.each([['Unknown'], [''], ['   ']])(
    'gives a null manufacturer when the model manufacturer is %j',
    (manufacturer) => {
      // Arrange
      const room = factory.room.build()
      const fridge = buildComponent({ typeName: 'Kyl', manufacturer })

      // Act
      const result = toTenantComponentOptions([room], {
        [room.id]: [fridge],
      })

      // Assert
      expect(result.map((option) => option.manufacturer)).toEqual([null])
    }
  )

  it('trims the manufacturer', () => {
    // Arrange
    const room = factory.room.build()
    const fridge = buildComponent({
      typeName: 'Kyl',
      manufacturer: '  Cylinda ',
    })

    // Act
    const result = toTenantComponentOptions([room], {
      [room.id]: [fridge],
    })

    // Assert
    expect(result.map((option) => option.manufacturer)).toEqual(['Cylinda'])
  })

  it('gives a null manufacturer and model name when the component has no model', () => {
    // Arrange
    const room = factory.room.build()
    const fridge = factory.component.build({
      subtype: factory.componentSubtype.build({
        componentType: factory.componentType.build({ typeName: 'Kyl' }),
      }),
      componentInstallations: [factory.componentInstallation.build()],
    })

    // Act
    const [option] = toTenantComponentOptions([room], {
      [room.id]: [fridge],
    })

    // Assert
    expect(option.manufacturer).toBeNull()
    expect(option.modelName).toBeNull()
  })

  it.each([
    ['Diskmaskin', ['DM']],
    ['Spis', ['SP']],
    ['Ugn', ['SP']],
    ['Kyl', ['KY', 'KF']],
    ['Frys', ['FR', 'KF']],
    ['Kombiskåp', ['KY', 'FR', 'KF']],
    ['Mikro', ['MU']],
    ['Tvättmaskin', ['TM']],
    ['Kombinerad Tvätt/Tork', ['TM', 'TT']],
    ['Torktumlare', ['TT']],
    ['Torkskåp', ['TS', 'TÅ']],
    ['Mangel', ['MA']],
  ])('gives a %s the equipment codes %j', (typeName, equipmentCodes) => {
    // Arrange
    const room = factory.room.build()
    const component = buildComponent({ typeName })

    // Act
    const result = toTenantComponentOptions([room], {
      [room.id]: [component],
    })

    // Assert
    expect(result.map((option) => option.equipmentCodes)).toEqual([
      equipmentCodes,
    ])
  })

  it('matches the type name ignoring case and surrounding spaces', () => {
    // Arrange
    const room = factory.room.build()
    const component = buildComponent({ typeName: '  diskMASKIN ' })

    // Act
    const result = toTenantComponentOptions([room], {
      [room.id]: [component],
    })

    // Assert
    expect(result.map((option) => option.equipmentCodes)).toEqual([['DM']])
  })

  it('leaves out components whose type is not an appliance', () => {
    // Arrange
    const room = factory.room.build()

    // Act
    const result = toTenantComponentOptions([room], {
      [room.id]: [buildComponent({ typeName: 'Golv' })],
    })

    // Assert
    expect(result).toEqual([])
  })

  it('leaves out serial number, prices, warranty and specifications', () => {
    // Arrange
    const room = factory.room.build()

    // Act
    const [option] = toTenantComponentOptions([room], {
      [room.id]: [buildComponent({ typeName: 'Diskmaskin' })],
    })

    // Assert
    expect(Object.keys(option).sort()).toEqual([
      'equipmentCodes',
      'id',
      'manufacturer',
      'modelName',
      'roomId',
      'roomName',
      'subtypeName',
      'typeName',
    ])
  })

  it.each([
    [
      'the room type name when the room name is empty',
      { name: '', code: 'KOK01', typeName: 'Kök' },
      'Kök',
    ],
    [
      'the room type name when the room name is null',
      { name: null, code: 'KOK01', typeName: 'Kök' },
      'Kök',
    ],
    [
      'the room code when the room type has no name',
      { name: null, code: 'KOK01', typeName: null },
      'KOK01',
    ],
  ])('names the room after %s', (_label, roomFields, expectedRoomName) => {
    // Arrange
    const defaultRoom = factory.room.build()
    const room = factory.room.build({
      name: roomFields.name,
      code: roomFields.code,
      roomType: defaultRoom.roomType
        ? { ...defaultRoom.roomType, name: roomFields.typeName }
        : null,
    })

    // Act
    const result = toTenantComponentOptions([room], {
      [room.id]: [buildComponent({ typeName: 'Diskmaskin' })],
    })

    // Assert
    expect(result.map((option) => option.roomName)).toEqual([expectedRoomName])
  })

  it('names the room after its code when it has no room type', () => {
    // Arrange
    const room = factory.room.build({
      name: null,
      code: 'KOK01',
      roomType: null,
    })

    // Act
    const result = toTenantComponentOptions([room], {
      [room.id]: [buildComponent({ typeName: 'Diskmaskin' })],
    })

    // Assert
    expect(result.map((option) => option.roomName)).toEqual(['KOK01'])
  })

  it('orders by room sorting order, type name, installation date and id', () => {
    // Arrange
    const laterRoom = factory.room.build({ sortingOrder: 2 })
    const firstRoom = factory.room.build({ sortingOrder: 1 })
    const fridge2022 = buildComponent({
      id: '00000000-0000-0000-0004-000000000003',
      typeName: 'Kyl',
      installationDate: '2022-01-01T00:00:00.000Z',
    })
    const fridge2021b = buildComponent({
      id: '00000000-0000-0000-0004-000000000004',
      typeName: 'Kyl',
      installationDate: '2021-01-01T00:00:00.000Z',
    })
    const fridge2021a = buildComponent({
      id: '00000000-0000-0000-0004-000000000002',
      typeName: 'Kyl',
      installationDate: '2021-01-01T00:00:00.000Z',
    })
    const stove = buildComponent({
      id: '00000000-0000-0000-0004-000000000005',
      typeName: 'Spis',
    })
    const dishwasher = buildComponent({
      id: '00000000-0000-0000-0004-000000000006',
      typeName: 'Diskmaskin',
    })

    // Act
    const result = toTenantComponentOptions([laterRoom, firstRoom], {
      [laterRoom.id]: [fridge2022, fridge2021b, fridge2021a],
      [firstRoom.id]: [stove, dishwasher],
    })

    // Assert
    expect(result.map((option) => option.id)).toEqual([
      dishwasher.id,
      stove.id,
      fridge2021a.id,
      fridge2021b.id,
      fridge2022.id,
    ])
  })
})
