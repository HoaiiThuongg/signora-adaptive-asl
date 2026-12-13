// Lớp fetch dùng chung: timeout + chuẩn hoá lỗi theo bảng error_code thống nhất
// (API_ERD_Review_ChauAnh.md mục 3.6). BE hiện trả {"detail": "..."} chuẩn FastAPI -
// map sang error_code + thông báo tiếng Việt ở đây để pages chỉ bắt ApiError.
import { API_URL, REQUEST_TIMEOUT_MS } from "./config";

export class ApiError extends Error {
  error_code: string;
  status: number;
  constructor(error_code: string, message: string, status = 0) {
    super(message);
    this.error_code = error_code;
    this.status = status;
  }
}

function messageFromDetail(detail: unknown): string {
  // FastAPI 422: detail là mảng [{loc, msg, type}]; các mã khác thường là chuỗi
  if (Array.isArray(detail)) {
    const first = detail[0] as
      | { loc?: (string | number)[]; msg?: string }
      | undefined;
    const field = first?.loc?.filter((p) => p !== "body").join(".");
    return first?.msg
      ? `Dữ liệu gửi đi chưa hợp lệ${field ? ` (${field})` : ""}.`
      : "Dữ liệu gửi đi chưa hợp lệ.";
  }
  if (typeof detail === "string") return detail;
  return "Yêu cầu không hợp lệ.";
}

// Message tiếng Việt cho các error_code BE trả theo contract {error_code, message, details}
const VI_MESSAGES: Record<string, string> = {
  USER_ALREADY_EXISTS: "Hồ sơ đã tồn tại - hãy chọn tên trong danh sách.",
  USER_NOT_FOUND: "Không tìm thấy hồ sơ người học.",
  LESSON_NOT_FOUND: "Không tìm thấy bài học.",
  LESSON_ITEM_NOT_FOUND: "Không tìm thấy ký hiệu.",
  ATTEMPT_NOT_FOUND: "Không tìm thấy lượt luyện.",
  NOT_FOUND: "Không tìm thấy dữ liệu.",
  VALIDATION_ERROR: "Dữ liệu gửi đi chưa hợp lệ.",
  INTERNAL_ERROR: "Lỗi phía server - thử lại sau ít phút.",
};

// Map status/message của BE sang error_code - ưu tiên error_code BE trả theo contract,
// fallback suy luận từ status khi BE cũ chưa gửi error_code.
function toApiError(
  status: number,
  body: { detail?: unknown; error_code?: string; message?: string } | null,
): ApiError {
  const code = body?.error_code;
  if (code) {
    return new ApiError(
      code,
      body?.message || VI_MESSAGES[code] || "Có lỗi xảy ra.",
      status,
    );
  }
  const raw = messageFromDetail(body?.detail);
  const lower = raw.toLowerCase();
  if (status === 409)
    return new ApiError(
      "USER_ALREADY_EXISTS",
      "Hồ sơ đã tồn tại - hãy chọn tên trong danh sách.",
      status,
    );
  if (status === 404) {
    if (lower.includes("lesson item"))
      return new ApiError(
        "LESSON_ITEM_NOT_FOUND",
        "Không tìm thấy ký hiệu.",
        status,
      );
    if (lower.includes("lesson"))
      return new ApiError(
        "LESSON_NOT_FOUND",
        "Không tìm thấy bài học.",
        status,
      );
    if (lower.includes("attempt"))
      return new ApiError(
        "ATTEMPT_NOT_FOUND",
        "Không tìm thấy lượt luyện.",
        status,
      );
    if (lower.includes("user"))
      return new ApiError(
        "USER_NOT_FOUND",
        "Không tìm thấy hồ sơ người học.",
        status,
      );
    return new ApiError("NOT_FOUND", "Không tìm thấy dữ liệu.", status);
  }
  if (status === 422) return new ApiError("VALIDATION_ERROR", raw, status);
  if (status >= 500)
    return new ApiError(
      "INTERNAL_ERROR",
      "Lỗi phía server - thử lại sau ít phút.",
      status,
    );
  return new ApiError(
    "VALIDATION_ERROR",
    raw || "Yêu cầu không hợp lệ.",
    status,
  );
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
  baseUrl = API_URL,
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
  } catch (e) {
    clearTimeout(timer);
    const aborted = e instanceof DOMException && e.name === "AbortError";
    throw new ApiError(
      "NETWORK_ERROR",
      aborted
        ? "Server phản hồi quá chậm - thử lại."
        : `Không kết nối được server (${baseUrl}) - kiểm tra service đã chạy chưa.`,
    );
  }
  clearTimeout(timer);

  if (!res.ok) {
    let body: { detail?: unknown } | null = null;
    try {
      body = (await res.json()) as { detail?: unknown };
    } catch {
      /* body không phải JSON - bỏ qua */
    }
    throw toApiError(res.status, body);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const http = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown, headers?: Record<string, string>) =>
    request<T>(path, {
      method: "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: "PUT",
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
};
