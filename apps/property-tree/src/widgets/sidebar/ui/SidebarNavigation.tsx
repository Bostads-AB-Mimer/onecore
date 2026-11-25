import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@radix-ui/react-collapsible'
import {
  BookOpen,
  ChevronRight,
  ClipboardList,
  Contact,
  FileText,
  Gauge,
  Home,
  LayoutGrid,
  LayoutTemplate,
  ListOrdered,
  Receipt,
  Rows3,
  Send,
  Settings,
  ShieldCheck,
  ShieldX,
  Wallet,
} from 'lucide-react'

import {
  HOME_INSURANCE_READ_ROLE,
  OPEN_INVOICES_READ_ROLE,
  RequireRole,
} from '@/entities/user'

import { routes } from '@/shared/routes'
import { SidebarNavLink } from '@/shared/ui/layout'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/shared/ui/Sidebar'

import { useHierarchicalSelection } from '../hooks/useHierarchicalSelection'
import {
  CompanyExpansionProvider,
  useCompanyExpansion,
} from './CompanyExpansionContext'
import { CompanyList } from './CompanyList'

export function SidebarNavigation() {
  return (
    <CompanyExpansionProvider>
      <SidebarNavigationContent />
    </CompanyExpansionProvider>
  )
}

function SidebarNavigationContent() {
  const location = useLocation()
  const { selectionState } = useHierarchicalSelection()
  const { requestExpansion } = useCompanyExpansion()

  // Two independent state variables for managing collapsible sections
  const [isFastighetsdataExpanded, setIsFastighetsdataExpanded] =
    React.useState(true)
  const [isForetagExpanded, setIsForetagExpanded] = React.useState(false)

  const isPropertiesActive = location.pathname === routes.properties

  // Utskick group: open while on either of its pages, collapsible otherwise.
  const isOnUtskickPage =
    location.pathname === routes.dispatchCentre ||
    location.pathname === routes.messageTemplates
  const [isUtskickExpanded, setIsUtskickExpanded] =
    React.useState(isOnUtskickPage)
  React.useEffect(() => {
    if (isOnUtskickPage) setIsUtskickExpanded(true)
  }, [isOnUtskickPage])

  // Avtalsrader group (Hemförsäkringar nested): open while on either page, collapsible otherwise.
  const isOnHomeInsurancePage =
    location.pathname === routes.homeInsurances ||
    location.pathname === routes.homeInsuranceRentRows
  const [isHomeInsuranceExpanded, setIsHomeInsuranceExpanded] = React.useState(
    isOnHomeInsurancePage
  )
  React.useEffect(() => {
    if (isOnHomeInsurancePage) setIsHomeInsuranceExpanded(true)
  }, [isOnHomeInsurancePage])

  // Auto-expand logic
  const shouldAutoExpandFastighetsdata =
    selectionState.selectedOrganizationNumber !== null ||
    selectionState.selectedPropertyCode !== null

  // Auto-expand Fastighetsdata when hierarchy is selected
  React.useEffect(() => {
    if (shouldAutoExpandFastighetsdata) {
      setIsFastighetsdataExpanded(true)
    }
  }, [shouldAutoExpandFastighetsdata])

  // Auto-expand Företag when any entity in the hierarchy is selected
  React.useEffect(() => {
    if (selectionState.selectedOrganizationNumber !== null) {
      setIsForetagExpanded(true)
    }
  }, [selectionState.selectedOrganizationNumber])

  const handleFastighetsdataClick = () => {
    setIsFastighetsdataExpanded(true)
    setIsForetagExpanded(true)

    // Request expansion of company 001 (BOSTADS AB MIMER)
    requestExpansion('001')
  }

  return (
    <Sidebar>
      <SidebarContent className="gap-0">
        <SidebarNavLink to={routes.dashboard} icon={Home} label="Startsida" />

        {/* FASTIGHETSDATA - Parent collapsible section */}
        <Collapsible
          open={isFastighetsdataExpanded}
          onOpenChange={setIsFastighetsdataExpanded}
          className="group/collapsible"
        >
          <SidebarGroup>
            <SidebarMenu>
              <SidebarMenuItem>
                <CollapsibleTrigger asChild>
                  <SidebarMenuButton
                    asChild
                    isActive={isPropertiesActive}
                    tooltip="Fastighetsdata"
                  >
                    <Link
                      to={routes.properties}
                      onClick={handleFastighetsdataClick}
                    >
                      <LayoutGrid />
                      <span>Fastighetsdata</span>
                      <ChevronRight className="ml-auto transition-transform group-data-[state=open]/collapsible:rotate-90" />
                    </Link>
                  </SidebarMenuButton>
                </CollapsibleTrigger>

                <CollapsibleContent>
                  <SidebarGroupContent>
                    {/* FÖRETAG - Nested collapsible section */}
                    <Collapsible
                      open={isForetagExpanded}
                      onOpenChange={setIsForetagExpanded}
                      className="group/nested-collapsible ml-4"
                    >
                      <CollapsibleTrigger asChild>
                        <SidebarMenuButton>
                          <ChevronRight className="transition-transform group-data-[state=open]/nested-collapsible:rotate-90" />
                          <span>Företag</span>
                        </SidebarMenuButton>
                      </CollapsibleTrigger>

                      <CollapsibleContent>
                        <SidebarGroupContent>
                          <SidebarMenu>
                            <CompanyList />
                          </SidebarMenu>
                        </SidebarGroupContent>
                      </CollapsibleContent>
                    </Collapsible>
                  </SidebarGroupContent>
                </CollapsibleContent>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        </Collapsible>

        <SidebarNavLink to={routes.tenants} icon={Contact} label="Kunder" />
        <SidebarNavLink
          to={routes.rentalBlocks}
          icon={ShieldX}
          label="Spärrar"
        />
        <SidebarNavLink
          to={routes.leases}
          icon={FileText}
          label="Hyreskontrakt"
        />
        {/* AVTALSRADER - collapsible with Hemförsäkringar nested under it */}
        <RequireRole roles={[HOME_INSURANCE_READ_ROLE]}>
          <Collapsible
            open={isHomeInsuranceExpanded}
            onOpenChange={setIsHomeInsuranceExpanded}
            className="group/home-insurance-collapsible"
          >
            <SidebarGroup>
              <SidebarMenu>
                <SidebarMenuItem>
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton
                      asChild
                      isActive={
                        location.pathname === routes.homeInsuranceRentRows
                      }
                      tooltip="Avtalsrader"
                    >
                      <Link to={routes.homeInsuranceRentRows}>
                        <Rows3 />
                        <span>Avtalsrader</span>
                        <ChevronRight className="ml-auto transition-transform group-data-[state=open]/home-insurance-collapsible:rotate-90" />
                      </Link>
                    </SidebarMenuButton>
                  </CollapsibleTrigger>

                  <CollapsibleContent>
                    <SidebarGroupContent className="ml-4">
                      <SidebarMenu>
                        <SidebarMenuItem>
                          <SidebarMenuButton
                            asChild
                            isActive={
                              location.pathname === routes.homeInsurances
                            }
                            tooltip="Hemförsäkringar"
                          >
                            <Link to={routes.homeInsurances}>
                              <ShieldCheck />
                              <span>Hemförsäkringar</span>
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      </SidebarMenu>
                    </SidebarGroupContent>
                  </CollapsibleContent>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>
          </Collapsible>
        </RequireRole>
        {/* UTSKICK - collapsible with Mallar nested under it */}
        <Collapsible
          open={isUtskickExpanded}
          onOpenChange={setIsUtskickExpanded}
          className="group/utskick-collapsible"
        >
          <SidebarGroup>
            <SidebarMenu>
              <SidebarMenuItem>
                <CollapsibleTrigger asChild>
                  <SidebarMenuButton
                    asChild
                    isActive={location.pathname === routes.dispatchCentre}
                    tooltip="Utskick"
                  >
                    <Link to={routes.dispatchCentre}>
                      <Send />
                      <span>Utskick</span>
                      <ChevronRight className="ml-auto transition-transform group-data-[state=open]/utskick-collapsible:rotate-90" />
                    </Link>
                  </SidebarMenuButton>
                </CollapsibleTrigger>

                <CollapsibleContent>
                  <SidebarGroupContent className="ml-4">
                    <SidebarMenu>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          asChild
                          isActive={
                            location.pathname === routes.messageTemplates
                          }
                          tooltip="Mallar"
                        >
                          <Link to={routes.messageTemplates}>
                            <LayoutTemplate />
                            <span>Mallar</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    </SidebarMenu>
                  </SidebarGroupContent>
                </CollapsibleContent>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        </Collapsible>
        <SidebarNavLink
          to={routes.inspections}
          icon={ClipboardList}
          label="Besiktningar"
        />
        <SidebarNavLink to={routes.imd} icon={Gauge} label="IMD" />
        <SidebarNavLink
          to={routes.economy}
          icon={Receipt}
          label="Skapa ströfaktura"
        />
        <SidebarNavLink
          to={routes.miscellaneousInvoices}
          icon={ListOrdered}
          label="Ströfakturor"
        />
        <RequireRole roles={[OPEN_INVOICES_READ_ROLE]}>
          <SidebarNavLink
            to={routes.openInvoices}
            icon={Wallet}
            label="Restlista"
          />
        </RequireRole>
        <SidebarNavLink
          to={routes.components}
          icon={Settings}
          label="Administrera Komponenter"
        />
        <SidebarNavLink
          to={routes.guides}
          icon={BookOpen}
          label="Guider"
          matchPrefix
        />
        <SidebarNavLink
          to={routes.propertyAreas}
          icon={LayoutGrid}
          label="Förvaltningsområden"
        />
      </SidebarContent>
    </Sidebar>
  )
}
