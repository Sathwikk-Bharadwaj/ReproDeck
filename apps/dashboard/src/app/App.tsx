import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { ToastProvider } from "../components/ui/Toast";
import { AuthProvider, ProtectedRoute } from "../features/auth/AuthContext";
import { LoginPage, RegisterPage } from "../features/auth/AuthPages";
import { CapsuleDetailPage } from "../features/capsules/CapsuleDetailPage";
import { CapsulesPage } from "../features/capsules/CapsulesPage";
import { SharedCapsulePage } from "../features/capsules/SharedCapsulePage";
import { OverviewPage } from "../features/overview/OverviewPage";
import { ProjectDetailPage } from "../features/projects/ProjectDetailPage";
import { ProjectsPage } from "../features/projects/ProjectsPage";
import { SessionDetailPage } from "../features/sessions/SessionDetailPage";
import { SessionsPage } from "../features/sessions/SessionsPage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { ErrorBoundary } from "./ErrorBoundary";

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<OverviewPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
        <Route path="/sessions" element={<SessionsPage />} />
        <Route path="/sessions/:sessionId" element={<SessionDetailPage />} />
        <Route path="/capsules" element={<CapsulesPage />} />
        <Route path="/capsules/:capsuleId" element={<CapsuleDetailPage />} />
        <Route path="/shared/:token" element={<SharedCapsulePage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
