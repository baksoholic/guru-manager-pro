import axios from "axios";

// Di lingkungan dev lokal (port 3000), otomatis sambungkan ke backend FastAPI port 8000.
// Di lingkungan produksi/Docker (Nginx), gunakan relative path "/api".
export const BACKEND_URL =
  process.env.REACT_APP_BACKEND_URL ||
  (typeof window !== "undefined" && (window.location.port === "3000" || window.location.port === "3001")
    ? `${window.location.protocol}//${window.location.hostname}:8000`
    : "");

export const API = BACKEND_URL ? `${BACKEND_URL}/api` : "/api";

export const api = axios.create({
  baseURL: API,
  withCredentials: true,
});

export const fileUrl = (path) => `${API}/files/${path}`;
