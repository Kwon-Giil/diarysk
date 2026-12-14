import { useState, type FormEvent } from "react";
import { BookOpen, Lock, ShieldCheck } from "lucide-react";
import { authClient } from "@/lib/auth/client";

export function AuthScreen() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError("이메일과 비밀번호를 모두 입력해 주세요.");
      return;
    }
    if (mode === "signup" && password.length < 8) {
      setError("비밀번호는 8자 이상이어야 합니다.");
      return;
    }

    setPending(true);
    try {
      if (mode === "signin") {
        const res = await authClient.signIn.email({
          email: trimmedEmail,
          password,
        });
        if (res.error) {
          const status = res.error.status;
          if (status === 429) {
            setError("로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.");
          } else {
            // T07-C99: Keep error message identical for wrong password and unknown email.
            setError("이메일 또는 비밀번호가 올바르지 않습니다.");
          }
          return;
        }
        window.location.href = "/";
      } else {
        const displayName = name.trim() || trimmedEmail.split("@")[0] || "사용자";
        const res = await authClient.signUp.email({
          email: trimmedEmail,
          password,
          name: displayName,
        });
        if (res.error) {
          const msg = (res.error.message ?? "").toLowerCase();
          if (res.error.status === 429) {
            setError("요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
          } else if (
            res.error.status === 422 ||
            msg.includes("exist") ||
            msg.includes("already") ||
            msg.includes("duplicate")
          ) {
            setError("이미 사용 중인 이메일입니다.");
          } else {
            setError("회원가입에 실패했습니다. 입력 값을 확인해 주세요.");
          }
          return;
        }
        window.location.href = "/";
      }
    } catch {
      setError("요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4 py-10 text-ink">
      <div className="w-full max-w-md rounded-lg border border-line bg-surface p-6 shadow-sm">
        <div className="mb-6 flex items-center gap-3 border-b border-line pb-4">
          <div className="grid h-10 w-10 place-items-center rounded-md border border-line bg-bg text-ink">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-muted">PLAN–DO–SEE</p>
            <h1 className="text-lg font-semibold text-ink">다이어리 로그인</h1>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-1 rounded-md border border-line bg-bg p-1">
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setError("");
            }}
            className={
              "rounded px-3 py-1.5 text-sm font-medium transition-colors " +
              (mode === "signin"
                ? "bg-surface text-ink shadow-xs"
                : "text-muted hover:text-ink")
            }
          >
            로그인
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError("");
            }}
            className={
              "rounded px-3 py-1.5 text-sm font-medium transition-colors " +
              (mode === "signup"
                ? "bg-surface text-ink shadow-xs"
                : "text-muted hover:text-ink")
            }
          >
            회원가입
          </button>
        </div>

        {error ? (
          <p
            role="alert"
            className="mb-4 rounded border border-line bg-warn px-3 py-2 text-sm text-ink"
          >
            {error}
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "signup" ? (
            <label className="block">
              <span className="text-xs font-medium text-muted">이름</span>
              <input
                type="text"
                autoComplete="name"
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="표시할 이름"
                className="mt-1 h-10 w-full rounded border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-ink"
              />
            </label>
          ) : null}

          <label className="block">
            <span className="text-xs font-medium text-muted">이메일</span>
            <input
              type="email"
              required
              autoComplete="email"
              maxLength={120}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="mt-1 h-10 w-full rounded border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-ink"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-muted">
              비밀번호 {mode === "signup" ? "(8자 이상)" : ""}
            </span>
            <input
              type="password"
              required
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              minLength={mode === "signup" ? 8 : 1}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1 h-10 w-full rounded border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-ink"
            />
          </label>

          <button
            type="submit"
            disabled={pending}
            className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded bg-seal px-4 text-sm font-semibold text-seal-fg transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            {pending
              ? "처리 중..."
              : mode === "signin"
                ? "로그인"
                : "계정 만들기"}
          </button>
        </form>

        <div className="mt-5 flex items-start gap-2 rounded border border-line bg-bg px-3 py-2.5 text-xs leading-relaxed text-muted">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ink" />
          <p>
            내 계획·할 일·회고 기록은 로그인한 본인 계정에서만 조회·수정할 수 있으며,
            다른 계정이나 비로그인 상태에서는 접근이 차단됩니다.
          </p>
        </div>
      </div>
    </main>
  );
}
