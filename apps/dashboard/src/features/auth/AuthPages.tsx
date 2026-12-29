import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { ApiError } from "../../lib/api";
import { Button } from "../../components/ui/Button";
import { Card, Input } from "../../components/ui/Input";
import { useAuth } from "./AuthContext";

function AuthFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#0B0E14] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center gap-3 justify-center">
          <div className="h-9 w-9 rounded-md bg-[#3B82F6]/15 border border-[#3B82F6]/40 flex items-center justify-center text-[#3B82F6] font-mono-code text-sm font-semibold">
            RD
          </div>
          <div>
            <p className="text-base font-semibold text-[#E6EDF7]">ReproDeck</p>
            <p className="text-[11px] text-[#64748B]">Browser Bug Investigation Platform</p>
          </div>
        </div>
        <Card className="p-6 space-y-5">
          <div>
            <h1 className="text-lg font-semibold text-[#E6EDF7]">{title}</h1>
            <p className="mt-1 text-xs text-[#94A3B8]">{subtitle}</p>
          </div>
          {children}
        </Card>
        <p className="flex items-center justify-center gap-1.5 text-[11px] text-[#64748B]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
          Sessions use HttpOnly, SameSite=Lax cookies with server-side revocation.
        </p>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame
      title="Sign in to ReproDeck"
      subtitle="Inspect captured sessions, diagnostics, and investigation timelines."
    >
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error ? (
          <p role="alert" className="text-xs text-[#FCA5A5]">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? "Signing in..." : "Sign in"}
        </Button>
      </form>
      <p className="text-xs text-[#94A3B8] text-center">
        Need an account?{" "}
        <Link to="/register" className="text-[#60A5FA] hover:underline">
          Create workspace account
        </Link>
      </p>
    </AuthFrame>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 10) {
      setError("Password must be at least 10 characters.");
      return;
    }
    setSubmitting(true);
    try {
      await register({ email, password, display_name: displayName });
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to create account.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthFrame
      title="Create your workspace"
      subtitle="A personal workspace is provisioned automatically on signup."
    >
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        <Input
          label="Display name"
          required
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="Minimum 10 characters."
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error ? (
          <p role="alert" className="text-xs text-[#FCA5A5]">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? "Creating account..." : "Create account"}
        </Button>
      </form>
      <p className="text-xs text-[#94A3B8] text-center">
        Already have an account?{" "}
        <Link to="/login" className="text-[#60A5FA] hover:underline">
          Sign in
        </Link>
      </p>
    </AuthFrame>
  );
}
