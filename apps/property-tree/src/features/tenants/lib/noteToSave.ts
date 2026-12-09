/**
 * The tenant note to save, or null when it can't be saved yet: it needs a
 * contact, some text and the user's signature. Notes are never saved with a
 * placeholder signature: the signature is written into the note text in Xpand
 * and can't be corrected afterwards.
 */
export function noteToSave({
  contactCode,
  content,
  signature,
}: {
  contactCode: string | undefined
  content: string
  signature: string | undefined
}): { contactCode: string; content: string; author: string } | null {
  const trimmedContent = content.trim()
  if (!contactCode || !trimmedContent || !signature) return null

  return { contactCode, content: trimmedContent, author: signature }
}
