import { describe, expect, it } from 'vitest'

import type { components } from '@/services/api/core/generated/api-types'
import type { Room } from '@/services/types'

import { CONDITION_TYPE } from '../constants/conditions'
import {
  buildInspectionWorkOrderGroups,
  componentAssignmentKey,
  type DamagedComponent,
  getDamagedComponents,
  toCreateInspectionWorkOrderGroup,
  workOrderGroupSignature,
} from './buildInspectionWorkOrderGroups'

type InspectionRoom = components['schemas']['InspectionRoom']

const rooms = [
  { id: 'r1', name: 'Kök', code: 'KOK' },
  { id: 'r2', name: 'Badrum', code: 'BAD' },
] as unknown as Room[]

const damaged = (componentId: string, label: string) => ({
  componentId,
  label,
  condition: CONDITION_TYPE.DAMAGED,
})

const inspectionData = {
  r1: {
    components: [
      damaged('comp-a', 'Diskmaskin'),
      damaged('comp-b', 'Spis'),
      { componentId: 'comp-ok', label: 'Fläkt', condition: 'good' },
    ],
    detailComponents: [
      {
        id: 'detail-1',
        label: 'Golvsockel',
        condition: CONDITION_TYPE.DAMAGED,
      },
    ],
  },
  r2: {
    components: [damaged('comp-c', 'Handfat')],
  },
} as unknown as Record<string, InspectionRoom>

const teams = [
  { id: 1, name: 'Snickare' },
  { id: 2, name: 'VVS' },
]

const key = (roomId: string, source: 'component' | 'detail', id: string) =>
  componentAssignmentKey(roomId, source, id)

const damagedComponent = (
  overrides: Partial<DamagedComponent> = {}
): DamagedComponent => ({
  key: 'r1:component:comp-kyl',
  componentId: 'comp-kyl',
  source: 'component',
  roomName: 'Kök',
  label: 'Kyl',
  actions: [],
  note: '',
  cost: 0,
  costResponsibility: null,
  ...overrides,
})

describe('getDamagedComponents', () => {
  it('exposes the component id and its source', () => {
    const result = getDamagedComponents(inspectionData, rooms)

    expect(
      result.map(({ componentId, source }) => ({ componentId, source }))
    ).toEqual([
      { componentId: 'comp-a', source: 'component' },
      { componentId: 'comp-b', source: 'component' },
      { componentId: 'detail-1', source: 'detail' },
      { componentId: 'comp-c', source: 'component' },
    ])
  })
})

describe('buildInspectionWorkOrderGroups', () => {
  const meta = { id: 'INSP-1', address: 'Gatan 1' }

  it('gives each resursgrupp only its own component ids', () => {
    const assignments = {
      [key('r1', 'component', 'comp-a')]: 1,
      [key('r1', 'component', 'comp-b')]: 1,
      [key('r2', 'component', 'comp-c')]: 2,
    }

    const groups = buildInspectionWorkOrderGroups(
      getDamagedComponents(inspectionData, rooms),
      assignments,
      teams,
      meta
    )

    expect(
      groups.map(({ maintenanceTeamId, components }) => ({
        maintenanceTeamId,
        components,
      }))
    ).toEqual([
      {
        maintenanceTeamId: 1,
        components: [{ id: 'comp-a' }, { id: 'comp-b' }],
      },
      { maintenanceTeamId: 2, components: [{ id: 'comp-c' }] },
    ])
  })

  it('excludes detail components, which are not OneCore components', () => {
    const assignments = {
      [key('r1', 'component', 'comp-a')]: 1,
      [key('r1', 'detail', 'detail-1')]: 1,
    }

    const [group] = buildInspectionWorkOrderGroups(
      getDamagedComponents(inspectionData, rooms),
      assignments,
      teams,
      meta
    )

    expect(group.components).toEqual([{ id: 'comp-a' }])
    // The detail still appears in the description text.
    expect(group.componentLabels).toEqual(['Diskmaskin', 'Golvsockel'])
  })

  it('gives a group of only detail components no components', () => {
    const [group] = buildInspectionWorkOrderGroups(
      getDamagedComponents(inspectionData, rooms),
      { [key('r1', 'detail', 'detail-1')]: 1 },
      teams,
      meta
    )

    expect(group.components).toEqual([])
  })

  it('deduplicates a component id that appears in two rooms', () => {
    const sharedData = {
      r1: { components: [damaged('comp-shared', 'Ventilation')] },
      r2: { components: [damaged('comp-shared', 'Ventilation')] },
    } as unknown as Record<string, InspectionRoom>

    const [group] = buildInspectionWorkOrderGroups(
      getDamagedComponents(sharedData, rooms),
      {
        [key('r1', 'component', 'comp-shared')]: 1,
        [key('r2', 'component', 'comp-shared')]: 1,
      },
      teams,
      meta
    )

    expect(group.components).toEqual([{ id: 'comp-shared' }])
  })

  it('joins distinct notes of a component in two rooms with a line break, in room order', () => {
    const [group] = buildInspectionWorkOrderGroups(
      [
        damagedComponent({
          key: 'r1:component:comp-shared',
          componentId: 'comp-shared',
          roomName: 'Kök',
          note: 'A',
        }),
        damagedComponent({
          key: 'r2:component:comp-shared',
          componentId: 'comp-shared',
          roomName: 'Badrum',
          note: 'B',
        }),
      ],
      { 'r1:component:comp-shared': 1, 'r2:component:comp-shared': 1 },
      teams,
      meta
    )

    expect(group.components).toEqual([{ id: 'comp-shared', note: 'A\nB' }])
  })

  it('keeps one copy of a note repeated for the same component in two rooms', () => {
    const [group] = buildInspectionWorkOrderGroups(
      [
        damagedComponent({
          key: 'r1:component:comp-shared',
          componentId: 'comp-shared',
          roomName: 'Kök',
          note: 'A',
        }),
        damagedComponent({
          key: 'r2:component:comp-shared',
          componentId: 'comp-shared',
          roomName: 'Badrum',
          note: 'A',
        }),
      ],
      { 'r1:component:comp-shared': 1, 'r2:component:comp-shared': 1 },
      teams,
      meta
    )

    expect(group.components).toEqual([{ id: 'comp-shared', note: 'A' }])
  })

  it('gives a component the note of its actions, note and cost, matching the description line', () => {
    const [group] = buildInspectionWorkOrderGroups(
      [
        damagedComponent({
          actions: ['Byte'],
          note: ' Sprucken lucka ',
          cost: 500,
          costResponsibility: 'tenant',
        }),
      ],
      { 'r1:component:comp-kyl': 1 },
      teams,
      meta
    )

    expect(group.components).toEqual([
      {
        id: 'comp-kyl',
        note: 'Byte: Sprucken lucka. Kostnad: 500 kr (Hyresgäst)',
      },
    ])
    expect(group.descriptionHtml).toBe(
      'Besiktning INSP-1 – Gatan 1<br><br>' +
        'Kök:<br>- Kyl – Byte: Sprucken lucka. Kostnad: 500 kr (Hyresgäst)'
    )
  })

  it('gives a component with only a note that note, without a cost when it is 0', () => {
    const [group] = buildInspectionWorkOrderGroups(
      [damagedComponent({ note: 'Repa', cost: 0 })],
      { 'r1:component:comp-kyl': 1 },
      teams,
      meta
    )

    expect(group.components).toEqual([{ id: 'comp-kyl', note: 'Repa' }])
  })

  it('gives a component with only a cost the cost without a responsibility', () => {
    const [group] = buildInspectionWorkOrderGroups(
      [damagedComponent({ note: '', cost: 200, costResponsibility: null })],
      { 'r1:component:comp-kyl': 1 },
      teams,
      meta
    )

    expect(group.components).toEqual([
      { id: 'comp-kyl', note: 'Kostnad: 200 kr' },
    ])
  })

  it('keeps the component note as plain text while the description stays escaped', () => {
    const [group] = buildInspectionWorkOrderGroups(
      [damagedComponent({ actions: ['Byte <tätning>'] })],
      { 'r1:component:comp-kyl': 1 },
      teams,
      meta
    )

    expect(group.components).toEqual([
      { id: 'comp-kyl', note: 'Byte <tätning>' },
    ])
    expect(group.descriptionHtml).toBe(
      'Besiktning INSP-1 – Gatan 1<br><br>' +
        'Kök:<br>- Kyl – Byte &lt;tätning&gt;'
    )
  })

  it('keeps the description text unchanged', () => {
    const [group] = buildInspectionWorkOrderGroups(
      getDamagedComponents(inspectionData, rooms),
      {
        [key('r1', 'component', 'comp-a')]: 1,
        [key('r1', 'detail', 'detail-1')]: 1,
        [key('r2', 'component', 'comp-c')]: 1,
      },
      teams,
      meta
    )

    expect(group.descriptionHtml).toBe(
      'Besiktning INSP-1 – Gatan 1<br><br>' +
        'Kök:<br>- Diskmaskin<br>- Golvsockel<br><br>' +
        'Badrum:<br>- Handfat'
    )
  })

  it('writes action names as stored, labels legacy codes and escapes names', () => {
    const [group] = buildInspectionWorkOrderGroups(
      [
        {
          key: 'r1:component:comp-kyl',
          componentId: 'comp-kyl',
          source: 'component',
          roomName: 'Kök',
          label: 'Kyl',
          actions: ['Byte', 'replacement', 'Byte <tätning>'],
          note: '',
          cost: 0,
          costResponsibility: null,
        },
      ],
      { 'r1:component:comp-kyl': 1 },
      teams,
      meta
    )

    expect(group.descriptionHtml).toBe(
      'Besiktning INSP-1 – Gatan 1<br><br>' +
        'Kök:<br>- Kyl – Byte, Byte, Byte &lt;tätning&gt;'
    )
  })
})

describe('workOrderGroupSignature', () => {
  // Two damaged components with the same label give the same description.
  const description = 'Besiktning INSP-1<br><br>Kök:<br>- Fönster'

  it('differs when only a component note changes', () => {
    expect(
      workOrderGroupSignature({
        descriptionHtml: description,
        components: [{ id: 'window-1', note: 'A' }],
      })
    ).not.toBe(
      workOrderGroupSignature({
        descriptionHtml: description,
        components: [{ id: 'window-1', note: 'B' }],
      })
    )
  })

  it('differs when only the component ids change', () => {
    expect(
      workOrderGroupSignature({
        descriptionHtml: description,
        components: [{ id: 'window-1' }],
      })
    ).not.toBe(
      workOrderGroupSignature({
        descriptionHtml: description,
        components: [{ id: 'window-2' }],
      })
    )
  })

  it('is the description and components, equal for identical groups', () => {
    const group = {
      descriptionHtml: 'A',
      components: [{ id: 'comp-a', note: 'N' }],
    }

    expect(workOrderGroupSignature(group)).toBe(
      '["A",[{"id":"comp-a","note":"N"}]]'
    )
    expect(workOrderGroupSignature(group)).toBe(
      workOrderGroupSignature({
        ...group,
        components: [{ id: 'comp-a', note: 'N' }],
      })
    )
  })
})

describe('toCreateInspectionWorkOrderGroup', () => {
  it('returns only the fields the create request takes', () => {
    expect(
      toCreateInspectionWorkOrderGroup({
        maintenanceTeamId: 1,
        maintenanceTeamName: 'Snickare',
        descriptionHtml: 'A',
        componentLabels: ['Kyl'],
        components: [{ id: 'comp-kyl', note: 'Repa' }],
      })
    ).toEqual({
      maintenanceTeamId: 1,
      maintenanceTeamName: 'Snickare',
      descriptionHtml: 'A',
      components: [{ id: 'comp-kyl', note: 'Repa' }],
    })
  })
})
