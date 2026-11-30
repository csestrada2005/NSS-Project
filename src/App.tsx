import { lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { WorkspaceLayout } from './layouts/WorkspaceLayout';
import { StudioLayout } from './layouts/StudioLayout';
import { Login } from './components/auth/Login';
import { WorkPing } from './components/WorkPing';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { PhoneGate } from './components/studio/PhoneGate';
import { PrivacyPage, TermsPage } from './pages/legal/LegalPage';

// Carga por partes (B2): cada pantalla baja sólo cuando se entra. El respaldo (PageLoading) vive en los layouts, dentro del <Outlet>.
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ContactsPage = lazy(() => import('./pages/ContactsPage'));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage'));
const FinancePage = lazy(() => import('./pages/FinancePage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const LegacyDealsPage = lazy(() => import('./pages/DealsPage'));
const DealsPage = lazy(() => import('./pages/deals/DealsPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const ClientProjectPage = lazy(() => import('./pages/ClientProjectPage'));
const ForgeDashboard = lazy(() => import('./pages/ForgeDashboard'));
const ProjectHubPage = lazy(() => import('./pages/ProjectHubPage'));
const LeadsPage = lazy(() => import('./pages/leads/LeadsPage'));
const TeamPage = lazy(() => import('./pages/team/TeamPage'));
const TasksPage = lazy(() => import('./pages/tasks/TasksPage'));
const MeetingsPage = lazy(() => import('./pages/meetings/MeetingsPage'));
const GroupsPage = lazy(() => import('./pages/groups/GroupsPage'));
const MyProjectsPage = lazy(() => import('./pages/developer/MyProjectsPage'));
const ClientPortalPage = lazy(() => import('./pages/client/ClientPortalPage'));
const ContentPage = lazy(() => import('./pages/content/ContentPage'));
const FinanzasPage = lazy(() => import('./pages/finanzas/FinanzasPage'));
const CreditsPage = lazy(() => import('./pages/credits/CreditsPage'));
const OfficePage = lazy(() => import('./pages/office/OfficePage'));
const AnalystPage = lazy(() => import('./pages/analyst/AnalystPage'));
const AuditPage = lazy(() => import('./pages/audit/AuditPage'));
const ErrorsPage = lazy(() => import('./pages/errors/ErrorsPage'));
const SitesPage = lazy(() => import('./pages/sites/SitesPage'));
const FoldersPage = lazy(() => import('./pages/folders/FoldersPage'));
const RulesPage = lazy(() => import('./pages/developer/RulesPage'));
const RolesPage = lazy(() => import('./pages/team/RolesPage'));
const ClientsPage = lazy(() => import('./pages/clients/ClientsPage'));
const ProposalPage = lazy(() => import('./pages/deals/ProposalPage'));
const PlansPage = lazy(() => import('./pages/plans/PlansPage'));
const StudioEngine = lazy(() => import('./pages/StudioEngine').then((m) => ({ default: m.StudioEngine })));
const ConnectClaudePage = lazy(() => import('./pages/ConnectClaudePage'));
const PublicPreviewPage = lazy(() => import('./pages/PublicPreviewPage').then((m) => ({ default: m.PublicPreviewPage })));

function App() {
  return (
    <BrowserRouter>
      <WorkPing />
      <Routes>
        {/* Public routes */}
        <Route path="login" element={<Login />} />
        <Route path="privacidad" element={<PrivacyPage />} />
        <Route path="terminos" element={<TermsPage />} />
        <Route path="preview/:projectId" element={<PublicPreviewPage />} />
        <Route path="conectar-claude" element={<ConnectClaudePage />} />

        {/* Business OS — wrapped in the sidebar + top-nav shell */}
        <Route element={<WorkspaceLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="contacts" element={<ContactsPage />} />
          <Route path="leads" element={<LeadsPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="meetings" element={<MeetingsPage />} />
          <Route path="groups" element={<GroupsPage />} />
          <Route path="my-projects" element={<MyProjectsPage />} />
          <Route path="portal" element={<ClientPortalPage />} />
          <Route path="content" element={<ContentPage />} />
          <Route path="finanzas" element={<FinanzasPage />} />
          <Route path="credits" element={<CreditsPage />} />
          <Route path="office" element={<OfficePage />} />
          <Route path="analyst" element={<AnalystPage />} />
          <Route path="audit" element={<AuditPage />} />
          <Route path="errors" element={<ErrorsPage />} />
          <Route path="sites" element={<SitesPage />} />
          <Route path="folders" element={<FoldersPage />} />
          <Route path="rules" element={<RulesPage />} />
          <Route path="team" element={<TeamPage />} />
          <Route path="roles" element={<RolesPage />} />
          <Route path="clients" element={<ClientsPage />} />
          <Route path="plans" element={<PlansPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="finance" element={<FinancePage />} />
          <Route path="approvals" element={<Navigate to="/roles" replace />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="ai-studio" element={<Navigate to="/forge" replace />} />
          <Route path="deals" element={<DealsPage />} />
          {/* Versión anterior: sólo para enviar al cliente y revisiones hasta que el bloque del cliente la reemplace. */}
          <Route path="deals/:dealId/proposal" element={<ProposalPage />} />
          <Route path="deals/legacy" element={<LegacyDealsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="proposals" element={<Navigate to="/" replace />} /> {/* el cliente ya no acepta propuestas en la app: pide cambios en Mi proyecto */}
          <Route path="project/:projectId/status" element={<ClientProjectPage />} />
        </Route>

        {/* AI Web-Builder Studio — full-screen, no business chrome */}
        <Route element={<StudioLayout />}>
          <Route path="forge" element={<ProtectedRoute forge><ForgeDashboard /></ProtectedRoute>} />
          <Route path="studio/:projectId" element={<ProtectedRoute forge><PhoneGate><StudioEngine /></PhoneGate></ProtectedRoute>} />
          <Route path="projects/:projectId/hub" element={<ProtectedRoute forge><ProjectHubPage /></ProtectedRoute>} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
