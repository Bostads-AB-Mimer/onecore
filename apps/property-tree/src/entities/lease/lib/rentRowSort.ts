import type {
  LeaseRentRowSort,
  LeaseRentRowSortDir,
} from '@/services/api/core/leaseRentRowService'

/**
 * The sort after a click on a column header: a new column sorts ascending,
 * the sorted column again turns the order around.
 */
export const nextRentRowSort = (
  current: { sort: LeaseRentRowSort | undefined; dir: LeaseRentRowSortDir },
  column: LeaseRentRowSort
): { sort: LeaseRentRowSort; dir: LeaseRentRowSortDir } => ({
  sort: column,
  dir: column === current.sort && current.dir === 'asc' ? 'desc' : 'asc',
})
