import { useUser } from '@/auth/useUser'
import { formatSignatureLine } from '@/lib/signature'

/**
 * Signs comments with the user's signature, which core resolves from the
 * signature user attribute or, without it, from the name.
 */
export function useCommentWithSignature() {
  const userState = useUser()
  const signature =
    userState.tag === 'success' ? userState.user.signature : undefined

  const signatureLine = () => formatSignatureLine(signature, new Date())

  /**
   * Appends the signature line to a comment:
   * "Comment text\n\n2024-01-15 14:30 KARLIN"
   */
  const addSignature = (comment: string): string | undefined => {
    if (!comment?.trim()) return undefined

    return `${comment.trim()}\n\n${signatureLine()}`
  }

  return { addSignature, signatureLine }
}
