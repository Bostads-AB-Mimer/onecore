import { components } from '../../../adapters/property-base-adapter/generated/api-types'
import { TenantComponentOption } from '../schemas'

type Room = components['schemas']['Room']

export type RoomComponent = components['schemas']['Component']

// Copy of EQUIPMENT_CODE_COMPONENT_TYPES in onecore-odoo onecore_maintenance_extension/models/constants.py.
export const EQUIPMENT_CODE_COMPONENT_TYPES: Record<string, string[]> = {
  DM: ['Diskmaskin'],
  SP: ['Spis', 'Ugn'],
  KY: ['Kyl', 'Kombiskåp'],
  FR: ['Frys', 'Kombiskåp'],
  KF: ['Kyl', 'Frys', 'Kombiskåp'],
  MU: ['Mikro'],
  TM: ['Tvättmaskin', 'Kombinerad Tvätt/Tork'],
  TT: ['Torktumlare', 'Kombinerad Tvätt/Tork'],
  TS: ['Torkskåp'],
  TÅ: ['Torkskåp'],
  MA: ['Mangel'],
}

const normalize = (value: string) => value.trim().toLowerCase()

const equipmentCodesFor = (typeName: string): string[] =>
  Object.entries(EQUIPMENT_CODE_COMPONENT_TYPES)
    .filter(([, typeNames]) =>
      typeNames.some((name) => normalize(name) === normalize(typeName))
    )
    .map(([code]) => code)

const roomNameOf = (room: Room): string =>
  room.name?.trim() || room.roomType?.name?.trim() || room.code

// 'Unknown' is the placeholder the Xpand import writes when the brand is missing.
const manufacturerOf = (component: RoomComponent): string | null => {
  const manufacturer = component.model?.manufacturer?.trim()
  return manufacturer && manufacturer !== 'Unknown' ? manufacturer : null
}

const installationTime = (component: RoomComponent): number => {
  const date = component.componentInstallations?.[0]?.installationDate
  return date ? new Date(date).getTime() : Number.POSITIVE_INFINITY
}

export const toTenantComponentOptions = (
  rooms: Room[],
  componentsByRoom: Record<string, RoomComponent[]>
): TenantComponentOption[] =>
  [...rooms]
    .sort((a, b) => a.sortingOrder - b.sortingOrder)
    .flatMap((room) =>
      (componentsByRoom[room.id] ?? [])
        .flatMap((component) => {
          const typeName = component.subtype?.componentType?.typeName?.trim()
          if (!typeName) return []

          const equipmentCodes = equipmentCodesFor(typeName)
          if (equipmentCodes.length === 0) return []

          return [
            {
              option: {
                id: component.id,
                typeName,
                subtypeName: component.subtype?.subTypeName ?? null,
                modelName: component.model?.modelName ?? null,
                manufacturer: manufacturerOf(component),
                roomId: room.id,
                roomName: roomNameOf(room),
                equipmentCodes,
              },
              installedAt: installationTime(component),
            },
          ]
        })
        .sort(
          (a, b) =>
            a.option.typeName.localeCompare(b.option.typeName, 'sv') ||
            a.installedAt - b.installedAt ||
            a.option.id.localeCompare(b.option.id)
        )
        .map(({ option }) => option)
    )
