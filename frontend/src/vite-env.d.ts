/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Backend base URL. Leave empty to use the Vite dev proxy (/api -> localhost:5000). */
  readonly VITE_API_URL?: string;
}
