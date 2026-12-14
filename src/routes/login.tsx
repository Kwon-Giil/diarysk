import { createFileRoute, Navigate } from "@tanstack/react-router";
import { AuthScreen } from "@/components/auth-screen";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

function LoginRoute() {
  const { user, isPending } = useCurrentUserState();

  if (isPending) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-bg text-sm text-muted">
        세션을 확인하는 중...
      </main>
    );
  }

  if (user) {
    return <Navigate to="/" />;
  }

  return <AuthScreen />;
}

export const Route = createFileRoute("/login")({ component: LoginRoute });
