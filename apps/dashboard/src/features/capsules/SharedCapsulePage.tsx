import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError } from "../../lib/api";
import type { CapsuleDetailOut } from "../../types/api";
import { ErrorState, LoadingSkeleton } from "../../components/ui/States";
import { CapsuleDetailView } from "./CapsuleDetailPage";

export function SharedCapsulePage() {
  const { token = "" } = useParams();
  const [capsule, setCapsule] = useState<CapsuleDetailOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .openSharedCapsule(token)
      .then(setCapsule)
      .catch((err: unknown) => {
        setError(
          err instanceof ApiError
            ? err
            : new ApiError(0, "UNKNOWN", "Unable to open shared capsule.", null),
        );
      })
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) return <LoadingSkeleton rows={5} />;
  if (error || !capsule) {
    return (
      <ErrorState
        message={
          error?.message ?? "This share link is invalid, expired, revoked, or not accessible."
        }
        requestId={error?.requestId}
      />
    );
  }

  return <CapsuleDetailView initialCapsule={capsule} readOnlyShared />;
}
