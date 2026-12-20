import { isoWeekday, localToInstant } from './time'
import { ScheduleSlot, SpecialDay } from './types'

export type SlotTimes = { startsAt: Date; endsAt: Date }

const specialDayKey = (raSystem: number, date: string) => `${raSystem}:${date}`

export class Calendar {
  private readonly schedules = new Map<number, ScheduleSlot[]>()
  private readonly specialDays = new Map<string, number>()

  constructor(schedule: ScheduleSlot[], specialDays: SpecialDay[]) {
    for (const slot of schedule) {
      const slots = this.schedules.get(slot.areaId) ?? []
      slots.push(slot)
      this.schedules.set(slot.areaId, slots)
    }
    for (const day of specialDays) {
      this.specialDays.set(specialDayKey(day.raSystem, day.date), day.dayNumber)
    }
  }

  dayType(raSystem: number, date: string): number {
    return (
      this.specialDays.get(specialDayKey(raSystem, date)) ?? isoWeekday(date)
    )
  }

  slotsOn(areaId: number, raSystem: number, date: string): ScheduleSlot[] {
    const dayType = this.dayType(raSystem, date)
    return (this.schedules.get(areaId) ?? [])
      .filter((slot) => slot.dayNumber === dayType)
      .sort((a, b) => a.pass - b.pass)
  }

  slotOn(
    areaId: number,
    raSystem: number,
    date: string,
    pass: number
  ): ScheduleSlot | undefined {
    return this.slotsOn(areaId, raSystem, date).find(
      (slot) => slot.pass === pass
    )
  }

  times(
    areaId: number,
    raSystem: number,
    date: string,
    pass: number
  ): SlotTimes | null {
    const slot = this.slotOn(areaId, raSystem, date, pass)
    return slot ? slotTimes(date, slot) : null
  }
}

export const slotTimes = (date: string, slot: ScheduleSlot): SlotTimes => ({
  startsAt: localToInstant(date, slot.start),
  endsAt: localToInstant(date, slot.end),
})
