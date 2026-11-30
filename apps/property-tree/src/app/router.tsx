import { createBrowserRouter, type RouterProviderProps } from 'react-router-dom'

import BuildingView from '@/pages/BuildingPage'
import { CompanyPage } from '@/pages/CompanyPage'
import ComponentLibraryPage from '@/pages/ComponentLibraryPage'
import { DashboardPage } from '@/pages/DashboardPage'
import DispatchCentrePage from '@/pages/DispatchCentrePage'
import { EconomyPage } from '@/pages/EconomyPage'
import { FacilityPage } from '@/pages/FacilityPage'
import { GuideCategoryPage } from '@/pages/GuideCategoryPage'
import { GuideEditorPage } from '@/pages/GuideEditorPage'
import { GuidePage } from '@/pages/GuidePage'
import { GuidesPage } from '@/pages/GuidesPage'
import { ImdPage } from '@/pages/ImdPage'
import InspectionsView from '@/pages/InspectionsPage'
import LeaseRentRowsPage from '@/pages/LeaseRentRowsPage'
import LeasesPage from '@/pages/LeasesPage'
import { MaintenanceUnitPage } from '@/pages/MaintenanceUnitPage'
import { MessageTemplatesPage } from '@/pages/MessageTemplatesPage'
import { MiscellaneousInvoicesPage } from '@/pages/MiscellaneousInvoicesPage'
import { OpenInvoicesPage } from '@/pages/OpenInvoicesPage'
import { ParkingSpacePage } from '@/pages/ParkingSpacePage'
import { PropertyAreasPage } from '@/pages/PropertyAreasPage'
import { PropertyPage } from '@/pages/PropertyPage'
import { ReleaseNotesAdminPage } from '@/pages/ReleaseNotesAdminPage'
import { RentalBlocksPage } from '@/pages/RentalBlocksPage'
import { ResidencePage } from '@/pages/ResidencePage'
import { RoomPage } from '@/pages/RoomPage'
import { SearchPage } from '@/pages/SearchPage'
import { StaircasePage } from '@/pages/StaircasePage'
import { TenantPage } from '@/pages/TenantPage'
import { TenantsPage } from '@/pages/TenantsPage'

import { AuthCallback } from '@/features/auth'

import { routes } from '@/shared/routes'

import { AppLayout } from './layouts/AppLayout'
import { DashboardLayout } from './layouts/DashboardLayout'
import { ProtectedRoute } from './ProtectedRoute'
import { RedirectToRentRows } from './RedirectToRentRows'

export const router: RouterProviderProps['router'] = createBrowserRouter([
  {
    path: routes.callback,
    element: <AuthCallback />,
  },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <DashboardLayout />,
        children: [
          {
            path: routes.dashboard,
            element: <DashboardPage />,
            handle: { title: 'Startsida' },
          },
          {
            path: '/sv', // alias for dashboard
            element: <DashboardPage />,
            handle: { title: 'Startsida' },
          },
        ],
      },
      {
        element: <AppLayout />,
        children: [
          {
            path: routes.company,
            element: <CompanyPage />,
            handle: { title: 'Företag' },
          },
          {
            path: routes.properties,
            element: <SearchPage />,
            handle: { title: 'Fastigheter' },
          },
          {
            path: routes.property,
            element: <PropertyPage />,
            handle: { title: 'Fastighet' },
          },
          {
            path: routes.propertyAreas,
            element: <PropertyAreasPage />,
            handle: { title: 'Förvaltningsområden' },
          },
          {
            path: routes.building,
            element: <BuildingView />,
            handle: { title: 'Byggnad' },
          },
          {
            path: routes.components,
            element: <ComponentLibraryPage />,
            handle: { title: 'Komponenter' },
          },
          {
            path: routes.staircase,
            element: <StaircasePage />,
            handle: { title: 'Uppgång' },
          },
          {
            path: routes.residence,
            element: <ResidencePage />,
            handle: { title: 'Bostad' },
          },
          {
            path: routes.room,
            element: <RoomPage />,
            handle: { title: 'Rum' },
          },
          {
            path: routes.parkingSpace,
            element: <ParkingSpacePage />,
            handle: { title: 'Bilplats' },
          },
          {
            path: routes.maintenanceUnit,
            element: <MaintenanceUnitPage />,
            handle: { title: 'Underhållsenhet' },
          },
          {
            path: routes.facility,
            element: <FacilityPage />,
            handle: { title: 'Lokal' },
          },
          {
            path: routes.tenants,
            element: <TenantsPage />,
            handle: { title: 'Kunder' },
          },
          {
            path: routes.tenant,
            element: <TenantPage />,
            handle: { title: 'Kund' },
          },
          {
            path: routes.rentalBlocks,
            element: <RentalBlocksPage />,
            handle: { title: 'Spärrar' },
          },
          {
            path: routes.leases,
            element: <LeasesPage />,
            handle: { title: 'Hyreskontrakt' },
          },
          // Old addresses: Avtalsrader was once a subpage of the home
          // insurance list, which is gone. Kept so bookmarks still work.
          { path: '/hemforsakringar', element: <RedirectToRentRows /> },
          {
            path: '/hemforsakringar/avtalsrader',
            element: <RedirectToRentRows />,
          },
          {
            path: routes.dispatchCentre,
            element: <DispatchCentrePage />,
            handle: { title: 'Utskick' },
          },
          {
            path: routes.messageTemplates,
            element: <MessageTemplatesPage />,
            handle: { title: 'Mallar' },
          },
          {
            path: routes.rentRows,
            element: <LeaseRentRowsPage />,
            handle: { title: 'Avtalsrader' },
          },
          {
            path: 'economy',
            element: <EconomyPage />,
            handle: { title: 'Ekonomi' },
          },
          {
            path: routes.imd,
            element: <ImdPage />,
            handle: { title: 'IMD' },
          },
          {
            path: routes.miscellaneousInvoices,
            element: <MiscellaneousInvoicesPage />,
            handle: { title: 'Ströfakturor' },
          },
          {
            path: routes.openInvoices,
            element: <OpenInvoicesPage />,
            handle: { title: 'Restlista' },
          },
          {
            path: routes.releaseNotesAdmin,
            element: <ReleaseNotesAdminPage />,
            handle: { title: 'Hantera nyheter' },
          },
          {
            path: routes.inspections,
            element: <InspectionsView />,
            handle: { title: 'Besiktningar' },
          },
          {
            path: routes.guides,
            element: <GuidesPage />,
            handle: { title: 'Guider' },
          },
          {
            path: routes.guideNew,
            element: <GuideEditorPage />,
            handle: { title: 'Ny guide' },
          },
          {
            path: routes.guide,
            element: <GuidePage />,
            // The title is the guide's own, which only GuidePage knows.
            handle: { ownsDocumentTitle: true },
          },
          {
            path: routes.guideEdit,
            element: <GuideEditorPage />,
            handle: { title: 'Redigera guide' },
          },
          {
            // "kategori" is a reserved slug (RESERVED_SLUGS in @onecore/types),
            // so no guide route can shadow this one.
            path: routes.guideCategory,
            element: <GuideCategoryPage />,
            // The title is the category's name, which only the page knows.
            handle: { ownsDocumentTitle: true },
          },
        ],
      },
    ],
  },
])
