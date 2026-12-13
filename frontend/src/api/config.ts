// Cấu hình nguồn dữ liệu:
// - VITE_USE_MOCK=true  → dùng mock (localStorage), demo không cần BE
// - VITE_USE_MOCK=false → gọi BE thật (Thương, mặc định http://localhost:8000/api/v1)
// ML API của Chi (nhận diện) LUÔN dùng thật khi chạy - S3 chỉ fallback mockClassify
// khi model không hỗ trợ ký hiệu (V2 từ) hoặc AI service không khả dụng.
export const USE_MOCK =
  (import.meta.env.VITE_USE_MOCK ?? "false").toString().toLowerCase() ===
  "true";
export const PUBLIC_PREVIEW = import.meta.env.MODE === "study-public";

export const API_URL = (import.meta.env.VITE_API_URL ?? "/api/v1").replace(
  /\/+$/,
  "",
);

export const AI_URL = (import.meta.env.VITE_AI_URL ?? "/ml").replace(
  /\/+$/,
  "",
);

export const REQUEST_TIMEOUT_MS = 10_000;
export const AI_TIMEOUT_MS = 8_000;
