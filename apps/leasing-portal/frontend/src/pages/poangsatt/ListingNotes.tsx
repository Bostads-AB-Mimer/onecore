import { useState } from 'react'
import { format } from 'date-fns'
import { Pencil, Pin, PinOff, Plus, Save, Trash2 } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Skeleton,
  Textarea,
} from '@onecore/ui'

import { useLeasingHost } from '../../host/useLeasingHost'
import { QueryError } from '../QueryError'
import {
  type ListingNote,
  useAddListingNote,
  useListingNotes,
  useRemoveListingNote,
  useSetNotePin,
  useUpdateListingNote,
} from './useListingNotes'

const isBlank = (text: string) => text.trim() === ''

/** A textarea with Avbryt / Spara, for a new note or an edited one. */
function NoteForm({
  value,
  onChange,
  onCancel,
  onSave,
  isSaving,
  placeholder,
}: {
  value: string
  onChange: (value: string) => void
  onCancel: () => void
  onSave: () => void
  isSaving: boolean
  placeholder?: string
}) {
  return (
    <div className="space-y-3 rounded-md border bg-muted/20 p-3">
      <Textarea
        placeholder={placeholder}
        className="min-h-[80px] text-sm"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={onCancel}>
          Avbryt
        </Button>
        <Button
          size="sm"
          className="flex items-center gap-1"
          disabled={isBlank(value) || isSaving}
          onClick={onSave}
        >
          <Save className="h-4 w-4" />
          Spara
        </Button>
      </div>
    </div>
  )
}

/** "Noteringar" on the listing page. Everyone sees all notes; the author may
 * edit and delete their own (the server refuses anyone else). Each user may
 * pin any note for themselves; the server lists their pinned notes first. */
export function ListingNotes({ listingId }: { listingId: string }) {
  const { user } = useLeasingHost()
  const { data: notes, isPending, isError, error } = useListingNotes(listingId)
  const addNote = useAddListingNote(listingId)
  const updateNote = useUpdateListingNote(listingId)
  const removeNote = useRemoveListingNote(listingId)
  const setNotePin = useSetNotePin(listingId)

  // null while the new-note form is closed.
  const [newNote, setNewNote] = useState<string | null>(null)
  const [editing, setEditing] = useState<{
    noteId: number
    comment: string
  } | null>(null)
  const [noteToDelete, setNoteToDelete] = useState<ListingNote | null>(null)

  const saveNewNote = () => {
    if (newNote === null || isBlank(newNote)) return
    // On failure the hook shows a toast and the form keeps the text.
    addNote.mutate(newNote, { onSuccess: () => setNewNote(null) })
  }

  const saveEdit = () => {
    if (!editing || isBlank(editing.comment)) return
    updateNote.mutate(editing, { onSuccess: () => setEditing(null) })
  }

  return (
    <section aria-labelledby="listing-notes-heading" className="space-y-4">
      <h2 id="listing-notes-heading" className="text-lg font-semibold">
        Noteringar
      </h2>

      {isError ? (
        <QueryError error={error} />
      ) : isPending ? (
        <div className="space-y-3">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : (
        <>
          {newNote === null ? (
            <Button
              variant="outline"
              size="sm"
              className="flex items-center gap-1"
              onClick={() => setNewNote('')}
            >
              <Plus className="h-4 w-4" />
              Ny notering
            </Button>
          ) : (
            <NoteForm
              value={newNote}
              onChange={setNewNote}
              onCancel={() => setNewNote(null)}
              onSave={saveNewNote}
              isSaving={addNote.isPending}
              placeholder="Skriv en notering om denna bostad..."
            />
          )}

          {notes.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Inga noteringar har lagts till för denna bostad ännu.
            </p>
          ) : (
            <ul className="space-y-3">
              {notes.map((note) => {
                const isOwn = note.authorId === user.id
                return (
                  <li
                    key={note.id}
                    data-pinned={note.isPinned ? 'true' : undefined}
                    className={`rounded-md border p-3 ${note.isPinned ? 'border-amber-200 bg-amber-50' : ''}`}
                  >
                    <div className="mb-2 flex items-start justify-between">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        {note.isPinned && (
                          <Pin
                            aria-hidden="true"
                            className="h-4 w-4 flex-shrink-0 text-amber-600"
                          />
                        )}
                        <p className="truncate text-xs text-muted-foreground">
                          {format(new Date(note.createdAt), 'yyyy-MM-dd HH:mm')}{' '}
                          av {note.authorName}
                          {note.updatedAt && ' (redigerad)'}
                        </p>
                      </div>
                      <div className="ml-2 flex flex-shrink-0 gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-muted-foreground hover:text-amber-600"
                          aria-label={
                            note.isPinned ? 'Ta bort pin' : 'Pinna notering'
                          }
                          title={
                            note.isPinned ? 'Ta bort pin' : 'Pinna notering'
                          }
                          disabled={setNotePin.isPending}
                          onClick={() =>
                            setNotePin.mutate({
                              noteId: note.id,
                              pinned: !note.isPinned,
                            })
                          }
                        >
                          {note.isPinned ? (
                            <PinOff className="h-4 w-4" />
                          ) : (
                            <Pin className="h-4 w-4" />
                          )}
                        </Button>
                        {isOwn && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-muted-foreground"
                              aria-label="Redigera notering"
                              title="Redigera notering"
                              onClick={() =>
                                setEditing({
                                  noteId: note.id,
                                  comment: note.comment,
                                })
                              }
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-muted-foreground hover:text-destructive"
                              aria-label="Ta bort notering"
                              title="Ta bort notering"
                              onClick={() => setNoteToDelete(note)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                    {editing?.noteId === note.id ? (
                      <NoteForm
                        value={editing.comment}
                        onChange={(comment) =>
                          setEditing({ noteId: note.id, comment })
                        }
                        onCancel={() => setEditing(null)}
                        onSave={saveEdit}
                        isSaving={updateNote.isPending}
                      />
                    ) : (
                      <p className="whitespace-pre-wrap break-words text-sm">
                        {note.comment}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      <AlertDialog
        open={noteToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setNoteToDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ta bort notering?</AlertDialogTitle>
            <AlertDialogDescription>
              Noteringen tas bort för alla. Det går inte att ångra.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Avbryt</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (noteToDelete) removeNote.mutate(noteToDelete.id)
              }}
            >
              Ta bort
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
