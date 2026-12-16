import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Plus, Trash, Key, MagnifyingGlass, UserPlus, ShieldCheck, PencilSimple, EnvelopeSimple, ArrowCounterClockwise, UsersThree } from "@phosphor-icons/react";
import { toast } from "sonner";

const ROLE_LABEL = {
  admin: "Admin",
  viewer: "Viewer",
  keuangan: "Keuangan",
  pegawai: "Pegawai",
  kabid_sdm: "Kabid SDM",
  kabid_keuangan: "Kabid Keuangan",
};

const ROLE_COLOR = {
  admin: "border-[#047857] text-[#047857] bg-emerald-50/50",
  keuangan: "border-[#D97706] text-[#D97706] bg-amber-50/50",
  pegawai: "border-[#16A34A] text-[#16A34A] bg-green-50/50",
  kabid_sdm: "border-[#7C3AED] text-[#7C3AED] bg-purple-50/50",
  kabid_keuangan: "border-[#DB2777] text-[#DB2777] bg-pink-50/50",
  viewer: "border-slate-300 text-slate-500 bg-slate-50/50",
};

const INITIAL_NEW_USER = {
  name: "",
  email: "",
  password: "",
  role: "pegawai",
  employee_id: "",
  must_change_password: true,
  must_verify_email: false,
};

const INITIAL_BULK = {
  default_password: "",
  role: "pegawai",
  unit: "all",
  status_kepegawaian: "all",
  must_change_password: true,
  must_verify_email: true,
  include_resigned: false,
};

const PAGE_SIZE = 25;

const NATIVE_SELECT_CLS =
  "h-9 w-full rounded-sm border border-[#E4E4E7] bg-white px-2.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#047857]";

const UserRow = memo(function UserRow({
  u,
  isMe,
  readOnly,
  linkedEmp,
  pegawai,
  pegawaiByEmail,
  onChangeRole,
  onTogglePengelolaUpa,
  onVerifyEmail,
  onReset2fa,
  onOpenEdit,
  onOpenReset,
  onDelete,
}) {
  return (
    <div
      data-testid={`user-${u.email}`}
      className="p-4 flex items-center gap-4 flex-wrap hover:bg-slate-50/50 transition-colors"
    >
      <Avatar className="h-11 w-11 rounded-sm border border-slate-200">
        <AvatarImage src={u.picture} alt={u.name} />
        <AvatarFallback className="rounded-sm bg-emerald-50 text-[#047857] font-bold text-sm">
          {u.name?.slice(0, 2).toUpperCase() || "U"}
        </AvatarFallback>
      </Avatar>

      <div className="flex-1 min-w-[200px]">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-semibold text-slate-900">{u.name}</p>
          {isMe && (
            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-emerald-100 text-[#047857] font-medium">
              Anda
            </span>
          )}
          {u.email_verified ? (
            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-sky-50 text-sky-700 border border-sky-200 font-medium">
              Email Verified
            </span>
          ) : (
            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-amber-50 text-amber-700 border border-amber-200 font-medium">
              Unverified
            </span>
          )}
          {u.totp_enabled && (
            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-purple-50 text-purple-700 border border-purple-200 font-medium flex items-center gap-1">
              <ShieldCheck size={11} weight="bold" /> 2FA
            </span>
          )}
          {u.must_change_password && (
            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-orange-50 text-orange-700 border border-orange-200 font-medium">
              Wajib Ganti Sandi
            </span>
          )}
          {u.is_pengelola_upa && (
            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-purple-50 text-[#7C3AED] border border-purple-200 font-medium">
              Pengelola UPA
            </span>
          )}
        </div>
        <p className="text-xs font-mono text-slate-500">{u.email}</p>
        {u.employee_id && (
          <p className="text-[11px] font-mono text-emerald-700 mt-0.5 flex items-center gap-1">
            <span>↳ Pegawai:</span>
            <strong>{linkedEmp?.nama || "ID: " + u.employee_id}</strong>
            {linkedEmp?.nip && <span className="text-slate-400">({linkedEmp.nip})</span>}
          </p>
        )}
      </div>

      <Badge
        variant="outline"
        className={`rounded-sm text-[10px] font-mono uppercase tracking-wider px-2.5 py-0.5 ${ROLE_COLOR[u.role] || ROLE_COLOR.viewer}`}
      >
        {ROLE_LABEL[u.role] || u.role}
      </Badge>

      {!readOnly ? (
        <>
          {/* Role Selector */}
          <div className="w-40">
            <select
              aria-label={`Role ${u.name}`}
              data-testid={`role-select-${u.email}`}
              value={u.role}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "pegawai") {
                  const emp = pegawaiByEmail.get((u.email || "").trim().toLowerCase());
                  onChangeRole(u.user_id, v, emp?.id || u.employee_id || "");
                } else {
                  onChangeRole(u.user_id, v, u.employee_id || "");
                }
              }}
              className={NATIVE_SELECT_CLS}
            >
              <option value="admin">Admin</option>
              <option value="kabid_sdm">Kabid SDM</option>
              <option value="keuangan">Admin Keuangan</option>
              <option value="kabid_keuangan">Kabid Keuangan</option>
              <option value="pegawai">Pegawai</option>
              <option value="viewer">Viewer</option>
            </select>
          </div>

          {/* Link to Employee Selector */}
          <div className="w-56">
            {u.role !== "viewer" ? (
              <select
                aria-label={`Tautkan pegawai ${u.name}`}
                data-testid={`link-select-${u.email}`}
                value={u.employee_id || "none"}
                onChange={(e) => {
                  const v = e.target.value;
                  onChangeRole(u.user_id, u.role, v === "none" ? "" : v);
                }}
                className={NATIVE_SELECT_CLS}
              >
                <option value="none">-- Tanpa Tautan --</option>
                {pegawai.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama} ({p.nip || "-"})
                  </option>
                ))}
              </select>
            ) : (
              <div className="h-9 flex items-center px-3 text-xs text-slate-400 italic">
                Viewer (tanpa tautan)
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-1">
            {u.role !== "kabid_sdm" && (
              <Button
                variant={u.is_pengelola_upa ? "default" : "outline"}
                size="sm"
                onClick={() => onTogglePengelolaUpa(u)}
                title="Tunjuk / Cabut kewenangan Pengelola UPA"
                data-testid={`pengelola-upa-user-${u.email}`}
                className={
                  u.is_pengelola_upa
                    ? "h-8 text-[10px] font-mono rounded-sm bg-[#7C3AED] hover:bg-[#6D28D9] text-white"
                    : "h-8 text-[10px] font-mono rounded-sm"
                }
              >
                {u.is_pengelola_upa ? "Pengelola UPA ✓" : "+ Pengelola UPA"}
              </Button>
            )}
            {!u.email_verified && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onVerifyEmail(u)}
                title="Verifikasi Email Manual"
                data-testid={`verify-email-user-${u.email}`}
                className="h-9 w-9 text-amber-600 hover:text-[#047857] hover:bg-emerald-50 rounded-sm"
              >
                <EnvelopeSimple size={16} weight="bold" />
              </Button>
            )}

            {u.totp_enabled && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onReset2fa(u)}
                title="Reset 2FA Authenticator"
                data-testid={`reset-2fa-user-${u.email}`}
                className="h-9 w-9 text-purple-600 hover:text-red-600 hover:bg-red-50 rounded-sm"
              >
                <ArrowCounterClockwise size={16} weight="bold" />
              </Button>
            )}

            <Button
              variant="ghost"
              size="icon"
              onClick={() => onOpenEdit(u)}
              title="Ubah Nama & Email (Username)"
              data-testid={`edit-user-${u.email}`}
              className="h-9 w-9 text-slate-500 hover:text-[#047857] hover:bg-emerald-50 rounded-sm"
            >
              <PencilSimple size={16} weight="bold" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => onOpenReset(u)}
              title="Ganti / Reset Kata Sandi"
              className="h-9 w-9 text-slate-500 hover:text-[#047857] hover:bg-emerald-50 rounded-sm"
            >
              <Key size={16} weight="bold" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              disabled={isMe}
              onClick={() => onDelete(u)}
              title={isMe ? "Tidak dapat menghapus akun sendiri" : "Hapus Pengguna"}
              className="h-9 w-9 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 rounded-sm disabled:opacity-30"
            >
              <Trash size={16} weight="bold" />
            </Button>
          </div>
        </>
      ) : (
        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 px-2">
          Hanya Baca
        </span>
      )}
    </div>
  );
});

function CreateUserDialog({ open, onOpenChange, pegawai, pegawaiByEmail, onCreated }) {
  const [form, setForm] = useState(INITIAL_NEW_USER);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setForm(INITIAL_NEW_USER);
  }, [open]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return toast.error("Nama lengkap wajib diisi");
    if (!form.email.trim()) return toast.error("Email wajib diisi");
    if (!form.password || form.password.length < 6) return toast.error("Kata sandi minimal 6 karakter");

    setBusy(true);
    try {
      await api.post("/users", form);
      toast.success(`Pengguna ${form.name} berhasil ditambahkan`);
      onOpenChange(false);
      onCreated();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menambahkan pengguna");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            <UserPlus size={20} weight="bold" className="text-[#047857]" />
            Tambah Pengguna Baru
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
              Nama Lengkap *
            </Label>
            <Input
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Contoh: Ahmad Fauzi, S.Pd."
              className="rounded-sm"
            />
          </div>

          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
              Email Pengguna *
            </Label>
            <Input
              required
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              placeholder="nama@tunas-harapan.sch.id"
              className="rounded-sm"
            />
          </div>

          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
              Kata Sandi Awal *
            </Label>
            <Input
              required
              type="password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              placeholder="Minimal 6 karakter"
              className="rounded-sm"
            />
            <p className="text-[11px] text-slate-500 mt-1">Pengguna dapat login dengan email dan kata sandi ini.</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                Role Akses
              </Label>
              <select
                value={form.role}
                onChange={(e) => {
                  const v = e.target.value;
                  setForm((f) => {
                    const emp = v === "pegawai" ? pegawaiByEmail.get((f.email || "").trim().toLowerCase()) : null;
                    return { ...f, role: v, employee_id: emp?.id || f.employee_id };
                  });
                }}
                className={`${NATIVE_SELECT_CLS} h-10 text-sm`}
              >
                <option value="admin">Admin</option>
                <option value="kabid_sdm">Kabid SDM</option>
                <option value="keuangan">Admin Keuangan</option>
                <option value="kabid_keuangan">Kabid Keuangan</option>
                <option value="pegawai">Pegawai</option>
                <option value="viewer">Viewer</option>
              </select>
            </div>

            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                Tautkan Pegawai
              </Label>
              <select
                value={form.employee_id || "none"}
                onChange={(e) => {
                  const v = e.target.value;
                  setForm((f) => ({ ...f, employee_id: v === "none" ? "" : v }));
                }}
                className={`${NATIVE_SELECT_CLS} h-10 text-sm`}
              >
                <option value="none">-- Tanpa Tautan --</option>
                {pegawai.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama} {p.nip ? `(${p.nip})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(form.must_change_password)}
                onChange={(e) => setForm((f) => ({ ...f, must_change_password: e.target.checked }))}
                className="h-4 w-4 rounded-sm border-slate-300 text-[#047857]"
              />
              Wajib ganti kata sandi saat login pertama kali
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(form.must_verify_email)}
                onChange={(e) => setForm((f) => ({ ...f, must_verify_email: e.target.checked }))}
                className="h-4 w-4 rounded-sm border-slate-300 text-[#047857]"
              />
              Wajib verifikasi email (OTP) saat login pertama kali
            </label>
          </div>

          <DialogFooter className="pt-4 border-t border-slate-100 flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="rounded-sm">
              Batal
            </Button>
            <Button
              type="submit"
              disabled={busy}
              className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
            >
              {busy ? "Menyimpan..." : "Simpan Pengguna"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditUserDialog({ open, onOpenChange, target, currentUserId, onSaved, onRefreshAuth }) {
  const [form, setForm] = useState({ name: "", email: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && target) {
      setForm({ name: target.name || "", email: target.email || "" });
    }
  }, [open, target]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!target) return;
    if (!form.name.trim()) return toast.error("Nama lengkap wajib diisi");
    if (!form.email.trim() || !form.email.includes("@")) return toast.error("Format email tidak valid");

    setBusy(true);
    try {
      await api.patch(`/users/${target.user_id}`, {
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
      });
      toast.success("Email & nama pengguna berhasil diperbarui");
      const editedSelf = target.user_id === currentUserId;
      onOpenChange(false);
      await onSaved();
      if (editedSelf) onRefreshAuth?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal memperbarui pengguna");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <PencilSimple size={18} weight="bold" className="text-[#047857]" />
            Ubah Email (Username) & Nama
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
              Nama Lengkap *
            </Label>
            <Input
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="rounded-sm"
            />
          </div>

          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
              Email / Username Login *
            </Label>
            <Input
              required
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              placeholder="nama@tunas-harapan.sch.id"
              className="rounded-sm font-mono"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Pengguna akan login menggunakan alamat email baru ini.
            </p>
          </div>

          <DialogFooter className="pt-3 border-t border-slate-100 flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="rounded-sm">
              Batal
            </Button>
            <Button
              type="submit"
              disabled={busy}
              className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
            >
              {busy ? "Menyimpan..." : "Simpan Perubahan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ open, onOpenChange, target }) {
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setNewPassword("");
  }, [open, target]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 6) {
      return toast.error("Kata sandi baru minimal 6 karakter");
    }
    setBusy(true);
    try {
      await api.patch(`/users/${target.user_id}/password`, { password: newPassword });
      toast.success(`Kata sandi untuk ${target.name} berhasil diubah`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal mereset kata sandi");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <Key size={18} weight="bold" className="text-[#047857]" />
            Ubah Kata Sandi
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          <div>
            <p className="text-xs text-slate-600 mb-2">
              Atur kata sandi baru untuk <strong>{target?.name}</strong> ({target?.email}):
            </p>
            <Input
              required
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Kata sandi baru (min 6 karakter)"
              className="rounded-sm"
            />
          </div>

          <DialogFooter className="pt-3 border-t border-slate-100 flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="rounded-sm">
              Batal
            </Button>
            <Button
              type="submit"
              disabled={busy}
              className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
            >
              {busy ? "Menyimpan..." : "Perbarui Kata Sandi"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BulkUsersDialog({ open, onOpenChange, users, pegawai, smtpConfigured, onCreated }) {
  const [form, setForm] = useState(INITIAL_BULK);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (open) {
      setForm(INITIAL_BULK);
      setResult(null);
    }
  }, [open]);

  const { unitsList, statusList, bulkReady, bulkMissingEmail, bulkAlreadyExists } = useMemo(() => {
    if (!open) {
      return { unitsList: [], statusList: [], bulkReady: [], bulkMissingEmail: [], bulkAlreadyExists: 0 };
    }
    const uList = Array.from(new Set(pegawai.map((p) => p.unit).filter(Boolean))).sort();
    const sList = Array.from(new Set(pegawai.map((p) => p.status_kepegawaian).filter(Boolean))).sort();
    const usedEmailSet = new Set(users.map((u) => (u.email || "").trim().toLowerCase()).filter(Boolean));
    const linkedEmpSet = new Set(users.map((u) => u.employee_id).filter(Boolean));
    const candidates = pegawai.filter((p) => {
      if (!form.include_resigned && p.status_aktif === "resign") return false;
      if (form.unit !== "all" && p.unit !== form.unit) return false;
      if (form.status_kepegawaian !== "all" && p.status_kepegawaian !== form.status_kepegawaian) return false;
      return true;
    });
    const ready = candidates.filter((p) => {
      const em = (p.email || "").trim().toLowerCase();
      return em.includes("@") && !em.includes(" ") && !linkedEmpSet.has(p.id) && !usedEmailSet.has(em);
    });
    const missing = candidates.filter((p) => {
      const em = (p.email || "").trim().toLowerCase();
      return (!em || !em.includes("@") || em.includes(" ")) && !linkedEmpSet.has(p.id);
    });
    return {
      unitsList: uList,
      statusList: sList,
      bulkReady: ready,
      bulkMissingEmail: missing,
      bulkAlreadyExists: candidates.length - ready.length - missing.length,
    };
  }, [open, pegawai, users, form]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.default_password || form.default_password.trim().length < 6) {
      return toast.error("Kata sandi standar minimal 6 karakter");
    }
    setBusy(true);
    setResult(null);
    try {
      const { data } = await api.post("/users/bulk-employees", {
        ...form,
        unit: form.unit === "all" ? "" : form.unit,
        status_kepegawaian: form.status_kepegawaian === "all" ? "" : form.status_kepegawaian,
      });
      setResult(data);
      toast.success(`${data.created} akun pegawai berhasil dibuat`);
      await onCreated();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal membuat akun pegawai massal");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            <UsersThree size={22} weight="bold" className="text-[#047857]" />
            Buat Akun Pegawai Massal (Bulk)
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-1">
          <p className="text-xs text-slate-600 leading-relaxed">
            Membuat akun login secara otomatis untuk semua pegawai yang memiliki alamat <strong>email di Data Kepegawaian</strong> dan belum memiliki akun pengguna.
          </p>

          {form.must_verify_email && !smtpConfigured && (
            <div className="p-3 rounded-sm border border-amber-300 bg-amber-50 text-xs text-amber-900">
              <strong>Perhatian:</strong> Server Email SMTP belum aktif. Aktifkan SMTP di <strong>Data Master → Institusi</strong> agar OTP verifikasi email saat login pertama dapat terkirim ke pegawai.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">Unit Kerja</Label>
              <select
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                className={NATIVE_SELECT_CLS}
              >
                <option value="all">Semua Unit</option>
                {unitsList.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">Status Pegawai</Label>
              <select
                value={form.status_kepegawaian}
                onChange={(e) => setForm((f) => ({ ...f, status_kepegawaian: e.target.value }))}
                className={NATIVE_SELECT_CLS}
              >
                <option value="all">Semua Status</option>
                {statusList.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">Role Awal</Label>
              <select
                value={form.role}
                onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                className={NATIVE_SELECT_CLS}
              >
                <option value="pegawai">Pegawai</option>
                <option value="admin">Admin</option>
                <option value="keuangan">Keuangan</option>
                <option value="kabid_keuangan">Kabid Keuangan</option>
                <option value="viewer">Viewer</option>
              </select>
            </div>
          </div>

          <div>
            <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
              Kata Sandi Standar Awal (Min. 6 Karakter) *
            </Label>
            <Input
              required
              minLength={6}
              value={form.default_password}
              onChange={(e) => setForm((f) => ({ ...f, default_password: e.target.value }))}
              placeholder="Mis. Hrms@2026 atau Th123456"
              className="rounded-sm font-mono"
              data-testid="bulk-default-password"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Semua akun baru memakai kata sandi standar ini untuk login perdana dengan email masing-masing.
            </p>
          </div>

          <div className="p-3 rounded-sm border border-[#E4E4E7] bg-slate-50 space-y-2.5">
            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.must_change_password}
                onChange={(e) => setForm((f) => ({ ...f, must_change_password: e.target.checked }))}
                className="mt-0.5 h-4 w-4 rounded-sm border-slate-300 text-[#047857]"
              />
              <span>
                <strong>Paksa ganti kata sandi saat login pertama kali</strong>
                <span className="block text-slate-500 mt-0.5">Pegawai wajib membuat password baru yang berbeda sebelum bisa masuk dashboard.</span>
              </span>
            </label>
            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.must_verify_email}
                onChange={(e) => setForm((f) => ({ ...f, must_verify_email: e.target.checked }))}
                className="mt-0.5 h-4 w-4 rounded-sm border-slate-300 text-[#047857]"
              />
              <span>
                <strong>Wajib verifikasi email (OTP) saat login pertama kali</strong>
                <span className="block text-slate-500 mt-0.5">Sistem mengirimkan kode OTP 6 digit ke email pegawai saat login perdana.</span>
              </span>
            </label>
          </div>

          <div className="p-3.5 rounded-sm border border-emerald-200 bg-emerald-50/60 text-xs space-y-1.5">
            <div className="flex flex-wrap gap-4 font-mono">
              <span className="text-[#047857]">Siap dibuat: <strong>{bulkReady.length}</strong> pegawai</span>
              <span className="text-slate-600">Sudah punya akun: <strong>{bulkAlreadyExists}</strong></span>
              <span className="text-amber-700">Tanpa email valid: <strong>{bulkMissingEmail.length}</strong></span>
            </div>
            {bulkMissingEmail.length > 0 && (
              <p className="text-[11px] text-amber-800">
                Belum ada email valid: {bulkMissingEmail.slice(0, 5).map((p) => p.nama).join(", ")}
                {bulkMissingEmail.length > 5 ? ` (+${bulkMissingEmail.length - 5} lainnya)` : ""}
              </p>
            )}
          </div>

          {result && (
            <div className="p-3 rounded-sm border border-emerald-300 bg-white text-xs space-y-1" data-testid="bulk-users-result">
              <p className="font-semibold text-[#047857]">
                Selesai: <strong>{result.created}</strong> akun baru dibuat, {result.skipped_existing} dilewati (sudah terdaftar), {result.skipped_no_email_count} tanpa email valid.
              </p>
            </div>
          )}

          <DialogFooter className="pt-3 border-t border-slate-100 flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="rounded-sm">
              Tutup
            </Button>
            <Button
              type="submit"
              disabled={busy || bulkReady.length === 0}
              className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
              data-testid="bulk-users-submit"
            >
              {busy ? "Memproses..." : `Buat ${bulkReady.length} Akun Pegawai`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function UsersPage() {
  const { user: currentUser, refresh: refreshAuth } = useAuth();
  const isViewer = currentUser?.role === "viewer";
  const [users, setUsers] = useState([]);
  const [pegawai, setPegawai] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [showAll, setShowAll] = useState(false);

  const [openCreate, setOpenCreate] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [openReset, setOpenReset] = useState(false);
  const [resetTarget, setResetTarget] = useState(null);
  const [openBulk, setOpenBulk] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(true);

  const load = useCallback(async () => {
    try {
      const [{ data: u }, { data: e }, { data: st }] = await Promise.all([
        api.get("/users"),
        api.get("/users/employees-options"),
        api.get("/settings").catch(() => ({ data: { smtp_configured: true } })),
      ]);
      setUsers(Array.isArray(u) ? u : []);
      setPegawai(Array.isArray(e) ? e : []);
      setSmtpConfigured(Boolean(st?.smtp_configured));
    } catch {
      toast.error("Gagal memuat data pengguna");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const { pegawaiById, pegawaiByEmail } = useMemo(() => {
    const byId = new Map();
    const byEmail = new Map();
    for (const p of pegawai) {
      if (p.id) byId.set(p.id, p);
      const em = (p.email || "").trim().toLowerCase();
      if (em) byEmail.set(em, p);
    }
    return { pegawaiById: byId, pegawaiByEmail: byEmail };
  }, [pegawai]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const matchQuery = !q || (u.name || "").toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q);
      const matchRole = roleFilter === "all" || u.role === roleFilter;
      return matchQuery && matchRole;
    });
  }, [users, search, roleFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, roleFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleUsers = useMemo(() => {
    if (showAll) return filteredUsers;
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredUsers.slice(start, start + PAGE_SIZE);
  }, [filteredUsers, showAll, safePage]);

  const changeRole = useCallback(async (user_id, role, employee_id = "") => {
    try {
      await api.patch(`/users/${user_id}/role`, { role, employee_id });
      toast.success("Role & tautan berhasil diperbarui");
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal memperbarui role");
    }
  }, [load]);

  const handleDeleteUser = useCallback(async (u) => {
    if (u.user_id === currentUser?.user_id) {
      return toast.error("Anda tidak dapat menghapus akun Anda sendiri");
    }
    const ok = window.confirm(`Apakah Anda yakin ingin menghapus pengguna "${u.name}" (${u.email})? Tindakan ini tidak dapat dibatalkan.`);
    if (!ok) return;

    try {
      await api.delete(`/users/${u.user_id}`);
      toast.success(`Pengguna ${u.name} berhasil dihapus`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menghapus pengguna");
    }
  }, [currentUser?.user_id, load]);

  const handleReset2fa = useCallback(async (u) => {
    if (!window.confirm(`Reset Autentikasi 2FA untuk "${u.name}" (${u.email})?`)) return;
    try {
      await api.post(`/users/${u.user_id}/reset-2fa`);
      toast.success(`2FA untuk ${u.name} berhasil direset`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal mereset 2FA");
    }
  }, [load]);

  const togglePengelolaUpaUser = useCallback(async (u) => {
    try {
      const next = !u.is_pengelola_upa;
      await api.patch(`/upa/managers/${u.user_id}`, { is_pengelola_upa: next });
      toast.success(next ? `${u.name} ditunjuk sebagai Pengelola UPA` : `Akses Pengelola UPA untuk ${u.name} dicabut`);
      await load();
      if (u.user_id === currentUser?.user_id) refreshAuth?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal mengubah Pengelola UPA");
    }
  }, [currentUser?.user_id, load, refreshAuth]);

  const handleVerifyUserEmail = useCallback(async (u) => {
    try {
      await api.post(`/users/${u.user_id}/verify-email`);
      toast.success(`Email ${u.email} ditandai terverifikasi`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal memverifikasi email");
    }
  }, [load]);

  const handleOpenEdit = useCallback((u) => {
    setEditTarget(u);
    setOpenEdit(true);
  }, []);

  const handleOpenReset = useCallback((u) => {
    setResetTarget(u);
    setOpenReset(true);
  }, []);

  return (
    <div className="p-8 lg:p-12 max-w-[1280px]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <p className="text-xs font-mono tracking-[0.3em] uppercase text-[#047857] mb-2">/ 005 — Akses</p>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight">Kelola Pengguna</h1>
          <p className="text-slate-600 mt-2">
            Tambah pengguna baru, atur hak akses/role, tautkan ke data pegawai, atau hapus akun pengguna.
          </p>
        </div>
        {!isViewer && (
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpenBulk(true)}
              className="rounded-sm border-[#047857] text-[#047857] hover:bg-emerald-50 h-10 px-4"
              data-testid="bulk-users-btn"
            >
              <UsersThree size={16} weight="bold" className="mr-2" /> Buat Akun Pegawai (Bulk)
            </Button>
            <Button
              onClick={() => setOpenCreate(true)}
              className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white h-10 px-4"
              data-testid="add-user-btn"
            >
              <UserPlus size={16} weight="bold" className="mr-2" /> Tambah Pengguna
            </Button>
          </div>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row items-center gap-3 mb-6">
        <div className="relative flex-1 w-full">
          <MagnifyingGlass size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau email pengguna..."
            className="pl-9 h-10 rounded-sm border-[#E4E4E7]"
          />
        </div>
        <div className="w-full sm:w-48">
          <Select value={roleFilter} onValueChange={setRoleFilter}>
            <SelectTrigger className="h-10 rounded-sm">
              <SelectValue placeholder="Semua Role" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Role ({users.length})</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
              <SelectItem value="kabid_sdm">Kabid SDM</SelectItem>
              <SelectItem value="keuangan">Keuangan</SelectItem>
              <SelectItem value="kabid_keuangan">Kabid Keuangan</SelectItem>
              <SelectItem value="pegawai">Pegawai</SelectItem>
              <SelectItem value="viewer">Viewer</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* List Card */}
      <Card className="rounded-sm border border-[#E4E4E7] shadow-none bg-white divide-y divide-slate-100 overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-slate-400 font-mono text-xs">
            Memuat data pengguna...
          </div>
        ) : visibleUsers.length === 0 ? (
          <div className="py-12 text-center text-slate-400 font-mono text-xs">
            Tidak ada data pengguna yang cocok dengan pencarian.
          </div>
        ) : (
          visibleUsers.map((u) => (
            <UserRow
              key={u.user_id}
              u={u}
              isMe={u.user_id === currentUser?.user_id}
              readOnly={isViewer}
              linkedEmp={pegawaiById.get(u.employee_id)}
              pegawai={pegawai}
              pegawaiByEmail={pegawaiByEmail}
              onChangeRole={changeRole}
              onTogglePengelolaUpa={togglePengelolaUpaUser}
              onVerifyEmail={handleVerifyUserEmail}
              onReset2fa={handleReset2fa}
              onOpenEdit={handleOpenEdit}
              onOpenReset={handleOpenReset}
              onDelete={handleDeleteUser}
            />
          ))
        )}
      </Card>

      {/* Pagination Bar */}
      {filteredUsers.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-3 mt-4 text-xs font-mono text-slate-500">
          <span>
            Menampilkan {showAll ? filteredUsers.length : `${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(safePage * PAGE_SIZE, filteredUsers.length)}`} dari {filteredUsers.length} pengguna
          </span>
          <div className="flex items-center gap-2">
            {!showAll && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-sm h-8 text-xs"
                >
                  Sebelumnya
                </Button>
                <span>Hal {safePage} / {totalPages}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-sm h-8 text-xs"
                >
                  Berikutnya
                </Button>
              </>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowAll((s) => !s)}
              className="rounded-sm h-8 text-xs text-[#047857]"
            >
              {showAll ? `Batasi (${PAGE_SIZE}/hal)` : "Tampilkan Semua"}
            </Button>
          </div>
        </div>
      )}

      <CreateUserDialog
        open={openCreate}
        onOpenChange={setOpenCreate}
        pegawai={pegawai}
        pegawaiByEmail={pegawaiByEmail}
        onCreated={load}
      />

      <EditUserDialog
        open={openEdit}
        onOpenChange={setOpenEdit}
        target={editTarget}
        currentUserId={currentUser?.user_id}
        onSaved={load}
        onRefreshAuth={refreshAuth}
      />

      <ResetPasswordDialog
        open={openReset}
        onOpenChange={setOpenReset}
        target={resetTarget}
      />

      <BulkUsersDialog
        open={openBulk}
        onOpenChange={setOpenBulk}
        users={users}
        pegawai={pegawai}
        smtpConfigured={smtpConfigured}
        onCreated={load}
      />
    </div>
  );
}
