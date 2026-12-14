import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  KeyRound,
  Lock,
  MailSearch,
  ShieldCheck,
} from "lucide-react";
import { authClient } from "@/lib/auth/client";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_HINT,
  validatePasswordPolicy,
} from "@/lib/auth/password-policy";
import {
  findEmailWithRecoveryKey,
  issueMyRecoveryKey,
  resetPasswordWithRecoveryKey,
} from "@/lib/recovery";

export function AuthScreen() {
  const [mode, setMode] = useState<"signin" | "signup" | "recovery">("signin");
  const [recoveryTab, setRecoveryTab] = useState<"find-id" | "reset-pw">("find-id");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  // One-time recovery key display after signup or password reset
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const [issuedReason, setIssuedReason] = useState<"signup" | "reset">("signup");
  const [copied, setCopied] = useState(false);

  // Recovery inputs & results
  const [recoveryKeyInput, setRecoveryKeyInput] = useState("");
  const [resetEmailInput, setResetEmailInput] = useState("");
  const [newPasswordInput, setNewPasswordInput] = useState("");
  const [foundEmail, setFoundEmail] = useState<string | null>(null);

  async function handleCopyKey(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be blocked in some contexts; user can still select text.
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError("이메일과 비밀번호를 모두 입력해 주세요.");
      return;
    }
    if (mode === "signup") {
      const policyError = validatePasswordPolicy(password);
      if (policyError) {
        setError(policyError);
        return;
      }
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
      } else if (mode === "signup") {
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

        try {
          const issued = await issueMyRecoveryKey();
          setIssuedReason("signup");
          setIssuedKey(issued.recoveryKey);
        } catch {
          window.location.href = "/";
        }
      }
    } catch {
      setError("요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setPending(false);
    }
  }

  async function handleFindEmail(event: FormEvent) {
    event.preventDefault();
    setError("");
    setFoundEmail(null);
    if (!recoveryKeyInput.trim()) {
      setError("복구 키를 입력해 주세요.");
      return;
    }
    setPending(true);
    try {
      const res = await findEmailWithRecoveryKey({
        data: { recoveryKey: recoveryKeyInput.trim() },
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setFoundEmail(res.maskedEmail);
    } catch {
      setError("이메일을 조회하지 못했습니다. 복구 키 형식을 확인해 주세요.");
    } finally {
      setPending(false);
    }
  }

  async function handleResetPassword(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!resetEmailInput.trim() || !recoveryKeyInput.trim() || !newPasswordInput) {
      setError("이메일, 복구 키, 새 비밀번호를 모두 입력해 주세요.");
      return;
    }
    const policyError = validatePasswordPolicy(newPasswordInput);
    if (policyError) {
      setError(policyError);
      return;
    }
    setPending(true);
    try {
      const res = await resetPasswordWithRecoveryKey({
        data: {
          email: resetEmailInput.trim().toLowerCase(),
          recoveryKey: recoveryKeyInput.trim(),
          newPassword: newPasswordInput,
        },
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setIssuedReason("reset");
      setIssuedKey(res.newRecoveryKey);
      setNewPasswordInput("");
      setRecoveryKeyInput("");
    } catch {
      setError("비밀번호를 재설정하지 못했습니다. 입력 값을 확인해 주세요.");
    } finally {
      setPending(false);
    }
  }

  if (issuedKey) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-bg px-4 py-10 text-ink">
        <div className="w-full max-w-md rounded-lg border border-line bg-surface p-6 shadow-sm">
          <div className="mb-4 flex items-center gap-3 border-b border-line pb-4">
            <div className="grid h-10 w-10 place-items-center rounded-md border border-line bg-bg text-ink">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-muted">
                {issuedReason === "signup" ? "회원가입 완료" : "비밀번호 재설정 완료"}
              </p>
              <h1 className="text-lg font-semibold text-ink">계정 복구 키 보관</h1>
            </div>
          </div>

          <p className="mb-3 text-xs leading-relaxed text-muted">
            {issuedReason === "signup"
              ? "이메일(아이디)이나 비밀번호를 잊었을 때 계정을 복구할 수 있는 유일한 키입니다. 서버에는 암호화된 해시만 저장되므로 이 화면을 닫으면 다시 볼 수 없습니다."
              : "비밀번호가 변경되었고 기존 세션은 모두 로그아웃되었습니다. 보안을 위해 새 복구 키가 발급되었으니 안전한 곳에 보관해 주세요."}
          </p>

          <div className="mb-4 rounded-md border border-line bg-bg p-3">
            <p className="mb-1 text-[11px] font-medium text-muted">내 복구 키</p>
            <p className="select-all break-all font-mono text-sm font-semibold tracking-wider text-ink">
              {issuedKey}
            </p>
            <button
              type="button"
              onClick={() => void handleCopyKey(issuedKey)}
              className="mt-2.5 flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded border border-line bg-surface px-3 text-xs font-medium text-ink hover:bg-rail"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "복사됨" : "복구 키 복사하기"}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (issuedReason === "signup") {
                window.location.href = "/";
              } else {
                setIssuedKey(null);
                setMode("signin");
                setError("");
              }
            }}
            className="flex h-10 w-full cursor-pointer items-center justify-center rounded bg-seal px-4 text-sm font-semibold text-seal-fg transition-opacity hover:opacity-90"
          >
            {issuedReason === "signup" ? "복구 키를 저장했습니다 · 다이어리 시작" : "새 비밀번호로 로그인하기"}
          </button>
        </div>
      </main>
    );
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
            <h1 className="text-lg font-semibold text-ink">
              {mode === "recovery" ? "아이디·비밀번호 찾기" : "다이어리 로그인"}
            </h1>
          </div>
        </div>

        {mode !== "recovery" ? (
          <>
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
                  비밀번호 {mode === "signup" ? `(${PASSWORD_POLICY_HINT})` : ""}
                </span>
                <input
                  type="password"
                  required
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  minLength={mode === "signup" ? PASSWORD_MIN_LENGTH : 1}
                  maxLength={PASSWORD_MAX_LENGTH}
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

            <div className="mt-3 text-center">
              <button
                type="button"
                onClick={() => {
                  setMode("recovery");
                  setError("");
                  setFoundEmail(null);
                }}
                className="cursor-pointer text-xs text-muted underline-offset-4 hover:text-ink hover:underline"
              >
                아이디·비밀번호를 잊으셨나요?
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-1 rounded-md border border-line bg-bg p-1">
              <button
                type="button"
                onClick={() => {
                  setRecoveryTab("find-id");
                  setError("");
                  setFoundEmail(null);
                }}
                className={
                  "rounded px-3 py-1.5 text-xs font-medium transition-colors " +
                  (recoveryTab === "find-id"
                    ? "bg-surface text-ink shadow-xs"
                    : "text-muted hover:text-ink")
                }
              >
                이메일(아이디) 찾기
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecoveryTab("reset-pw");
                  setError("");
                  setFoundEmail(null);
                }}
                className={
                  "rounded px-3 py-1.5 text-xs font-medium transition-colors " +
                  (recoveryTab === "reset-pw"
                    ? "bg-surface text-ink shadow-xs"
                    : "text-muted hover:text-ink")
                }
              >
                비밀번호 재설정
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

            {recoveryTab === "find-id" ? (
              <form onSubmit={handleFindEmail} className="space-y-4">
                <p className="text-xs leading-relaxed text-muted">
                  가입 시 또는 계정 설정에서 발급받은 복구 키를 입력하면 등록된 이메일을 일부 마스킹하여 확인해 드립니다.
                </p>
                <label className="block">
                  <span className="text-xs font-medium text-muted">복구 키</span>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={recoveryKeyInput}
                    onChange={(e) => setRecoveryKeyInput(e.target.value)}
                    placeholder="PDS-XXXX-XXXX-XXXX-XXXX-XXXX"
                    className="mt-1 h-10 w-full rounded border border-line bg-bg px-3 font-mono text-sm text-ink outline-none focus:border-ink"
                  />
                </label>

                {foundEmail ? (
                  <div className="rounded border border-line bg-bg px-3 py-2.5 text-xs">
                    <p className="text-muted">등록된 이메일</p>
                    <p className="mt-1 font-mono text-sm font-semibold text-emerald-300">
                      {foundEmail}
                    </p>
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={pending}
                  className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded bg-seal px-4 text-sm font-semibold text-seal-fg transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
                >
                  <MailSearch className="h-4 w-4" />
                  {pending ? "조회 중..." : "이메일 확인하기"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetPassword} className="space-y-4">
                <p className="text-xs leading-relaxed text-muted">
                  이메일과 복구 키가 일치하면 새 비밀번호로 즉시 변경되며, 보안을 위해 이전 세션은 모두 만료됩니다.
                </p>
                <label className="block">
                  <span className="text-xs font-medium text-muted">이메일</span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    maxLength={120}
                    value={resetEmailInput}
                    onChange={(e) => setResetEmailInput(e.target.value)}
                    placeholder="name@example.com"
                    className="mt-1 h-10 w-full rounded border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-ink"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-muted">복구 키</span>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={recoveryKeyInput}
                    onChange={(e) => setRecoveryKeyInput(e.target.value)}
                    placeholder="PDS-XXXX-XXXX-XXXX-XXXX-XXXX"
                    className="mt-1 h-10 w-full rounded border border-line bg-bg px-3 font-mono text-sm text-ink outline-none focus:border-ink"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-muted">새 비밀번호 ({PASSWORD_POLICY_HINT})</span>
                  <input
                    type="password"
                    required
                    minLength={PASSWORD_MIN_LENGTH}
                    maxLength={PASSWORD_MAX_LENGTH}
                    autoComplete="new-password"
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1 h-10 w-full rounded border border-line bg-bg px-3 text-sm text-ink outline-none focus:border-ink"
                  />
                </label>

                <button
                  type="submit"
                  disabled={pending}
                  className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded bg-seal px-4 text-sm font-semibold text-seal-fg transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
                >
                  <KeyRound className="h-4 w-4" />
                  {pending ? "재설정 중..." : "비밀번호 재설정"}
                </button>
              </form>
            )}

            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setError("");
                  setFoundEmail(null);
                }}
                className="inline-flex cursor-pointer items-center gap-1 text-xs text-muted hover:text-ink"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                로그인 화면으로 돌아가기
              </button>
            </div>
          </>
        )}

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
