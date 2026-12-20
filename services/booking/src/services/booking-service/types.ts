export type AccessRight = {
  objectIds: number[]
  activeDays: string
  blocked: boolean
  validFrom: string | null
  validTo: string | null
  monthLimits: number[]
  concurrentLimits: number[]
}

export type BookingObject = {
  id: number
  name: string
  unit: number
  raSystem: number
  category: number
  areaId: number
  areaName: string
  horizonDays: number
  closedFrom: string | null
  closedTo: string | null
}

export type ScheduleSlot = {
  areaId: number
  dayNumber: number
  pass: number
  start: number
  end: number
  bookable: boolean
}

export type SpecialDay = {
  raSystem: number
  date: string
  dayNumber: number
}

export type ObjectBooking = {
  id: number
  householdId: number | null
  objectId: number
  date: string
  pass: number
  bits: number
}

export type HouseholdBooking = ObjectBooking & {
  objectName: string
  raSystem: number | null
  category: number | null
  areaId: number | null
}

export type NewBooking = {
  unit: number
  objectId: number
  householdId: number
  date: string
  pass: number
  raStamp: string
}
