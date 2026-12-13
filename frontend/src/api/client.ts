// Điểm hoán đổi mock ↔ BE thật. Chọn bằng VITE_USE_MOCK (xem src/api/config.ts).
// Interface hai bên giống hệt nhau - pages không cần đổi gì khi chuyển mode.
import { PUBLIC_PREVIEW, USE_MOCK } from "./config";
import { ApiError, http } from "./http";
import { realApi } from "./real";
import { mockApi, mockClassify, resetMockDB } from "./mock";

export const api = PUBLIC_PREVIEW || USE_MOCK ? mockApi : realApi;
export { ApiError, mockClassify, resetMockDB, http };
