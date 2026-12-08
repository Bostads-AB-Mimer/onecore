import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Download,
  FileSpreadsheet,
  Loader2,
  Mail,
  Pencil,
  Send,
} from 'lucide-react'

import { coreApiBaseUrl } from '@/services/api/core/baseApi'
import { listsService } from '@/services/api/core/listsService'

import { useToast } from '@/shared/hooks/useToast'
import { formatChangedBy } from '@/shared/lib/formatChangedBy'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/AlertDialog'
import { Button } from '@/shared/ui/Button'
import { Card, CardContent } from '@/shared/ui/Card'
import { Input } from '@/shared/ui/Input'
import { Label } from '@/shared/ui/Label'
import { ViewLayout } from '@/shared/ui/layout'

// Fetches the xlsx file from core (the session cookie authenticates it) and
// saves it. Core gives the number of rows in X-Row-Count.
const downloadFile = async (path: string, filename: string) => {
  const response = await fetch(`${coreApiBaseUrl}${path}`, {
    credentials: 'include',
  })
  if (!response.ok) throw new Error(`Hämtning misslyckades: ${response.status}`)

  const header = response.headers.get('X-Row-Count')
  const rowCount = header === null ? null : Number(header)
  const blob = await response.blob()

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  setTimeout(() => {
    URL.revokeObjectURL(url)
    a.remove()
  }, 1000)

  return { filename, rowCount }
}

const isValidEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

const settingsKey = ['lists', 'securitas', 'settings']

const description =
  'Bilplatser som är lediga till och med idag, utom besöksparkering, Parkering Centrumanläggning, parkeringsplatser för rörelsehindrade och testobjekt (hyres-ID som börjar med 000-).'

function SecuritasCard() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [isConfirmOpen, setIsConfirmOpen] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)

  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: listsService.getSecuritasSettings,
  })
  const recipient = settings.data?.recipient ?? null
  const changedBy = settings.data
    ? formatChangedBy(settings.data.updatedBy, settings.data.updatedAt)
    : null

  const saveRecipient = useMutation({
    mutationFn: listsService.updateSecuritasRecipient,
    onSuccess: () => {
      setIsEditing(false)
      queryClient.invalidateQueries({ queryKey: settingsKey })
    },
    onError: (error) =>
      toast({
        title: 'Kunde inte spara mottagaren',
        description: error.message,
        variant: 'destructive',
      }),
  })

  const send = useMutation({
    mutationFn: listsService.sendSecuritas,
    onSuccess: (sent) => {
      setIsConfirmOpen(false)
      toast({
        title: `Securitas skickad till ${sent.recipient}`,
        description: `${sent.rowCount} rader`,
      })
    },
    onError: (error) => {
      setIsConfirmOpen(false)
      toast({
        title: 'Kunde inte skicka Securitas',
        description: error.message,
        variant: 'destructive',
      })
    },
  })

  const draftIsValid = isValidEmail(draft)

  const startEditing = () => {
    setDraft(recipient ?? '')
    setIsEditing(true)
  }

  const handleDownload = async () => {
    setIsDownloading(true)
    try {
      const { filename, rowCount } = await downloadFile(
        '/lists/securitas',
        `securitas-${new Date().toISOString().split('T')[0]}.xlsx`
      )
      toast({
        title: 'Securitas hämtad',
        description:
          rowCount === null ? filename : `${rowCount} rader i ${filename}`,
      })
    } catch {
      toast({
        title: 'Kunde inte hämta Securitas',
        description: 'Försök igen om en stund.',
        variant: 'destructive',
      })
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <FileSpreadsheet className="h-8 w-8 shrink-0 text-primary" />
          <div className="flex-1 space-y-1">
            <h2 className="text-lg font-semibold">Securitas</h2>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={handleDownload}
              disabled={isDownloading}
              className="gap-2"
            >
              {isDownloading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Ladda ner
            </Button>
            <Button
              onClick={() => setIsConfirmOpen(true)}
              disabled={isEditing || !recipient}
              className="gap-2"
            >
              <Send className="h-4 w-4" />
              Skicka
            </Button>
          </div>
        </div>

        <div className="border-t pt-4">
          {isEditing ? (
            <form
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
              onSubmit={(event) => {
                event.preventDefault()
                if (draftIsValid) saveRecipient.mutate(draft.trim())
              }}
            >
              <div className="flex-1 space-y-1">
                <Label htmlFor="recipient-securitas">E-post</Label>
                <Input
                  id="recipient-securitas"
                  type="email"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  aria-invalid={!draftIsValid}
                  autoFocus
                />
                {!draftIsValid && (
                  <p className="text-sm text-destructive">
                    Ange en giltig e-postadress.
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <Button
                  type="submit"
                  disabled={!draftIsValid || saveRecipient.isPending}
                >
                  Spara
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsEditing(false)}
                >
                  Avbryt
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex items-start gap-2 text-sm">
              <Mail className="mt-0.5 h-4 w-4 text-muted-foreground" />
              <div className="space-y-0.5">
                {settings.isLoading ? (
                  <span className="text-muted-foreground">
                    Hämtar mottagare…
                  </span>
                ) : settings.isError ? (
                  <span className="text-destructive">
                    Kunde inte hämta mottagaren. Försök igen om en stund.
                  </span>
                ) : recipient ? (
                  <>
                    <div>
                      <span className="text-muted-foreground">
                        Skickas till{' '}
                      </span>
                      <span className="font-medium">{recipient}</span>
                    </div>
                    {changedBy && (
                      <div className="text-muted-foreground">{changedBy}</div>
                    )}
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    Ingen mottagare vald – lägg till e-post
                  </span>
                )}
              </div>
              {!settings.isLoading && !settings.isError && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto gap-1"
                  onClick={startEditing}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {recipient ? 'Ändra e-post' : 'Lägg till e-post'}
                </Button>
              )}
            </div>
          )}
        </div>
      </CardContent>

      <AlertDialog
        open={isConfirmOpen}
        onOpenChange={(open) => !send.isPending && setIsConfirmOpen(open)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Skicka Securitas-listan</AlertDialogTitle>
            <AlertDialogDescription>
              Skicka Securitas-listan till {recipient}?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={send.isPending}>
              Avbryt
            </AlertDialogCancel>
            <Button
              onClick={() => send.mutate()}
              disabled={send.isPending}
              className="gap-2"
            >
              {send.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Skicka
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

export function ListsPage() {
  return (
    <ViewLayout className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Listor</h1>
        <p className="text-muted-foreground mt-1">
          Färdiga listor att hämta eller få mejlade
        </p>
      </div>

      <div className="space-y-3">
        <SecuritasCard />
      </div>
    </ViewLayout>
  )
}
