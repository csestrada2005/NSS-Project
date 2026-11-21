import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { WorkspaceLayout } from './layouts/WorkspaceLayout';
import { StudioLayout } from './layouts/StudioLayout';
import { StudioEngine } from './pages/StudioEngine';
import DashboardPage from './pages/DashboardPage';
import ContactsPage from './pages/ContactsPage';
import ProjectsPage from './pages/ProjectsPage';
import FinancePage from './pages/FinancePage';
import SettingsPage from './pages/SettingsPage';
import LegacyDealsPage from './pages/DealsPage';
import DealsPage from './pages/deals/DealsPage';
import NotificationsPage from './pages/NotificationsPage';
import ClientProjectPage from './pages/ClientProjectPage';
import { Login } from './components/auth/Login';
import ForgeDashboard from './pages/ForgeDashboard';
import ProjectHubPage from './pages/ProjectHubPage';
import { PublicPreviewPage } from './pages/PublicPreviewPage';
import LeadsPage from './pages/leads/LeadsPage';
import TeamPage from './pages/team/TeamPage';
import TasksPage from './pages/tasks/TasksPage';
import MeetingsPage from './pages/meetings/MeetingsPage';
import GroupsPage from './pages/groups/GroupsPage';
import MyProjectsPage from './pages/developer/MyProjectsPage';
import ClientPortalPage from './pages/client/ClientPortalPage';
import ContentPage from './pages/content/ContentPage';
import FinanzasPage from './pages/finanzas/FinanzasPage';
import CreditsPage from './pages/credits/CreditsPage';
import OfficePage from './pages/office/OfficePage';
import AnalystPage from './pages/analyst/AnalystPage';
import AuditPage from './pages/audit/AuditPage';
import FoldersPage from './pages/folders/FoldersPage';
import RulesPage from './pages/developer/RulesPage';
import { WorkPing } from './components/WorkPing';
import RolesPage from './pages/team/RolesPage';
import ClientsPage from './pages/clients/ClientsPage';
import ProposalPage from './pages/deals/ProposalPage';
import PlansPage from './pages/plans/PlansPage';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { PhoneGate } from './components/studio/PhoneGate';
import { PrivacyPage, TermsPage } from './pages/legal/LegalPage';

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
