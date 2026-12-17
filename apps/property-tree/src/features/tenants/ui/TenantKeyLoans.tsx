import { useCallback, useMemo } from 'react'
import { ExternalLink, Key, Loader2 } from 'lucide-react'

import { formatDate } from '@/entities/lease'

import type { Lease } from '@/services/api/core/leaseService'

import { resolve } from '@/shared/lib/env'
import { Badge } from '@/shared/ui/Badge'
import { Button } from '@/shared/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/Card'
import { CollapsibleTable } from '@/shared/ui/CollapsibleTable'

import { useTenantKeyLoans } from '../hooks/useTenantKeyLoans'
import {
  buildKeyLoanRows,
  getKeyLoanTargets,
  getLoanRowRentalObjects,
  isUnreturnedLoanOnEndedLease,
  type KeyLoanTableRow as TableRow,
  type KeyLoanWithDetails,
} from '../lib/tenantKeyLoans'

const KeyTypeLabels: Record<string, string> = {
  HN: 'Huvudnyckel',
  FS: 'Fastighet',
  MV: 'Motorvärmarnyckel',
  LGH: 'Lägenhet',
  PB: 'Postbox',
  GAR: 'Garagenyckel',
  LOK: 'Lokalnyckel',
  HL: 'Hänglås',
  FÖR: 'Förrådsnyckel',
  SOP: 'Sopsug',
  MB: 'Miljöbod',
  TV: 'Tvättstuga',
  ÖVR: 'Övrigt',
}

interface TenantKeyLoansProps {
  contactCode: string
  leases?: Lease[]
  isLoadingLeases: boolean
}

function getLoanStatus(loan: KeyLoanWithDetails) {
  if (loan.returnedAt) return 'returned'
  if (loan.pickedUpAt) return 'active'
  return 'not-picked-up'
}

function getPickupAvailabilityBadge(loan: KeyLoanWithDetails) {
  const availableFrom = loan.availableToNextTenantFrom
  if (!availableFrom) return null

  const availableDate = new Date(availableFrom)
  const now = new Date()
  const formattedDate = availableDate.toLocaleDateString('sv-SE')

  if (availableDate > now) {
    return <Badge variant="destructive">Får lämnas ut {formattedDate}</Badge>
  }
  return <Badge variant="default">Får lämnas ut från {formattedDate}</Badge>
}

function getStatusBadge(loan: KeyLoanWithDetails) {
  const status = getLoanStatus(loan)
  switch (status) {
    case 'active':
      return <Badge variant="success">Aktiv</Badge>
    case 'returned':
      return <Badge variant="secondary">Återlämnad</Badge>
    case 'not-picked-up':
      return (
        <div className="flex flex-wrap gap-1">
          <Badge variant="outline">Ej upphämtad</Badge>
          {getPickupAvailabilityBadge(loan)}
        </div>
      )
  }
}

function formatLoanType(loanType: string) {
  switch (loanType) {
    case 'TENANT':
      return 'Hyresgäst'
    case 'MAINTENANCE':
      return 'Underhåll'
    default:
      return loanType
  }
}

function formatDateOrDash(date: string | null | undefined) {
  return date ? formatDate(date) : '-'
}

// A loan with only tags (key cards) shows its tag count instead of 0 keys
function formatLoanItemCount(loan: KeyLoanWithDetails, keySuffix = '') {
  const cardCount = loan.keyCardsArray?.length ?? 0
  if (loan.keysArray.length === 0 && cardCount > 0) return `${cardCount} taggar`
  return `${loan.keysArray.length}${keySuffix}`
}

// On an ended lease the lease status ("Upphört") explains why the loan is still listed
function getLoanRowStatusBadge(loan: KeyLoanWithDetails, lease?: Lease) {
  return isUnreturnedLoanOnEndedLease(loan, lease) ? (
    <Badge variant="destructive">Upphört</Badge>
  ) : (
    getStatusBadge(loan)
  )
}

function LoanKeysDetail({ loan }: { loan: KeyLoanWithDetails }) {
  const keys = loan.keysArray
  const cards = loan.keyCardsArray ?? []
  if (keys.length === 0 && cards.length === 0) return null

  return (
    <div className="space-y-4">
      {keys.length > 0 && (
        <div className="space-y-2">
          <div className="text-sm font-medium text-muted-foreground">
            Nycklar i lånet
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground text-xs">
                <th className="pb-1 pr-4 font-medium">Nyckelnamn</th>
                <th className="pb-1 pr-4 font-medium">Typ</th>
                <th className="pb-1 pr-4 font-medium">Löpnr</th>
                <th className="pb-1 font-medium">Hyresobjekt</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => (
                <tr key={key.id} className="border-t border-border/50">
                  <td className="py-1.5 pr-4">{key.keyName}</td>
                  <td className="py-1.5 pr-4">
                    <Badge variant="secondary">
                      {KeyTypeLabels[key.keyType] || key.keyType}
                    </Badge>
                  </td>
                  <td className="py-1.5 pr-4 text-muted-foreground">
                    {key.keySequenceNumber ?? '-'}
                  </td>
                  <td className="py-1.5 text-muted-foreground">
                    {key.rentalObjectCode || '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cards.length > 0 && (
        <div className="space-y-2">
          <div className="text-sm font-medium text-muted-foreground">
            Taggar i lånet
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground text-xs">
                <th className="pb-1 pr-4 font-medium">Taggnamn</th>
                <th className="pb-1 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {cards.map((card) => (
                <tr key={card.cardId} className="border-t border-border/50">
                  <td className="py-1.5 pr-4">{card.name || card.cardId}</td>
                  <td className="py-1.5">
                    <Badge variant={card.disabled ? 'destructive' : 'success'}>
                      {card.disabled ? 'Spärrat' : 'Aktivt'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function TenantKeyLoans({
  contactCode,
  leases,
  isLoadingLeases,
}: TenantKeyLoansProps) {
  const targets = useMemo(
    () => getKeyLoanTargets(leases, contactCode),
    [leases, contactCode]
  )

  const keyLoansQuery = useTenantKeyLoans(contactCode, targets, isLoadingLeases)
  const { data, isError } = keyLoansQuery
  // While the query waits for the leases it is disabled, and isLoading is false then
  const isLoading = isLoadingLeases || keyLoansQuery.isLoading
  const loansByRentalObject = data?.loansByRentalObject
  const failedCodes = data?.failedCodes ?? []
  const contactLookupFailed = data?.contactLookupFailed ?? false

  const keysUrl = resolve('VITE_KEYS_URL', '')

  const openInKeysPortal = useCallback(
    (rentalObjectCode: string) => {
      if (!keysUrl) return
      window.open(`${keysUrl}/KeyLoan?object=${rentalObjectCode}`, '_blank')
    },
    [keysUrl]
  )

  const tableRows = useMemo<TableRow[]>(
    () =>
      loansByRentalObject
        ? buildKeyLoanRows(loansByRentalObject, targets, data?.failedCodes)
        : [],
    [loansByRentalObject, targets, data?.failedCodes]
  )

  const columns = useMemo(
    () => [
      {
        key: 'loanType',
        label: 'Lånetyp',
        render: (row: TableRow) =>
          row.kind === 'loan' ? (
            (row.lease?.type ?? formatLoanType(row.loan.loanType))
          ) : (
            <span className="text-muted-foreground">{row.lease.type}</span>
          ),
      },
      {
        key: 'rentalObject',
        label: 'Hyresobjekt',
        render: (row: TableRow) => {
          if (row.kind === 'no-loan') return row.lease.rentalPropertyId
          const codes = getLoanRowRentalObjects(row.loan, row.lease)
          if (codes.length === 0)
            return <span className="text-muted-foreground">-</span>
          return (
            <div className="space-y-0.5">
              {codes.map((code) => (
                <div key={code} className="text-sm">
                  {code}
                </div>
              ))}
            </div>
          )
        },
      },
      {
        key: 'keyCount',
        label: 'Antal nycklar',
        render: (row: TableRow) =>
          row.kind === 'loan' ? (
            isUnreturnedLoanOnEndedLease(row.loan, row.lease) ? (
              // Light red: the lease has ended but the tenant still has these keys
              <Badge
                variant="outline"
                className="bg-red-50 text-red-700 hover:bg-red-50 border-red-200"
              >
                {formatLoanItemCount(row.loan)}
              </Badge>
            ) : (
              <Badge variant="secondary">{formatLoanItemCount(row.loan)}</Badge>
            )
          ) : (
            <Badge variant="secondary">0</Badge>
          ),
      },
      {
        key: 'status',
        label: 'Status',
        render: (row: TableRow) =>
          row.kind === 'loan' ? (
            getLoanRowStatusBadge(row.loan, row.lease)
          ) : (
            <Badge variant="success">Aktiv</Badge>
          ),
      },
      {
        key: 'createdAt',
        label: 'Skapad',
        render: (row: TableRow) =>
          row.kind === 'loan' ? formatDateOrDash(row.loan.createdAt) : '-',
      },
      {
        key: 'pickedUpAt',
        label: 'Upphämtat',
        render: (row: TableRow) =>
          row.kind === 'loan' ? formatDateOrDash(row.loan.pickedUpAt) : '-',
      },
      {
        key: 'returnedAt',
        label: 'Återlämnat',
        render: (row: TableRow) =>
          row.kind === 'loan' ? formatDateOrDash(row.loan.returnedAt) : '-',
      },
      ...(keysUrl
        ? [
            {
              key: 'actions',
              label: '',
              render: (row: TableRow) => {
                const rentalObjectCode =
                  row.kind === 'loan'
                    ? getLoanRowRentalObjects(row.loan, row.lease)[0]
                    : row.lease.rentalPropertyId
                if (!rentalObjectCode) return null
                return (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={(e: React.MouseEvent) => {
                      e.stopPropagation()
                      openInKeysPortal(rentalObjectCode)
                    }}
                  >
                    <ExternalLink className="h-4 w-4" />
                  </Button>
                )
              },
            },
          ]
        : []),
    ],
    [keysUrl, openInKeysPortal]
  )

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Key className="h-5 w-5" />
            Nyckellån
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span>Hämtar nyckellån...</span>
          </div>
        </CardContent>
      </Card>
    )
  }

  // A failed refetch keeps the last loans on screen; the notice below says so
  if (isError && !data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Key className="h-5 w-5" />
            Nyckellån
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-center py-8">
            Kunde inte hämta nyckellån
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Key className="h-5 w-5" />
          Nyckellån
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isError && (
          <p className="mb-4 text-sm text-destructive">
            Kunde inte uppdatera nyckellånen. Visar senast hämtade lån.
          </p>
        )}
        {contactLookupFailed && (
          <p className="mb-4 text-sm text-destructive">
            Kunde inte hämta nyckellån på objekt utan kontrakt. Övriga lån visas
            nedan.
          </p>
        )}
        {failedCodes.length > 0 && (
          <p className="mb-4 text-sm text-destructive">
            Kunde inte hämta nyckellån för {failedCodes.join(', ')}. Övriga lån
            visas nedan.
          </p>
        )}
        <CollapsibleTable<TableRow>
          data={tableRows}
          columns={columns}
          keyExtractor={(row) =>
            row.kind === 'loan' ? row.loan.id : `lease-${row.lease.leaseId}`
          }
          expandedContentRenderer={(row) =>
            row.kind === 'loan' ? (
              <LoanKeysDetail loan={row.loan} />
            ) : (
              <p className="text-sm text-muted-foreground py-2">
                Inga nycklar eller nyckellån för detta hyresobjekt
              </p>
            )
          }
          expansionConfig={{
            allowMultiple: true,
            chevronPosition: 'start',
          }}
          isExpandable={() => true}
          mobileCardConfig={{
            summaryRenderer: (row) => {
              if (row.kind === 'no-loan') {
                return (
                  <div className="space-y-2 w-full">
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="text-sm font-medium">
                          {row.lease.rentalPropertyId}
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          {row.lease.type}
                        </div>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        Inga nyckellån
                      </span>
                    </div>
                    {keysUrl && (
                      <div className="flex justify-end">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e: React.MouseEvent) => {
                            e.stopPropagation()
                            openInKeysPortal(row.lease.rentalPropertyId)
                          }}
                        >
                          <ExternalLink className="h-4 w-4 mr-1" />
                          Öppna
                        </Button>
                      </div>
                    )}
                  </div>
                )
              }
              const { loan } = row
              const openCode = getLoanRowRentalObjects(loan, row.lease)[0]
              return (
                <div className="space-y-3 w-full">
                  <div className="flex justify-between items-start">
                    <div>
                      <div className="text-sm font-medium">
                        {row.lease?.type ?? formatLoanType(loan.loanType)}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {formatDateOrDash(loan.createdAt)}
                        {loan.pickedUpAt &&
                          ` · Upphämtat ${formatDateOrDash(loan.pickedUpAt)}`}
                      </div>
                    </div>
                    {getLoanRowStatusBadge(loan, row.lease)}
                  </div>
                  {(() => {
                    const rentalCodes = getLoanRowRentalObjects(loan, row.lease)
                    return rentalCodes.length > 0 ? (
                      <div className="text-xs text-muted-foreground">
                        {rentalCodes.join(', ')}
                      </div>
                    ) : null
                  })()}
                  <div className="flex justify-between items-center text-sm">
                    <span
                      className={
                        isUnreturnedLoanOnEndedLease(loan, row.lease)
                          ? 'text-red-700 font-medium'
                          : 'text-muted-foreground'
                      }
                    >
                      {formatLoanItemCount(loan, ' nycklar')}
                    </span>
                    {keysUrl && openCode && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e: React.MouseEvent) => {
                          e.stopPropagation()
                          openInKeysPortal(openCode)
                        }}
                      >
                        <ExternalLink className="h-4 w-4 mr-1" />
                        Öppna
                      </Button>
                    )}
                  </div>
                </div>
              )
            },
          }}
          emptyMessage="Inga nyckellån hittades"
        />
      </CardContent>
    </Card>
  )
}
