// Chế độ debug cho nhóm nghiên cứu/dev: hiện chip chế độ, cấp phản hồi, độ tin cậy,
// nút Cài đặt/Collector... Người học (trẻ em) không thấy những thứ này.
// Bật: thêm ?debug=1 vào URL (nhớ trong localStorage). Tắt: ?debug=0.
const KEY = "hmi_debug";

export function isDebug(): boolean {
  if (typeof window === "undefined") return false;
  const q = new URLSearchParams(window.location.search).get("debug");
  if (q === "1") localStorage.setItem(KEY, "1");
  if (q === "0") localStorage.removeItem(KEY);
  return localStorage.getItem(KEY) === "1";
}
