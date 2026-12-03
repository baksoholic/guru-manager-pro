import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { api, BACKEND_URL } from "@/lib/api";

const SettingsContext = createContext(null);

const DEFAULT = {
  institution_name: "HRMS YPI Tunas Harapan Ilahi",
  institution_subtitle: "Guru & Pegawai",
  login_headline: "Kelola data pegawai institusi Anda dengan presisi.",
  login_description: "Sistem informasi manajemen kepegawaian terintegrasi: data pribadi, presensi biometric, penilaian kinerja, dan penggajian.",
  logo_path: "",
  login_bg_path: "",
  brand_color: "#047857",
  custom_employee_fields: [],
};

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/settings");
      setSettings({ ...DEFAULT, ...data });
    } catch {
      // If not authenticated, fetch public settings (name, logo, bg, color)
      try {
        const { data: pubData } = await api.get("/settings/public");
        setSettings((prev) => ({ ...prev, ...pubData }));
      } catch {
        /* fallback to default */
      }
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (settings?.institution_name) {
      document.title = settings.institution_name;
    }
    const desc = document.querySelector('meta[name="description"]');
    if (desc && settings?.login_description) {
      desc.setAttribute("content", settings.login_description);
    }
  }, [settings?.institution_name, settings?.login_description]);

  return (
    <SettingsContext.Provider value={{ settings, refresh: load, setSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

export const useSettings = () => useContext(SettingsContext) || { settings: DEFAULT, refresh: () => {} };

export const logoUrl = (path) => (path ? `${BACKEND_URL}/api/files/${String(path).replace(/^\/+/, "")}` : "");
