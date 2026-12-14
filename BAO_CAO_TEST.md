# Báo cáo kiểm thử Signora

**Ngày kiểm thử:** 14/12/2026
**Môi trường:** macOS (Darwin 25.6.0) · Node v24.15.0 · Python 3.11.18 (quản lý bằng `uv`) · Chrome headless (chụp ảnh màn hình)
**Commit:** `ba44d51` — Update README to remove pre-push instructions

---

## 1. Tóm tắt kết quả

| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| Frontend — unit tests (Vitest) | ✅ **PASS** | 7 file / 29 test, 238ms |
| Frontend — lint (oxlint) | ⚠️ **PASS, có cảnh báo** | 0 lỗi, 8 cảnh báo tại `StudyPractice.tsx` |
| Frontend — build (tsc + Vite) | ✅ **PASS** | 457ms; 1 chunk 1,26 MB vượt ngưỡng 500 kB |
| Frontend — routes & proxy API | ✅ **PASS** | 7/7 route trả 200; proxy `/api/v1` → backend OK |
| Backend — migrate + seed | ✅ **PASS** | 5 migration; V1: 26 chữ cái, V2: 6 từ, tổng 32 items |
| Backend — unit/integration test (unittest) | ✅ **PASS** | Luồng Fixed/Adaptive, resume, trùng attempt |
| Backend — smoke test API | ✅ **PASS** | Health, versions, users, lessons, attempts, errors, history, progress |
| AI — khởi động + health | ✅ **PASS** | Model ONNX sẵn trong repo, không cần tải thêm |
| AI — nhận diện & phản hồi | ✅ **PASS** | Khớp chính xác file phản hồi mẫu trong `integration/` |
| HCI — đánh giá giao diện (headless) | ⚠️ **PASS một phần** | Cần webcam thật để test luồng luyện tập; đã chụp 7 trang |

**Kết luận chung:** cả ba dịch vụ (Frontend, Backend, AI) cài đặt, khởi động và chạy đúng trên macOS. Toàn bộ test suite có sẵn đều xanh. Không phát hiện lỗi chặn (blocker).

---

## 2. Frontend

### 2.1. Unit tests (Vitest)

```
Test Files  7 passed (7)
     Tests  29 passed (29)
  Duration  238ms
```

Các file test: `captureTrigger`, `drawLiveWordOverlay`, `drawWordSkeleton`, `practiceCapture`, `studySets`, `reviewHistory`, `api/ai`. Tất cả pass.

### 2.2. Lint (oxlint)

0 lỗi. 8 cảnh báo, tập trung ở `src/components/StudyPractice.tsx`:

- 4 × `react(immutability)` — mutation props/ref trong render và sau render (`previousPose`).
- 1 × `react(purity)` — gọi `performance.now()` trong render.
- 1 × `react-hooks(exhaustive-deps)` — truy cập `ref.current` trong cleanup của effect.

Đây là cảnh báo chất lượng code, không gây lỗi runtime.

### 2.3. Build production

`tsc -b && vite build` — **thành công trong 457ms**, với 2 cảnh báo:

1. **Chunk `index-CHWDCr2b.js` = 1.257,77 kB (gzip 365 kB)** vượt ngưỡng 500 kB.
2. `INEFFECTIVE_DYNAMIC_IMPORT`: `src/lib/vision.ts` vừa được import động (StudyPractice, GamePage, PracticePage) vừa bị **import tĩnh** ở ComparePanel, Level3Guide, drawHand, drawLiveWordOverlay, drawWordSkeleton — nên code MediaPipe không tách được ra chunk riêng. Đây cũng là nguyên nhân chính của cảnh báo (1).

### 2.4. Routes và proxy

| Route | HTTP | Nội dung hiển thị |
|---|---|---|
| `/` | 200 | Trang chào mừng, 2 lựa chọn: "Trải nghiệm bình thường" / "Tham gia khảo sát" |
| `/trai-nghiem` | 200 | Trang học: 2 card bài học (Từ Động, Tĩnh), nav Trải nghiệm/Ôn tập/Trò chơi |
| `/hoc` | 200 | Redirect đúng về `/trai-nghiem?view=explore` |
| `/on-tap` | 200 | "Ôn lỗi hay gặp": chọn bộ ký hiệu, nút "Luyện tiếp" |
| `/game` | 200 | Trống trong headless (chờ camera — xem mục 5) |
| `/thu-nghiem` | 200 | Form nhập "Mã của bạn" → "Vào thử nghiệm" |
| `/admin` | 200 | Form đăng nhập điều phối |

Proxy API qua Vite: `GET /api/v1/versions` trả đúng 2 phiên bản → kết nối Frontend→Backend hoạt động.

---

## 3. Backend (FastAPI + SQLite)

### 3.1. Khởi tạo cơ sở dữ liệu

- `alembic upgrade head`: chạy đủ 5 migration (`create Signora tables` → `add users.email` → `Add participant access and study logs` → `Store study enrollment...` → `Store post-practice ratings by sign type`).
- `python -m app.seed`: tạo V1 "Bảng chữ cái (V1 - tĩnh)" 26 chữ A–Z, V2 "Từ giao tiếp (V2 - động)" 6 từ (HAVE, HAVE TO, PRETEND, THINK, WAIT, WILL) — tổng 32 LessonItems.

### 3.2. Test suite

`python -m unittest tests.test_study -v` — **OK (1 test, 0.677s)**.

`StudyFlowTest.test_fixed_adaptive_resume_and_duplicate_attempts` là test tích hợp tự dựng DB tạm (migrate + seed trong TemporaryDirectory), phủ: enroll → start → attempt → resume → skip → questionnaire → export CSV, kèm xử lý attempt trùng lặp.

### 3.3. Smoke test API (server thật, port 8002)

Tổng **45 paths** đăng ký trên OpenAPI. Các luồng đã gọi trực tiếp:

| Endpoint | Kết quả |
|---|---|
| `GET /health` | `{"status":"ok"}` |
| `GET /api/v1/versions` | 2 phiên bản (v1 tĩnh, v2 động) đúng seed |
| `POST /api/v1/users` (thiếu field) | ✅ Error envelope tiếng Việt chuẩn: `{error_code: VALIDATION_ERROR, message: "Dữ liệu gửi đi chưa hợp lệ (display_name).", details: [...]}` |
| `POST /api/v1/users` (đúng) | Tạo user id 1 |
| `GET /api/v1/versions/1/lessons` | 1 lesson "Bảng chữ cái A-Z" |
| `GET /api/v1/lessons/1` | Chi tiết + 26 items + media demo video (Cloudinary) |
| `POST /api/v1/attempts` (đúng) | Lưu attempt id 1 (score 0.98) |
| `POST /api/v1/attempts` (sai + errors) | Validation bắt đúng field `errors[].type`; lưu attempt id 2 |
| `GET /api/v1/users/1/signs/1/error-history` | Lỗi `handshape` được ghi nhận |
| `GET /api/v1/users/1/history` | Trả đủ feedback_mode, predicted_sign, errors[] |
| `GET /api/v1/users/1/progress` | `completed_lessons: 0, average_score: 0.98` |

**Cảnh báo:** `StarletteDeprecationWarning: HTTP_422_UNPROCESSABLE_ENTITY is deprecated` — do code backend dùng hằng số cũ của Starlette, cần đổi sang `HTTP_422_UNPROCESSABLE_CONTENT` khi nâng cấp.

**Lệch tài liệu:** `backend/README.md` mục "Công nghệ sử dụng" còn ghi Python 3.9.9 + SQL Server + PyODBC (phiên bản cũ), trong khi thực tế dev dùng SQLite + aiosqlite và chạy được không cần `.env` (mục "Dev nhanh" cuối README mới đúng).

---

## 4. Dịch vụ AI (FastAPI + ONNX)

### 4.1. Khởi động

- Cài từ `requirements.lock.txt` (Python 3.11.18) — không lỗi.
- Model có sẵn trong repo: `models/onnx_alphabet/asl_cnn_model.onnx`, `models/gesturesign/model.onnx`, `models/word_templates/` — **không cần chạy script tải model**.
- `GET /health`: `{"status":"ready","model_version":"onnx-alphabet-45ff2c0e2692+motion-v4","deployment_stage":"experimental"}`.
- 13 endpoints đăng ký trên OpenAPI.

### 4.2. Test chức năng bằng dữ liệu mẫu trong `integration/`

| Endpoint | Dữ liệu | Kết quả |
|---|---|---|
| `POST /api/v1/ai/predict/landmarks` | Mẫu chữ **A** | ✅ Nhận đúng A, score **0,9979**; top3 (A 0,9979 / T 0,0013 / S 0,0007) **khớp 100%** file `onnx_example_response.json`; xử lý 3,2ms |
| `POST /api/v1/ai/predict/word` | Replay **hello** | ✅ Nhận đúng hello, score **0,9294**; top3: hello / call (on phone) / loud |
| `POST /api/v1/ai/predict/attempt` | Chuỗi frame chữ **J** (động) | ✅ `matches_target: true, valid: true` |
| `POST /api/v1/ai/feedback` | Tay làm chữ **A**, target **D** | ✅ `status: has_errors`, nhận diện nhầm thành A → trả phản hồi adaptive **tiếng Việt** level 1: *"Gần được rồi! Hình bàn tay chưa giống mẫu... hình như bạn đang làm chữ A, chưa phải chữ D. Hãy duỗi thẳng ngón trỏ."* |
| `POST /api/v1/ai/errors/detect` | Mẫu chữ A | ✅ Chấm 3 thành phần: handshape 77,0 / orientation 53,0 / location 38,2 kèm deviations + z-score |
| `GET /api/v1/ai/jz/capture-guide?target_label=J` | — | ✅ Trả trang HTML hướng dẫn "Khung quay J/Z" |
| `GET /api/v1/ai/capabilities` | — | ✅ Đủ bảng chữ cái A–Z |

Nhận xét: chuỗi **nhận diện → chẩn đoán lỗi → phản hồi thích ứng tiếng Việt** hoạt động end-to-end đúng thiết kế.

**Điểm yếu:** AI không có test tự động (không có pytest/unittest). Thư mục `testing/` là script chạy tay, `integration/` là dữ liệu mẫu. Vì dữ liệu mẫu + phản hồi kỳ vọng đã có sẵn, việc biến chúng thành test suite tự động là việc ít công, lợi cao (xem khuyến nghị 4).

---

## 5. Đánh giá HCI / Giao diện

### 5.1. Bằng chứng trực quan

Ảnh chụp lưu tại `docs/images/kiem-thu/`:

| Ảnh | Trang |
|---|---|
| `01-trang-chu.png` | `/` — hai lựa chọn rõ ràng: trải nghiệm thường / tham gia khảo sát |
| `02-trai-nghiem.png` | `/trai-nghiem` — card bài học Từ Động/Tĩnh, nav chính |
| `03-hoc.png` | `/hoc` — redirect về trang trải nghiệm |
| `04-on-tap.png` | `/on-tap` — ôn lỗi hay gặp, chọn bộ ký hiệu, "Luyện tiếp" |
| `05-tro-choi.png` | `/game` — nền sao, chờ camera |
| `06-thu-nghiem.png` | `/thu-nghiem` — form nhập mã, mô tả ngắn gọn |
| `07-admin.png` | `/admin` — đăng nhập điều phối |
| `08-easter-egg-van-gogh.png` | Card "👋 Nhấp để Van Gogh vẫy tay cùng chú mèo" |

### 5.2. Accessibility (kiểm tra tĩnh trên source)

| Mục | Kết quả |
|---|---|
| `<html lang="vi">` | ✅ |
| Meta viewport, title "Signora" | ✅ |
| aria-label tiếng Việt | ✅ 15+ nhãn có ý nghĩa (Tiến độ nhận diện ký hiệu, Thời gian còn lại, Camera và phản hồi, Nhân vật 3D Van Gogh...) |
| `role="status"` cho fallback loading | ✅ (App.tsx — màn hình chờ có thông báo) |
| `role=` trong 10 component | ✅ |
| **`<img>` có `alt`** | ❌ **0/0 ảnh có alt** — ảnh ký hiệu cần alt để trình đọc màn hình mô tả được |

### 5.3. Đối chiếu nguyên tắc Nielsen (dựa trên giao diện + source)

1. **Visibility of system status** ✅ — loading có `role="status"`; có aria "Tiến độ nhận diện ký hiệu", "Thời gian còn lại".
2. **Match between system and real world** ✅ — toàn bộ copy tiếng Việt; thuật ngữ "Từ Động/Tĩnh", "lượt luyện", "Bộ ký hiệu gần đây" gần ngôn ngữ người học.
3. **User control & freedom** ✅ — "Khó quá, bỏ qua", "Nhập mã khác", "Thử lại"; mất kết nối có "Lưu lại lượt" (Đồng bộ và tiếp tục) và khôi phục bằng mã tham gia.
4. **Consistency and standards** ✅ — theme Van Gogh đêm sao thống nhất mọi trang; header nav chung.
5. **Error prevention** ✅ — validation backend trả lỗi theo field, message tiếng Việt; AI hướng dẫn sửa từng thành phần tay.
6. **Recognition rather than recall** ✅ — dropdown chọn bộ ký hiệu, lịch sử luyện gần đây.
7. **Help and documentation** ✅ — trang hướng dẫn quay J/Z riêng; phản hồi adaptive có 3 cấp (nhắc ngắn → đối chiếu → từng bước).

### 5.4. Giới hạn của đợt kiểm thử này

- Chrome **headless không có webcam**, nên chưa test được luồng thực: cấp quyền camera → MediaPipe trích điểm → AI chấm → phản hồi realtime. Trang `/game` hiển thị trống trong ảnh chụp vì đang chờ camera (`usePracticeCamera`) — **không phải lỗi**.
- Chưa chạy user testing thật với người tham gia (hệ thống study + SUS + quan sát U1–U7 đã được nhóm chuẩn bị sẵn qua `/thu-nghiem` và `/admin`).

---

## 6. Vấn đề phát hiện và khuyến nghị

| # | Mức độ | Vấn đề | Khuyến nghị |
|---|---|---|---|
| 1 | 🔴 Cao | Chunk chính 1,26 MB do `vision.ts` (MediaPipe) bị import tĩnh ở nhiều nơi, phá vỡ code-splitting | Gỡ import tĩnh của `vision.ts` khỏi ComparePanel/Level3Guide/drawHand/drawLiveWordOverlay/drawWordSkeleton, chuyển sang import động hoặc truyền tham số |
| 2 | 🟡 Trung | 8 lint cảnh báo trong `StudyPractice.tsx` (mutation render, `performance.now()` trong render, ref trong cleanup) | Refactor vùng logic camera sang ref thuần + state riêng |
| 3 | 🟡 Trung | Không có `<img alt>` nào | Thêm alt mô tả ký hiệu cho ảnh mẫu (đồng thời hỗ trợ trình đọc màn hình) |
| 4 | 🟡 Trung | AI không có test tự động | Biến các cặp request/response trong `integration/` thành pytest (khớp đầu ra đã được xác nhận khi chạy tay) |
| 5 | 🟢 Thấp | `backend/README.md` phần công nghệ còn ghi SQL Server/Python 3.9.9 | Cập nhật cho khớp SQLite/aiosqlite như mục "Dev nhanh" |
| 6 | 🟢 Thấp | `HTTP_422_UNPROCESSABLE_ENTITY` deprecated trong Starlette | Đổi sang `HTTP_422_UNPROCESSABLE_CONTENT` |
| 7 | 🟢 Thấp | `dev.mjs` chỉ chạy Windows (đường dẫn `.venv/Scripts/python.exe` và `taskkill`) | Sửa thành `bin/python` theo nền tảng để nhóm chạy được trên macOS/Linux |
| 8 | 🟢 Thấp | Tên trường lỗi không nhất quán: backend attempt dùng `errors[].type`, AI feedback dùng `error_type` | Thống nhất tên trường khi tích hợp BE↔AI |

---

## 7. Cách tái hiện (trên macOS)

```bash
# Frontend
cd frontend && npm ci
npm test            # 29 tests
npm run lint        # 0 lỗi, 8 cảnh báo
npm run build       # tsc + vite build

# Backend
cd backend
uv venv --python 3.11 .venv && uv pip install -r requirements.txt -p .venv/bin/python
.venv/bin/python -m alembic upgrade head && .venv/bin/python -m app.seed
.venv/bin/python -m unittest tests.test_study -v
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8002

# AI
cd ai/hmi-asl-model-api
uv venv --python 3.11 .venv && uv pip install -r requirements.lock.txt -p .venv/bin/python
.venv/bin/python -m uvicorn api.main:app --host 127.0.0.1 --port 8001
curl http://127.0.0.1:8001/health

# Frontend dev
cd frontend && npm run dev -- --host 127.0.0.1 --port 5174
```

---

*Báo cáo được tạo tự động từ quá trình kiểm thử ngày 14/12/2026. Servers kiểm thử: backend :8002, AI :8001, frontend :5174 — nhớ tắt sau khi dùng.*
