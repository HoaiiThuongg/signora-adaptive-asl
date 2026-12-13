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
signora/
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

Chuẩn bị **Python 3.11** với lệnh `py`, **Node.js 22.12 trở lên** với `npm`, và webcam để dùng phần luyện tập. Mở PowerShell tại thư mục gốc `signora` sau khi tải hoặc clone repo.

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

Script `prepare_onnx_alphabet.py` kiểm tra tài nguyên nhận diện chữ cái và tải lại nếu cần. Mô hình từ động GestureSign cần có file `models/gesturesign/model.onnx` cùng metadata tương ứng trong thư mục AI. [Tài liệu dịch vụ AI](ai/hmi-asl-model-api/README.md)

### 4. Cấu hình admin nếu cần cấp mã thử nghiệm

Trong thư mục gốc, chạy lệnh sau để tạo hash cho mật khẩu quản trị do bạn chọn:

~~~powershell
Push-Location backend
.\.venv\Scripts\python.exe -m app.core.study_admin_auth
Pop-Location
~~~

Thêm hoặc cập nhật hai mục sau trong `backend/.env`. Thay `<salt>:<hash>` bằng giá trị lệnh vừa in. Cấu hình cookie sau dành cho localhost qua HTTP.

~~~dotenv
STUDY_ADMIN_ACCOUNTS='{"admin":"<salt>:<hash>"}'
STUDY_ADMIN_SECURE_COOKIE=false
~~~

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

## Trước khi đưa mã nguồn lên GitHub

Loại `backend/.env`, database cục bộ, `.venv/`, `node_modules/`, `dist/` và `.study-public/` khỏi commit. Giữ `frontend/public/images/logo.png` và `docs/images/` để GitHub hiển thị logo và ảnh demo.

