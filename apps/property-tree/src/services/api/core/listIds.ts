import type { paths } from './generated/api-types'

/** The lists core serves under /lists/{listId}. */
export type ListId =
  paths['/lists/{listId}']['get']['parameters']['path']['listId']
