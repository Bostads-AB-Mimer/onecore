import { Factory } from 'fishery'

// A row of the comment table, for inserting notes with a fixed createdAt.
export type CommentRow = {
  targetType: string
  targetId: number
  authorId: string
  authorName: string
  type: 'COMMENT' | 'WARNING' | 'STOP'
  comment: string
  createdAt: Date
}

export const CommentRowFactory = Factory.define<CommentRow>(({ sequence }) => ({
  targetType: 'listing',
  targetId: 42,
  authorId: 'u-1',
  authorName: 'Anna Uthyrare',
  type: 'COMMENT',
  comment: `Note ${sequence}`,
  createdAt: new Date('2026-09-01T08:00:00.000Z'),
}))
