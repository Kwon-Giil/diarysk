import { createFileRoute } from "@tanstack/react-router";
import { AuthScreen } from "@/components/auth-screen";
import { DiaryApp } from "@/components/diary-app";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

function HomeGate() {
  const { user, isPending } = useCurrentUserState();

  if (isPending) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-bg text-sm text-muted">
        세션을 확인하는 중...
      </main>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  return <DiaryApp />;
}

export const Route = createFileRoute("/")({ component: HomeGate });
