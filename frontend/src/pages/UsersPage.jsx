import { useEffect, useState } from "react";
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

export default function UsersPage() {
  const { user: currentUser, refresh: refreshAuth } = useAuth();
  const [users, setUsers] = useState([]);
  const [pegawai, setPegawai] = useState([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");

  // Dialog Tambah Pengguna
  const [openCreate, setOpenCreate] = useState(false);
  const [newUser, setNewUser] = useState(INITIAL_NEW_USER);
  const [busyCreate, setBusyCreate] = useState(false);

  // Dialog Edit Email / Nama Pengguna
  const [openEdit, setOpenEdit] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ name: "", email: "" });
  const [busyEdit, setBusyEdit] = useState(false);

  // Dialog Reset Password
  const [openReset, setOpenReset] = useState(false);
  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [busyReset, setBusyReset] = useState(false);

  // Dialog Buat Akun Pegawai Massal (Bulk)
  const [openBulk, setOpenBulk] = useState(false);
  const [bulkForm, setBulkForm] = useState(INITIAL_BULK);
  const [busyBulk, setBusyBulk] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [smtpConfigured, setSmtpConfigured] = useState(true);

  const load = async () => {
    try {
      const [{ data: u }, { data: e }, { data: st }] = await Promise.all([
        api.get("/users"),
        api.get("/employees"),
        api.get("/settings").catch(() => ({ data: { smtp_configured: true } })),
      ]);
      setUsers(u);
      setPegawai(e);
      setSmtpConfigured(Boolean(st?.smtp_configured));
    } catch {
      toast.error("Gagal memuat data pengguna");
    }
  };

  useEffect(() => {
    load();
  }, []);

  const changeRole = async (user_id, role, employee_id = "") => {
    try {
      await api.patch(`/users/${user_id}/role`, { role, employee_id });
      toast.success("Role & tautan berhasil diperbarui");
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Gagal memperbarui role");
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUser.name.trim()) return toast.error("Nama lengkap wajib diisi");
    if (!newUser.email.trim()) return toast.error("Email wajib diisi");
    if (!newUser.password || newUser.password.length < 6) return toast.error("Kata sandi minimal 6 karakter");

    setBusyCreate(true);
    try {
      await api.post("/users", newUser);
      toast.success(`Pengguna ${newUser.name} berhasil ditambahkan`);
      setNewUser(INITIAL_NEW_USER);
      setOpenCreate(false);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal menambahkan pengguna");
    } finally {
      setBusyCreate(false);
    }
  };

  const handleDeleteUser = async (u) => {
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
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 6) {
      return toast.error("Kata sandi baru minimal 6 karakter");
    }
    setBusyReset(true);
    try {
      await api.patch(`/users/${resetTarget.user_id}/password`, { password: newPassword });
      toast.success(`Kata sandi untuk ${resetTarget.name} berhasil diubah`);
      setOpenReset(false);
      setNewPassword("");
      setResetTarget(null);
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal mereset kata sandi");
    } finally {
      setBusyReset(false);
    }
  };

  const handleReset2fa = async (u) => {
    if (!window.confirm(`Reset Autentikasi 2FA untuk "${u.name}" (${u.email})?`)) return;
    try {
      await api.post(`/users/${u.user_id}/reset-2fa`);
      toast.success(`2FA untuk ${u.name} berhasil direset`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal mereset 2FA");
    }
  };

  const togglePengelolaUpaUser = async (u) => {
    try {
      const next = !u.is_pengelola_upa;
      await api.patch(`/upa/managers/${u.user_id}`, { is_pengelola_upa: next });
      toast.success(next ? `${u.name} ditunjuk sebagai Pengelola UPA` : `Akses Pengelola UPA untuk ${u.name} dicabut`);
      await load();
      if (u.user_id === currentUser?.user_id) refreshAuth?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal mengubah Pengelola UPA");
    }
  };

  const handleVerifyUserEmail = async (u) => {
    try {
      await api.post(`/users/${u.user_id}/verify-email`);
      toast.success(`Email ${u.email} ditandai terverifikasi`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal memverifikasi email");
    }
  };

  const handleEditUser = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    if (!editForm.name.trim()) return toast.error("Nama lengkap wajib diisi");
    if (!editForm.email.trim() || !editForm.email.includes("@")) return toast.error("Format email tidak valid");

    setBusyEdit(true);
    try {
      await api.patch(`/users/${editTarget.user_id}`, {
        name: editForm.name.trim(),
        email: editForm.email.trim().toLowerCase(),
      });
      toast.success("Email & nama pengguna berhasil diperbarui");
      const editedSelf = editTarget.user_id === currentUser?.user_id;
      setOpenEdit(false);
      setEditTarget(null);
      await load();
      if (editedSelf) refreshAuth?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal memperbarui pengguna");
    } finally {
      setBusyEdit(false);
    }
  };

  const handleBulkCreate = async (e) => {
    e.preventDefault();
    if (!bulkForm.default_password || bulkForm.default_password.trim().length < 6) {
      return toast.error("Kata sandi standar minimal 6 karakter");
    }
    setBusyBulk(true);
    setBulkResult(null);
    try {
      const { data } = await api.post("/users/bulk-employees", {
        ...bulkForm,
        unit: bulkForm.unit === "all" ? "" : bulkForm.unit,
        status_kepegawaian: bulkForm.status_kepegawaian === "all" ? "" : bulkForm.status_kepegawaian,
      });
      setBulkResult(data);
      toast.success(`${data.created} akun pegawai berhasil dibuat`);
      await load();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Gagal membuat akun pegawai massal");
    } finally {
      setBusyBulk(false);
    }
  };

  const unitsList = Array.from(new Set(pegawai.map((p) => p.unit).filter(Boolean))).sort();
  const statusList = Array.from(new Set(pegawai.map((p) => p.status_kepegawaian).filter(Boolean))).sort();
  const usedEmailSet = new Set(users.map((u) => (u.email || "").trim().toLowerCase()).filter(Boolean));
  const linkedEmpSet = new Set(users.map((u) => u.employee_id).filter(Boolean));
  const bulkCandidates = pegawai.filter((p) => {
    if (!bulkForm.include_resigned && p.status_aktif === "resign") return false;
    if (bulkForm.unit !== "all" && p.unit !== bulkForm.unit) return false;
    if (bulkForm.status_kepegawaian !== "all" && p.status_kepegawaian !== bulkForm.status_kepegawaian) return false;
    return true;
  });
  const bulkReady = bulkCandidates.filter((p) => {
    const em = (p.email || "").trim().toLowerCase();
    return em.includes("@") && !em.includes(" ") && !linkedEmpSet.has(p.id) && !usedEmailSet.has(em);
  });
  const bulkMissingEmail = bulkCandidates.filter((p) => {
    const em = (p.email || "").trim().toLowerCase();
    return (!em || !em.includes("@") || em.includes(" ")) && !linkedEmpSet.has(p.id);
  });
  const bulkAlreadyExists = bulkCandidates.length - bulkReady.length - bulkMissingEmail.length;

  const filteredUsers = users.filter((u) => {
    const q = search.toLowerCase();
    const matchQuery = (u.name || "").toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q);
    const matchRole = roleFilter === "all" || u.role === roleFilter;
    return matchQuery && matchRole;
  });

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
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setBulkForm(INITIAL_BULK);
              setBulkResult(null);
              setOpenBulk(true);
            }}
            className="rounded-sm border-[#047857] text-[#047857] hover:bg-emerald-50 h-10 px-4"
            data-testid="bulk-users-btn"
          >
            <UsersThree size={16} weight="bold" className="mr-2" /> Buat Akun Pegawai (Bulk)
          </Button>
          <Button
            onClick={() => {
              setNewUser(INITIAL_NEW_USER);
              setOpenCreate(true);
            }}
            className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white h-10 px-4"
            data-testid="add-user-btn"
          >
            <UserPlus size={16} weight="bold" className="mr-2" /> Tambah Pengguna
          </Button>
        </div>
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
        {filteredUsers.length === 0 ? (
          <div className="py-12 text-center text-slate-400 font-mono text-xs">
            Tidak ada data pengguna yang cocok dengan pencarian.
          </div>
        ) : (
          filteredUsers.map((u) => {
            const isMe = u.user_id === currentUser?.user_id;
            const linkedEmp = pegawai.find((p) => p.id === u.employee_id);

            return (
              <div
                key={u.user_id}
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
                  className={`rounded-sm text-[10px] font-mono uppercase tracking-wider px-2.5 py-0.5 ${ROLE_COLOR[u.role]}`}
                >
                  {ROLE_LABEL[u.role] || u.role}
                </Badge>

                {/* Role Selector */}
                <div className="w-40">
                  <Select
                    value={u.role}
                    onValueChange={(v) => {
                      if (v === "pegawai") {
                        const emp = pegawai.find((p) => p.email?.toLowerCase() === u.email?.toLowerCase());
                        changeRole(u.user_id, v, emp?.id || u.employee_id || "");
                      } else {
                        changeRole(u.user_id, v, u.employee_id || "");
                      }
                    }}
                  >
                    <SelectTrigger data-testid={`role-select-${u.email}`} className="rounded-sm h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="kabid_sdm">Kabid SDM</SelectItem>
                      <SelectItem value="keuangan">Admin Keuangan</SelectItem>
                      <SelectItem value="kabid_keuangan">Kabid Keuangan</SelectItem>
                      <SelectItem value="pegawai">Pegawai</SelectItem>
                      <SelectItem value="viewer">Viewer</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Link to Employee Selector */}
                <div className="w-56">
                  {u.role !== "viewer" ? (
                    <Select
                      value={u.employee_id || "none"}
                      onValueChange={(v) => changeRole(u.user_id, u.role, v === "none" ? "" : v)}
                    >
                      <SelectTrigger data-testid={`link-select-${u.email}`} className="rounded-sm h-9">
                        <SelectValue placeholder="Tautkan ke pegawai..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- Tanpa Tautan --</SelectItem>
                        {pegawai.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.nama} ({p.nip})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <div className="h-9 flex items-center px-3 text-xs text-slate-400 italic">
                      Viewer (tanpa tautan)
                    </div>
                  )}
                </div>

                {/* Action Buttons: Pengelola UPA, Edit Email/Name, Verify/2FA, Reset Password & Delete */}
                <div className="flex items-center gap-1">
                  {u.role !== "kabid_sdm" && (
                    <Button
                      variant={u.is_pengelola_upa ? "default" : "outline"}
                      size="sm"
                      onClick={() => togglePengelolaUpaUser(u)}
                      title="Tunjuk / Cabut kewenangan Pengelola UPA"
                      data-testid={`pengelola-upa-user-${u.email}`}
                      className={u.is_pengelola_upa ? "h-8 text-[10px] font-mono rounded-sm bg-[#7C3AED] hover:bg-[#6D28D9] text-white" : "h-8 text-[10px] font-mono rounded-sm"}
                    >
                      {u.is_pengelola_upa ? "Pengelola UPA ✓" : "+ Pengelola UPA"}
                    </Button>
                  )}
                  {!u.email_verified && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleVerifyUserEmail(u)}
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
                      onClick={() => handleReset2fa(u)}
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
                    onClick={() => {
                      setEditTarget(u);
                      setEditForm({ name: u.name || "", email: u.email || "" });
                      setOpenEdit(true);
                    }}
                    title="Ubah Nama & Email (Username)"
                    data-testid={`edit-user-${u.email}`}
                    className="h-9 w-9 text-slate-500 hover:text-[#047857] hover:bg-emerald-50 rounded-sm"
                  >
                    <PencilSimple size={16} weight="bold" />
                  </Button>

                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      setResetTarget(u);
                      setNewPassword("");
                      setOpenReset(true);
                    }}
                    title="Ganti / Reset Kata Sandi"
                    className="h-9 w-9 text-slate-500 hover:text-[#047857] hover:bg-emerald-50 rounded-sm"
                  >
                    <Key size={16} weight="bold" />
                  </Button>

                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={isMe}
                    onClick={() => handleDeleteUser(u)}
                    title={isMe ? "Tidak dapat menghapus akun sendiri" : "Hapus Pengguna"}
                    className="h-9 w-9 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 rounded-sm disabled:opacity-30"
                  >
                    <Trash size={16} weight="bold" />
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </Card>

      {/* Dialog Tambah Pengguna */}
      <Dialog open={openCreate} onOpenChange={setOpenCreate}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <UserPlus size={20} weight="bold" className="text-[#047857]" />
              Tambah Pengguna Baru
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCreateUser} className="space-y-4 py-2">
            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                Nama Lengkap *
              </Label>
              <Input
                required
                value={newUser.name}
                onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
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
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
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
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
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
                <Select
                  value={newUser.role}
                  onValueChange={(v) => {
                    const emp = v === "pegawai" ? pegawai.find((p) => p.email?.toLowerCase() === newUser.email?.toLowerCase()) : null;
                    setNewUser({ ...newUser, role: v, employee_id: emp?.id || newUser.employee_id });
                  }}
                >
                  <SelectTrigger className="rounded-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="kabid_sdm">Kabid SDM</SelectItem>
                    <SelectItem value="keuangan">Admin Keuangan</SelectItem>
                    <SelectItem value="kabid_keuangan">Kabid Keuangan</SelectItem>
                    <SelectItem value="pegawai">Pegawai</SelectItem>
                    <SelectItem value="viewer">Viewer</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                  Tautkan Pegawai
                </Label>
                <Select
                  value={newUser.employee_id || "none"}
                  onValueChange={(v) => setNewUser({ ...newUser, employee_id: v === "none" ? "" : v })}
                >
                  <SelectTrigger className="rounded-sm">
                    <SelectValue placeholder="Pilih Pegawai" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- Tanpa Tautan --</SelectItem>
                    {pegawai.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.nama}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(newUser.must_change_password)}
                  onChange={(e) => setNewUser({ ...newUser, must_change_password: e.target.checked })}
                  className="h-4 w-4 rounded-sm border-slate-300 text-[#047857]"
                />
                Wajib ganti kata sandi saat login pertama kali
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(newUser.must_verify_email)}
                  onChange={(e) => setNewUser({ ...newUser, must_verify_email: e.target.checked })}
                  className="h-4 w-4 rounded-sm border-slate-300 text-[#047857]"
                />
                Wajib verifikasi email (OTP) saat login pertama kali
              </label>
            </div>

            <DialogFooter className="pt-4 border-t border-slate-100 flex gap-2">
              <Button type="button" variant="outline" onClick={() => setOpenCreate(false)} className="rounded-sm">
                Batal
              </Button>
              <Button
                type="submit"
                disabled={busyCreate}
                className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
              >
                {busyCreate ? "Menyimpan..." : "Simpan Pengguna"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Edit Email / Nama Pengguna */}
      <Dialog open={openEdit} onOpenChange={setOpenEdit}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <PencilSimple size={18} weight="bold" className="text-[#047857]" />
              Ubah Email (Username) & Nama
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleEditUser} className="space-y-4 py-2">
            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                Nama Lengkap *
              </Label>
              <Input
                required
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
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
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                placeholder="nama@tunas-harapan.sch.id"
                className="rounded-sm font-mono"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Pengguna akan login menggunakan alamat email baru ini.
              </p>
            </div>

            <DialogFooter className="pt-3 border-t border-slate-100 flex gap-2">
              <Button type="button" variant="outline" onClick={() => setOpenEdit(false)} className="rounded-sm">
                Batal
              </Button>
              <Button
                type="submit"
                disabled={busyEdit}
                className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
              >
                {busyEdit ? "Menyimpan..." : "Simpan Perubahan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Reset Password */}
      <Dialog open={openReset} onOpenChange={setOpenReset}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Key size={18} weight="bold" className="text-[#047857]" />
              Ubah Kata Sandi
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleResetPassword} className="space-y-4 py-2">
            <div>
              <p className="text-xs text-slate-600 mb-2">
                Atur kata sandi baru untuk <strong>{resetTarget?.name}</strong> ({resetTarget?.email}):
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
              <Button type="button" variant="outline" onClick={() => setOpenReset(false)} className="rounded-sm">
                Batal
              </Button>
              <Button
                type="submit"
                disabled={busyReset}
                className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
              >
                {busyReset ? "Menyimpan..." : "Perbarui Kata Sandi"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Buat Akun Pegawai Massal (Bulk) */}
      <Dialog open={openBulk} onOpenChange={setOpenBulk}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <UsersThree size={22} weight="bold" className="text-[#047857]" />
              Buat Akun Pegawai Massal (Bulk)
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleBulkCreate} className="space-y-4 py-1">
            <p className="text-xs text-slate-600 leading-relaxed">
              Membuat akun login secara otomatis untuk semua pegawai yang memiliki alamat <strong>email di Data Kepegawaian</strong> dan belum memiliki akun pengguna.
            </p>

            {bulkForm.must_verify_email && !smtpConfigured && (
              <div className="p-3 rounded-sm border border-amber-300 bg-amber-50 text-xs text-amber-900">
                <strong>Perhatian:</strong> Server Email SMTP belum aktif. Aktifkan SMTP di <strong>Data Master → Institusi</strong> agar OTP verifikasi email saat login pertama dapat terkirim ke pegawai.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">Unit Kerja</Label>
                <Select value={bulkForm.unit} onValueChange={(v) => setBulkForm({ ...bulkForm, unit: v })}>
                  <SelectTrigger className="rounded-sm h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua Unit</SelectItem>
                    {unitsList.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">Status Pegawai</Label>
                <Select value={bulkForm.status_kepegawaian} onValueChange={(v) => setBulkForm({ ...bulkForm, status_kepegawaian: v })}>
                  <SelectTrigger className="rounded-sm h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua Status</SelectItem>
                    {statusList.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">Role Awal</Label>
                <Select value={bulkForm.role} onValueChange={(v) => setBulkForm({ ...bulkForm, role: v })}>
                  <SelectTrigger className="rounded-sm h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pegawai">Pegawai</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                    <SelectItem value="keuangan">Keuangan</SelectItem>
                    <SelectItem value="kabid_keuangan">Kabid Keuangan</SelectItem>
                    <SelectItem value="viewer">Viewer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <Label className="text-xs font-mono uppercase tracking-wider text-slate-600 block mb-1.5">
                Kata Sandi Standar Awal (Min. 6 Karakter) *
              </Label>
              <Input
                required
                minLength={6}
                value={bulkForm.default_password}
                onChange={(e) => setBulkForm({ ...bulkForm, default_password: e.target.value })}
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
                  checked={bulkForm.must_change_password}
                  onChange={(e) => setBulkForm({ ...bulkForm, must_change_password: e.target.checked })}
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
                  checked={bulkForm.must_verify_email}
                  onChange={(e) => setBulkForm({ ...bulkForm, must_verify_email: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded-sm border-slate-300 text-[#047857]"
                />
                <span>
                  <strong>Wajib verifikasi email (OTP) saat login pertama kali</strong>
                  <span className="block text-slate-500 mt-0.5">Sistem mengirimkan kode OTP 6 digit ke email pegawai saat login perdana.</span>
                </span>
              </label>
            </div>

            {/* Live Preview Summary */}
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

            {bulkResult && (
              <div className="p-3 rounded-sm border border-emerald-300 bg-white text-xs space-y-1" data-testid="bulk-users-result">
                <p className="font-semibold text-[#047857]">
                  Selesai: <strong>{bulkResult.created}</strong> akun baru dibuat, {bulkResult.skipped_existing} dilewati (sudah terdaftar), {bulkResult.skipped_no_email_count} tanpa email valid.
                </p>
              </div>
            )}

            <DialogFooter className="pt-3 border-t border-slate-100 flex gap-2">
              <Button type="button" variant="outline" onClick={() => setOpenBulk(false)} className="rounded-sm">
                Tutup
              </Button>
              <Button
                type="submit"
                disabled={busyBulk || bulkReady.length === 0}
                className="rounded-sm bg-[#047857] hover:bg-[#065F46] text-white"
                data-testid="bulk-users-submit"
              >
                {busyBulk ? "Memproses..." : `Buat ${bulkReady.length} Akun Pegawai`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
