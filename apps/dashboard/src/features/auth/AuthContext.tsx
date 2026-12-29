import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { api, ApiError } from "../../lib/api";
import type { AuthMeResponse } from "../../types/api";
import { LoadingSkeleton } from "../../components/ui/States";

interface AuthContextValue {
  auth: AuthMeResponse | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: { email: string; password: string; display_name: string }) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthMeResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      setAuth(me);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuth(null);
      } else {
        setAuth(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const me = await api.login(email, password);
    setAuth(me);
  }, []);

  const register = useCallback(
    async (payload: { email: string; password: string; display_name: string }) => {
      const me = await api.register(payload);
      setAuth(me);
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setAuth(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ auth, loading, login, register, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider.");
  return ctx;
}

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { auth, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0E14] p-8 max-w-2xl mx-auto">
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  if (!auth) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}
