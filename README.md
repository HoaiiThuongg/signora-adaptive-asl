<p align="center">
  <img src="frontend/public/images/logo.png" alt="Logo Signora" width="120">
</p>

# Signora

**Đồ án Nhóm 5 · Môn Tương tác người–máy (INT2041)**

Signora là web luyện **Ngôn ngữ ký hiệu Mỹ (ASL)** cho người mới bắt đầu. Người học xem video mẫu, thực hiện ký hiệu trước webcam và nhận hướng dẫn sửa lỗi bằng tiếng Việt. Giao diện hỗ trợ cả chữ cái tĩnh và ký hiệu động.

## Demo giao diện

![Trang chủ Signora với hai lựa chọn trải nghiệm và tham gia bằng mã](docs/images/trang-chu.png)

![Trang nhập mã để tham gia thử nghiệm Signora](docs/images/tham-gia-thu-nghiem.png)

## Chức năng chính

- **Học và luyện tập.** Xem video mẫu, luyện chữ cái tĩnh hoặc động tác, ôn tập và chơi trò chơi luyện ký hiệu.
- **Nhận diện qua webcam.** Frontend dùng MediaPipe để trích xuất các điểm đặc trưng ngay trên trình duyệt. Dịch vụ AI dùng các điểm đó để nhận diện và phân tích lỗi.
- **Phản hồi bằng tiếng Việt.** Chế độ Fixed dùng phản hồi cố định. Chế độ Adaptive điều chỉnh mức gợi ý theo kết quả luyện tập, từ nhắc ngắn đến hình đối chiếu hoặc hướng dẫn từng bước.
- **Thử nghiệm bằng mã.** Người tham gia luyện hai bộ ký hiệu để trải nghiệm Fixed và Adaptive, sau đó đánh giá độ dễ làm và mức hữu ích của phản hồi.
- **Điều phối nghiên cứu.** Admin tạo bộ và cấp mã, chọn ký hiệu được dùng, quản lý người được tính vào thống kê, xem khảo sát và xuất CSV.

## Thành viên Nhóm 5

| MSSV | Họ và tên |
| ---: | --- |
| 23021461 | Đặng Châu Anh |
| 23021717 | Nguyễn Thị Thanh Tuyền |
| 23021489 | Vũ Thị Kim Chi |
| 23021733 | Nguyễn Đoàn Hoài Thương |

## Cấu trúc dự án

~~~text
signora-adaptive-asl/
├── frontend/
│   ├── src/                     # Giao diện, webcam và kết nối API
│   └── public/                  # Logo, ảnh ký hiệu và tài nguyên tĩnh
├── backend/
│   ├── app/                     # FastAPI, bài học, phiên thử nghiệm và thống kê
│   ├── alembic/                 # Migration cơ sở dữ liệu
│   └── tests/                   # Kiểm thử backend
├── ai/
│   └── hmi-asl-model-api/
│       ├── api/                 # API nhận diện và phản hồi
│       ├── ai/                  # Mô hình nhận diện và luật chuyển động
│       ├── errors/              # Phân tích lỗi ký hiệu
│       ├── feedback/            # Tạo và điều chỉnh phản hồi
│       └── models/              # Model ONNX và mẫu chuẩn
├── docs/images/                 # Ảnh demo trong README
├── dev.mjs                      # Chạy frontend, backend và AI bằng một lệnh
└── dev-job.ps1                  # Dừng các server khi đóng cửa sổ CMD
~~~

## Cài đặt trên Windows

> Launcher `dev.mjs` hiện chỉ hỗ trợ **Windows 10/11**. Trên macOS hoặc Linux, xem mục [Chạy thủ công từng dịch vụ](#chạy-thủ-công-từng-dịch-vụ).

### Yêu cầu

| Phần mềm | Phiên bản | Ghi chú |
| --- | --- | --- |
| Git | bất kỳ | Để clone repo |
| Python | 3.11 | Cài từ [python.org](https://www.python.org/downloads/) để có sẵn lệnh `py` (Python Launcher) |
| Node.js | 22.12 trở lên | Đi kèm `npm` |
| Webcam | — | Dùng cho phần luyện tập |

Kiểm tra nhanh trong PowerShell:

~~~powershell
py -3.11 --version
node --version
~~~

Lần cài đầu tiên mất khoảng 5–10 phút, phần lớn là cài thư viện Python cho dịch vụ AI.

### 0. Tải mã nguồn

~~~powershell
git clone https://github.com/HoaiiThuongg/signora-adaptive-asl.git
cd signora-adaptive-asl
~~~

Các lệnh bên dưới đều chạy từ thư mục gốc `signora-adaptive-asl`.

### 1. Frontend

~~~powershell
Push-Location frontend
npm ci
Pop-Location
~~~

### 2. Backend và cơ sở dữ liệu

Backend mặc định dùng SQLite và tạo file `backend/dev.db` tại máy. Nếu nhóm dùng SQL Server, cấu hình `DATABASE_URL` trong `backend/.env` trước khi chạy migration. [Tài liệu backend](backend/README.md)

~~~powershell
Push-Location backend
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.seed
Pop-Location
~~~

### 3. Dịch vụ AI

~~~powershell
Push-Location ai\hmi-asl-model-api
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock.txt
.\.venv\Scripts\python.exe scripts\prepare_onnx_alphabet.py
Pop-Location
~~~

Script `prepare_onnx_alphabet.py` kiểm tra tài nguyên nhận diện chữ cái và chỉ tải lại khi file bị thiếu hoặc sai. Mô hình từ động GestureSign (`models/gesturesign/`) đã có sẵn trong repo, không cần tải thêm. [Tài liệu dịch vụ AI](ai/hmi-asl-model-api/README.md)

### 4. Cấu hình admin (chỉ cần khi cấp mã thử nghiệm)

Bước này có thể bỏ qua nếu chỉ dùng phần luyện tập.

1. Tạo file cấu hình từ file mẫu:

   ~~~powershell
   Copy-Item backend\.env.example backend\.env
   ~~~

2. Tạo hash cho mật khẩu quản trị. Lệnh sẽ hỏi mật khẩu hai lần; mật khẩu phải dài **từ 12 ký tự trở lên**.

   ~~~powershell
   Push-Location backend
   .\.venv\Scripts\python.exe -m app.core.study_admin_auth
   Pop-Location
   ~~~

3. Mở `backend/.env` và thay `<salt>:<hash>` bằng giá trị lệnh vừa in:

   ~~~dotenv
   STUDY_ADMIN_ACCOUNTS='{"admin":"<salt>:<hash>"}'
   STUDY_ADMIN_SECURE_COOKIE=false
   ~~~

   Khóa `"admin"` là **tên đăng nhập**; có thể đổi tên hoặc thêm nhiều tài khoản, ví dụ `'{"admin":"...","nhom5":"..."}'`. `STUDY_ADMIN_SECURE_COOKIE=false` chỉ dùng khi chạy trên localhost qua HTTP.

Không commit file `backend/.env` lên Git.

## Chạy cả hệ thống

Từ thư mục gốc `signora`, chạy:

~~~powershell
node .\dev.mjs
~~~

Launcher dùng trực tiếp Python trong hai thư mục `.venv`. Sau khi ba dịch vụ khởi động, mở trang phù hợp:

| Địa chỉ | Dùng để |
| --- | --- |
| [http://localhost:5174/](http://localhost:5174/) | Mở trang chủ Signora |
| [http://localhost:5174/thu-nghiem](http://localhost:5174/thu-nghiem) | Nhập mã thử nghiệm |
| [http://localhost:5174/admin](http://localhost:5174/admin) | Đăng nhập admin, tạo bộ và cấp mã |
| [http://127.0.0.1:8002/docs](http://127.0.0.1:8002/docs) | Xem tài liệu API backend |
| [http://127.0.0.1:8001/health](http://127.0.0.1:8001/health) | Kiểm tra trạng thái AI ở cổng mặc định |

Nếu cổng `8001` đang bận, launcher sẽ thử dùng `8003` cho AI và tự cập nhật kết nối từ frontend. Trên Windows, nhấn **Ctrl+C** hoặc đóng cửa sổ CMD chạy launcher để dừng các dịch vụ do launcher mở.

## Chạy thủ công từng dịch vụ

Dùng cách này trên macOS/Linux hoặc khi muốn xem log riêng từng dịch vụ. Mở ba cửa sổ terminal tại thư mục gốc. Trên macOS/Linux, tạo môi trường bằng `python3.11 -m venv .venv` và thay `.\.venv\Scripts\python.exe` bằng `.venv/bin/python`.

~~~powershell
# Terminal 1 – Backend
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8002 --reload

# Terminal 2 – Dịch vụ AI
cd ai\hmi-asl-model-api
.\.venv\Scripts\python.exe -m uvicorn api.main:app --host 127.0.0.1 --port 8001

# Terminal 3 – Frontend
cd frontend
npm run dev
~~~

## Kiểm thử

~~~powershell
# Frontend
Push-Location frontend
npm test
Pop-Location

# Backend
Push-Location backend
.\.venv\Scripts\python.exe -m unittest discover -s tests
Pop-Location
~~~

Dịch vụ AI dùng `pytest`; xem hướng dẫn chi tiết trong [tài liệu dịch vụ AI](ai/hmi-asl-model-api/README.md#kiểm-thử).

## Xử lý sự cố

| Hiện tượng | Cách xử lý |
| --- | --- |
| `Thiếu ...\.venv\Scripts\python.exe` hoặc `Thiếu ...\node_modules\vite` | Chưa cài thư viện cho dịch vụ đó; làm lại bước cài đặt tương ứng ở trên. |
| `py` không được nhận diện | Cài Python 3.11 từ python.org và chọn cài kèm Python Launcher. |
| Báo cổng `5174` hoặc `8002` đang được dùng | Tắt chương trình đang chiếm cổng, hoặc đóng cửa sổ Signora cũ còn chạy. |
| Trang luyện tập không hiện camera | Mở bằng `http://localhost:5174`, cho phép quyền camera trên trình duyệt và tắt ứng dụng khác đang dùng webcam. |
| Không đăng nhập được trang admin | Kiểm tra `backend/.env` đã có `STUDY_ADMIN_ACCOUNTS` và `STUDY_ADMIN_SECURE_COOKIE=false`, rồi chạy lại launcher. |

## Giấy phép và nguồn mô hình

Mô hình và tài nguyên bên thứ ba giữ giấy phép gốc của chúng, ví dụ GestureSign trong `ai/hmi-asl-model-api/models/gesturesign/LICENSE`. Nhận diện điểm mốc bàn tay dùng [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0).

