import { Navigate, Route, Routes } from "react-router-dom";
import { useSession } from "./components/common";
import { AppLayout } from "./layout/AppLayout";
import { AuditPage } from "./pages/AuditPage";
import { ConnectionPage } from "./pages/ConnectionPage";
import { LoginPage } from "./pages/LoginPage";
import { MemberMemoryPage } from "./pages/MemberMemoryPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PeoplePage } from "./pages/PeoplePage";
import { PersonalMemoryPage } from "./pages/PersonalMemoryPage";
import { TokensPage } from "./pages/TokensPage";
import { WorkspaceDetailPage } from "./pages/WorkspaceDetailPage";
import { WorkspacesPage } from "./pages/WorkspacesPage";
import { MemberLayout } from "./layout/MemberLayout";

export function App() {
  const session = useSession();
  if (!session) return <LoginPage />;
  if (session.user.kind === "member") return <MemberLayout session={session}><MemberMemoryPage /></MemberLayout>;
  return <AppLayout session={session}>
    <Routes>
      <Route path="/overview" element={<OverviewPage />} />
      {/* /personal 这个地址留着：个人模式下它是「记忆库」，团队模式下把人引到团队和成员记忆。 */}
      <Route path="/personal" element={<PersonalMemoryPage />} />
      <Route path="/people" element={<PeoplePage />} />
      <Route path="/workspaces" element={<WorkspacesPage />} />
      <Route path="/workspaces/:name" element={<WorkspaceDetailPage />} />
      <Route path="/tokens" element={<TokensPage />} />
      <Route path="/connection" element={<ConnectionPage />} />
      <Route path="/audit" element={<AuditPage />} />
      <Route path="*" element={<Navigate to="/overview" replace />} />
    </Routes>
  </AppLayout>;
}
