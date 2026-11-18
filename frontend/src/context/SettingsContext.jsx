import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { api, BACKEND_URL } from "@/lib/api";

const SettingsContext = createContext(null);

const DEFAULT = {
  institution_name: "HRMS Institusi",
  institution_subtitle: "Guru & Pegawai",
  logo_path: "",
  brand_color: "#002FA7",
  custom_employee_fields: [],
};

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/settings");
      setSettings({ ...DEFAULT, ...data });
    } catch { /* not authenticated yet */ }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <SettingsContext.Provider value={{ settings, refresh: load, setSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

export const useSettings = () => useContext(SettingsContext) || { settings: DEFAULT, refresh: () => {} };

export const logoUrl = (path) => path ? `${BACKEND_URL}/api/files/${path}` : "";
