import type { ListId } from '@/services/api/core/listIds'

// The lists core serves under /lists/{listId}, in the order the page shows them.

export type ListCardDefinition = {
  id: ListId
  title: string
  description: string
  // Core names the download (`${fileStem} yyyy-mm-dd.xlsx`); this is the
  // fallback when it doesn't.
  fileStem: string
}

export const LIST_CARDS: ListCardDefinition[] = [
  {
    id: 'securitas',
    title: 'Securitas',
    description:
      'Bilplatser som är lediga till och med idag, utom besöksparkering, Parkering Centrumanläggning, parkeringsplatser för rörelsehindrade och testobjekt (hyres-ID som börjar med 000-).',
    fileStem: 'Lediga bilplatser',
  },
  {
    id: 'student-apartments',
    title: 'Bostads Västerås – Vakanta studentlägenheter',
    description:
      'Lediga studentlägenheter utan nytt avtal, även de som blir lediga framåt. Lägenheter med spärr utan slutdatum ingår inte.',
    fileStem: 'Studentlagenheter',
  },
  {
    id: 'student-parking',
    title: 'Bostads Västerås – Vakanta bilplatser studentområde',
    description:
      'Lediga bilplatser i studentområdet (kvartersvärdsområde 61150) utan nytt avtal, även de som blir lediga framåt. Besöksparkering, motorcykelgarage, platser för rörelsehindrade och platser med spärr utan slutdatum ingår inte.',
    fileStem: 'Studentbilplatser',
  },
]

const swedishDate = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Europe/Stockholm',
})

/** The file name core gives the list today, e.g. "Lediga bilplatser 2026-12-22.xlsx". */
export const listFilename = (list: ListCardDefinition, now = new Date()) =>
  `${list.fileStem} ${swedishDate.format(now)}.xlsx`
