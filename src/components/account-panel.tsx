import { useState, type FormEvent } from "react";
import { Download, KeyRound, LogOut, Settings, Trash2 } from "lucide-react";
import { authClient, signOut } from "@/lib/auth/client";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { deleteMyAccount, exportMyData } from "@/lib/pds";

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
    if (newPassword.length < 8) {
      setPwErr("새 비밀번호는 8자 이상이어야 합니다.");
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
          <form onSubmit={handleChangePassword} className="space-y-1.5">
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
              minLength={8}
              placeholder="새 비밀번호 (8자 이상)"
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
