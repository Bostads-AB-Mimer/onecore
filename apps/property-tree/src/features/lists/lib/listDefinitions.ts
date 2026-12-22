import type { ListId } from '@/services/api/core/listIds'

// The lists core serves under /lists/{listId}, in the order the page shows them.

// Who receives the list. The page groups the cards under these headings.
export type ListGroup = 'Securitas' | 'Bostads Västerås'

export type ListCardDefinition = {
  id: ListId
  group: ListGroup
  // The full name, used in the send dialog and in toasts.
  title: string
  // The name on the card, under its group heading.
  name: string
  // One line under the name.
  summary: string
  // What the list holds and leaves out, shown under "Vad ingår?".
  includes: string[]
  excludes: string[]
  // Core names the download (`${fileStem} yyyy-mm-dd.xlsx`); this is the
  // fallback when it doesn't.
  fileStem: string
}

export const LIST_CARDS: ListCardDefinition[] = [
  {
    id: 'securitas',
    group: 'Securitas',
    title: 'Securitas',
    name: 'Lediga bilplatser',
    summary: 'Bilplatser som är lediga till och med idag',
    includes: ['Bilplatser som är lediga till och med idag'],
    excludes: [
      'Besöksparkering',
      'Parkering Centrumanläggning',
      'Parkeringsplatser för rörelsehindrade',
      'Testobjekt (hyres-ID som börjar med 000-)',
    ],
    fileStem: 'Lediga bilplatser',
  },
  {
    id: 'student-apartments',
    group: 'Bostads Västerås',
    title: 'Bostads Västerås – Vakanta studentlägenheter',
    name: 'Vakanta studentlägenheter',
    summary: 'Lediga nu eller framåt, utan nytt avtal',
    includes: [
      'Lediga studentlägenheter utan nytt avtal',
      'Lägenheter som blir lediga framåt',
    ],
    excludes: ['Lägenheter med spärr utan slutdatum'],
    fileStem: 'Studentlagenheter',
  },
  {
    id: 'student-parking',
    group: 'Bostads Västerås',
    title: 'Bostads Västerås – Vakanta bilplatser studentområde',
    name: 'Vakanta bilplatser studentområde',
    summary: 'Lediga nu eller framåt, utan nytt avtal',
    includes: [
      'Lediga bilplatser i studentområdet (kvartersvärdsområde 61150) utan nytt avtal',
      'Platser som blir lediga framåt',
    ],
    excludes: [
      'Besöksparkering',
      'Motorcykelgarage',
      'Platser för rörelsehindrade',
      'Platser med spärr utan slutdatum',
    ],
    fileStem: 'Studentbilplatser',
  },
]

/** The lists grouped by recipient, groups and lists in page order. */
export const LIST_GROUPS: { group: ListGroup; lists: ListCardDefinition[] }[] =
  LIST_CARDS.reduce<{ group: ListGroup; lists: ListCardDefinition[] }[]>(
    (groups, list) => {
      const existing = groups.find((g) => g.group === list.group)
      if (existing) existing.lists.push(list)
      else groups.push({ group: list.group, lists: [list] })
      return groups
    },
    []
  )

const swedishDate = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Europe/Stockholm',
})

/** The file name core gives the list today, e.g. "Lediga bilplatser 2026-12-22.xlsx". */
export const listFilename = (list: ListCardDefinition, now = new Date()) =>
  `${list.fileStem} ${swedishDate.format(now)}.xlsx`
