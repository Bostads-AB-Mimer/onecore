import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'

import {
  formatContactSearchAddress,
  formatTenantName,
  getContactSearchRoles,
  useTenantSearch,
} from '@/entities/tenant'
import { CONTACTS_WRITE_ROLE, RequireRole } from '@/entities/user'

import { CreateContactDialog } from '@/features/tenants'

import { paths } from '@/shared/routes'
import { Badge } from '@/shared/ui/Badge'
import { Button } from '@/shared/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/Card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/shared/ui/Collapsible'
import { Input } from '@/shared/ui/Input'
import { ViewLayout } from '@/shared/ui/layout'
import { ResponsiveTable } from '@/shared/ui/ResponsiveTable'

export function TenantsPage() {
  const [isFiltersOpen, setIsFiltersOpen] = useState(false)
  const {
    searchQuery,
    setSearchQuery,
    searchResults,
    showSearchResults,
    isSearching,
    isSearchError,
  } = useTenantSearch()

  return (
    <ViewLayout>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold mb-2">Kunder</h1>
          <p className="text-muted-foreground">
            Sök och hitta hyresgäster och sökande
          </p>
        </div>
        <RequireRole roles={[CONTACTS_WRITE_ROLE]}>
          <CreateContactDialog />
        </RequireRole>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Sök i kundbasen</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4 mb-6">
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="relative flex-1">
                <Input
                  placeholder="Sök på personnummer eller kontaktkod..."
                  className="pl-4"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>

            <Collapsible
              open={isFiltersOpen}
              onOpenChange={setIsFiltersOpen}
              className="border rounded-lg bg-muted/30 opacity-60"
            >
              <div className="flex items-center justify-between px-4 py-3">
                <CollapsibleTrigger asChild>
                  <Button
                    variant="ghost"
                    className="flex-1 justify-between px-0 hover:bg-transparent"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium">Filter</span>
                      <Badge variant="secondary" className="h-5 min-w-5 px-1.5">
                        0
                      </Badge>
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${
                        isFiltersOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </Button>
                </CollapsibleTrigger>
              </div>
              <CollapsibleContent className="px-4 pb-4">
                <div className="text-sm text-muted-foreground italic">
                  Kommer snart
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>

          {showSearchResults ? (
            isSearching ? (
              <div className="text-center py-8 text-muted-foreground">
                Söker...
              </div>
            ) : isSearchError ? (
              <div className="text-center py-8 text-destructive">
                Sökningen misslyckades. Försök igen.
              </div>
            ) : searchResults.length > 0 ? (
              <ResponsiveTable
                data={searchResults}
                columns={[
                  {
                    key: 'name',
                    label: 'Namn',
                    render: (contact) => (
                      <span className="font-medium">
                        {/* Empty for a protected identity, shown as '-'. */}
                        {formatTenantName(contact)}
                      </span>
                    ),
                  },
                  {
                    key: 'contactCode',
                    label: 'Kontaktkod',
                    render: (contact) => contact.contactCode,
                    hideOnMobile: true,
                  },
                  {
                    key: 'address',
                    label: 'Adress',
                    render: (contact) =>
                      formatContactSearchAddress(contact.address),
                    hideOnMobile: true,
                  },
                  {
                    key: 'role',
                    label: 'Roll',
                    render: (contact) => getContactSearchRoles(contact),
                    hideOnMobile: true,
                  },
                  {
                    key: 'action',
                    label: 'Åtgärd',
                    render: (contact) => (
                      <Button asChild variant="link" size="sm">
                        <Link to={paths.tenant(contact.contactCode)}>
                          Visa detaljer
                        </Link>
                      </Button>
                    ),
                    className: 'text-right',
                  },
                ]}
                keyExtractor={(contact) => contact.contactCode}
                emptyMessage="Inga kunder hittades"
                mobileCardRenderer={(contact) => (
                  <div className="space-y-2 w-full">
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="font-medium">
                          {formatTenantName(contact)}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {contact.contactCode}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {formatContactSearchAddress(contact.address)}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {getContactSearchRoles(contact)}
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <Button asChild variant="link" size="sm">
                        <Link to={paths.tenant(contact.contactCode)}>
                          Visa detaljer
                        </Link>
                      </Button>
                    </div>
                  </div>
                )}
              />
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                Inga resultat hittades
              </div>
            )
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              Ange minst 3 tecken för att söka
            </div>
          )}
        </CardContent>
      </Card>
    </ViewLayout>
  )
}
