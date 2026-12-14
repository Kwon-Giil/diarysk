import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Download, KeyRound, LogOut, Settings, ShieldAlert, Trash2 } from "lucide-react";
import { authClient, signOut } from "@/lib/auth/client";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_HINT,
  validatePasswordPolicy,
} from "@/lib/auth/password-policy";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { deleteMyAccount, exportMyData } from "@/lib/pds";
import { getMyRecoveryKeyStatus, issueMyRecoveryKey } from "@/lib/recovery";

export function AccountPanel() {
  const user = useCurrentUser();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [pwErr, setPwErr] = useState("");
  const [pwPending, setPwPending] = useState(false);

  const [hasRecoveryKey, setHasRecoveryKey] = useState<boolean | null>(null);
  const [recoveryUpdatedAt, setRecoveryUpdatedAt] = useState<string | null>(null);
  const [issuedRecoveryKey, setIssuedRecoveryKey] = useState<string | null>(null);
  const [recoveryPending, setRecoveryPending] = useState(false);
  const [recoveryErr, setRecoveryErr] = useState("");
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;
    void getMyRecoveryKeyStatus()
      .then((res) => {
        if (cancelled) return;
        setHasRecoveryKey(res.hasKey);
        setRecoveryUpdatedAt(res.updatedAt);
      })
      .catch(() => {
        if (!cancelled) setHasRecoveryKey(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, user]);

  if (!user) return null;

  async function handleExport() {
    setExporting(true);
    try {
      const payload = await exportMyData();
      const blob = new Blob([payload.json], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `pds-diary-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }

  async function handleChangePassword(event: FormEvent) {
    event.preventDefault();
    setPwMsg("");
    setPwErr("");
    const policyError = validatePasswordPolicy(newPassword);
    if (policyError) {
      setPwErr(policyError);
      return;
    }
    setPwPending(true);
    try {
      const res = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (res.error) {
        setPwErr("현재 비밀번호가 올바르지 않거나 변경할 수 없습니다.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setPwMsg("비밀번호가 변경되었고 이전 세션이 모두 무효화되었습니다.");
    } catch {
      setPwErr("비밀번호 변경 중 오류가 발생했습니다.");
    } finally {
      setPwPending(false);
    }
  }

  async function handleIssueRecoveryKey() {
    if (hasRecoveryKey) {
      const ok = window.confirm(
        "새 복구 키를 발급하면 기존 복구 키는 즉시 무효화됩니다. 계속하시겠습니까?",
      );
      if (!ok) return;
    }
    setRecoveryErr("");
    setRecoveryPending(true);
    try {
      const res = await issueMyRecoveryKey();
      setIssuedRecoveryKey(res.recoveryKey);
      setHasRecoveryKey(true);
      setRecoveryUpdatedAt(res.updatedAt);
    } catch {
      setRecoveryErr("복구 키를 발급하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setRecoveryPending(false);
    }
  }

  async function handleCopyRecoveryKey() {
    if (!issuedRecoveryKey) return;
    try {
      await navigator.clipboard.writeText(issuedRecoveryKey);
      setCopiedRecovery(true);
      setTimeout(() => setCopiedRecovery(false), 2000);
    } catch {
      // Clipboard API may be blocked; text remains selectable.
    }
  }

  async function handleDeleteAccount() {
    const ok = window.confirm(
      "계정을 삭제하면 저장된 모든 계획, 할 일, 실행 기록, 회고 데이터가 함께 영구 삭제되며 복구할 수 없습니다. 계속하시겠습니까?",
    );
    if (!ok) return;
    setDeleting(true);
    try {
      await deleteMyAccount({ data: { confirm: true } });
      try {
        await signOut("/");
      } catch {
        window.location.href = "/";
      }
    } catch {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-2 rounded border border-line bg-bg p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-ink">
            {user.displayName ?? "내 계정"}
          </p>
          <p className="truncate text-[11px] text-muted">{user.primaryEmail}</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          title="계정 설정"
          className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded border border-line bg-surface text-ink hover:bg-rail"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex gap-1.5">
        <button
          type="button"
          disabled={exporting}
          onClick={handleExport}
          className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded border border-line bg-surface px-2 py-1 text-xs text-ink hover:bg-rail disabled:opacity-60"
        >
          <Download className="h-3 w-3" />
          {exporting ? "내보내는 중" : "내보내기"}
        </button>
        <button
          type="button"
          disabled={signingOut}
          onClick={() => {
            setSigningOut(true);
            void signOut("/").catch(() => setSigningOut(false));
          }}
          className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded border border-line bg-surface px-2 py-1 text-xs text-ink hover:bg-rail disabled:opacity-60"
        >
          <LogOut className="h-3 w-3" />
          {signingOut ? "로그아웃 중" : "로그아웃"}
        </button>
      </div>

      {open ? (
        <div className="space-y-3 border-t border-line pt-2.5 text-xs">
          <div className="space-y-1.5">
            <p className="flex items-center gap-1 font-medium text-ink">
              <ShieldAlert className="h-3 w-3" />
              계정 복구 키
            </p>
            <p className="text-[11px] leading-relaxed text-muted">
              {hasRecoveryKey
                ? `복구 키 등록됨${recoveryUpdatedAt ? ` (${recoveryUpdatedAt.slice(0, 10)})` : ""}. 분실 대비를 위해 안전한 곳에 보관하세요.`
                : "아직 복구 키가 발급되지 않았습니다. 아이디·비밀번호 분실 시 복구할 수 있도록 발급해 두세요."}
            </p>
            {issuedRecoveryKey ? (
              <div className="space-y-1.5 rounded border border-line bg-surface p-2">
                <p className="select-all break-all font-mono text-[11px] font-semibold text-emerald-300">
                  {issuedRecoveryKey}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyRecoveryKey()}
                  className="flex h-6 w-full cursor-pointer items-center justify-center gap-1 rounded border border-line bg-bg px-2 text-[11px] text-ink hover:bg-rail"
                >
                  {copiedRecovery ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                  {copiedRecovery ? "복사됨" : "복구 키 복사"}
                </button>
              </div>
            ) : null}
            {recoveryErr ? <p className="text-[11px] text-red-300">{recoveryErr}</p> : null}
            <button
              type="button"
              disabled={recoveryPending}
              onClick={() => void handleIssueRecoveryKey()}
              className="h-7 w-full cursor-pointer rounded border border-line bg-surface px-2 text-xs font-medium text-ink hover:bg-rail disabled:opacity-60"
            >
              {recoveryPending
                ? "발급 중..."
                : hasRecoveryKey
                  ? "복구 키 재발급"
                  : "복구 키 발급"}
            </button>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-1.5 border-t border-line pt-2">
            <p className="flex items-center gap-1 font-medium text-ink">
              <KeyRound className="h-3 w-3" />
              비밀번호 변경
            </p>
            <input
              type="password"
              required
              placeholder="현재 비밀번호"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="h-8 w-full rounded border border-line bg-surface px-2 text-xs text-ink"
            />
            <input
              type="password"
              required
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
              placeholder={`새 비밀번호 (${PASSWORD_POLICY_HINT})`}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="h-8 w-full rounded border border-line bg-surface px-2 text-xs text-ink"
            />
            {pwErr ? <p className="text-[11px] text-red-300">{pwErr}</p> : null}
            {pwMsg ? <p className="text-[11px] text-emerald-300">{pwMsg}</p> : null}
            <button
              type="submit"
              disabled={pwPending}
              className="h-7 w-full cursor-pointer rounded bg-seal px-2 text-xs font-semibold text-seal-fg disabled:opacity-60"
            >
              {pwPending ? "변경 중..." : "비밀번호 변경"}
            </button>
          </form>

          <div className="space-y-1.5 border-t border-line pt-2">
            <p className="text-[11px] leading-relaxed text-muted">
              계정을 삭제하면 저장된 모든 계획·할 일·실행·회고 자료도 함께 영구 삭제됩니다.
            </p>
            <button
              type="button"
              disabled={deleting}
              onClick={handleDeleteAccount}
              className="flex h-7 w-full cursor-pointer items-center justify-center gap-1 rounded border border-red-800 bg-red-950/60 px-2 text-xs font-medium text-red-200 hover:bg-red-900/70 disabled:opacity-60"
            >
              <Trash2 className="h-3 w-3" />
              {deleting ? "삭제 중..." : "계정 삭제"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
