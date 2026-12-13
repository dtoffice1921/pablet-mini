# Pablet Mini — Bảng Tương Tác Trực Tuyến (Giống Padlet)

**Pablet Mini** là ứng dụng web tĩnh tương tác thời gian thực chạy miễn phí trên **GitHub Pages** (`dtoffice1921.github.io`), kết hợp **Firebase (gói Spark)** cho xác thực Google & Cloud Firestore, cùng **Google Apps Script** lưu trữ ảnh và tài liệu thẳng vào thư mục **Pablet Mini** trên Google Drive (`vanloinguyenag@gmail.com`).

## Thông số đã cấu hình sẵn trong bộ mã nguồn

- **Quản trị viên (Chủ bảng)**: `vanloinguyenag@gmail.com` (đã điền sẵn trong `js/config.js` và `firestore.rules`).
- **Thư mục Google Drive lưu tệp**: `Pablet Mini` — ID `1QQ2XWNvFLSOzf0tx3wnoPhKi8rAReKmI` (đã điền sẵn trong `gas/Code.gs`).
- **Tài khoản GitHub triển khai**: `https://github.com/dtoffice1921` (tên miền GitHub Pages: `dtoffice1921.github.io`).

---

## Cấu trúc thư mục

```text
pablet-mini/
├── index.html          # Giao diện chính, hộp thoại đăng/sửa bài, cài đặt bảng và Lightbox
├── css/
│   └── style.css       # Giao diện responsive, bố cục Masonry, 6 màu pastel & hiệu ứng
├── js/
│   ├── config.js       # Toàn bộ cấu hình Firebase, URL Apps Script và danh sách Admin
│   ├── firebase.js     # Xác thực Google và đọc/ghi Cloud Firestore theo thời gian thực
│   ├── drive.js        # Kiểm tra dung lượng (<10MB), nén ảnh Canvas (1600px, 0.8), tải lên Drive
│   └── app.js          # Điều khiển giao diện, sự kiện và chế độ xem thử (Demo)
├── gas/
│   └── Code.gs         # Mã nguồn Google Apps Script đã điền sẵn FOLDER_ID Pablet Mini
├── firestore.rules     # Quy tắc bảo mật Firestore đã điền sẵn vanloinguyenag@gmail.com
└── README.md           # Tài liệu hướng dẫn triển khai chi tiết
```

---

## Hướng dẫn kích hoạt và đưa lên mạng trong 5 phút

### Bước 1: Triển khai cầu nối Google Drive (2 phút)

1. Đăng nhập `vanloinguyenag@gmail.com` và mở [Google Apps Script](https://script.google.com/) → bấm **Dự án mới (New project)**, đặt tên là `Pablet Mini Drive Bridge`.
2. Xóa đoạn mã mặc định trong `Code.gs` và dán nguyên nội dung tệp `gas/Code.gs` (đã có sẵn `FOLDER_ID = "1QQ2XWNvFLSOzf0tx3wnoPhKi8rAReKmI"`), bấm **Lưu (Ctrl+S)**.
3. Bấm **Triển khai (Deploy) → Triển khai mới (New deployment)** → chọn **Ứng dụng web (Web app)**:
   - **Thực thi dưới dạng (Execute as)**: `Tôi (Me)`.
   - **Ai có quyền truy cập (Who has access)**: `Bất kỳ ai (Anyone)`.
   - Bấm **Triển khai** và cấp quyền truy cập Drive khi Google hỏi (*Nâng cao → Đi tới dự án*).
4. Sao chép **URL ứng dụng web** (kết thúc bằng `/exec`) để dán vào `GAS_UPLOAD_URL` ở Bước 3.

---

### Bước 2: Thiết lập Firebase (2 phút)

1. Truy cập [Firebase Console](https://console.firebase.google.com/) bằng tài khoản `vanloinguyenag@gmail.com` → **Add project** (đặt tên `pablet-mini`).
2. **Bật đăng nhập Google**:
   - Vào **Build → Authentication → Get started → Sign-in method → Google → Enable → Save**.
   - Vào **Authentication → Settings → Authorized domains → Add domain**, thêm: `dtoffice1921.github.io`.
3. **Tạo Cloud Firestore & dán Rules**:
   - Vào **Build → Firestore Database → Create database** → chọn khu vực `asia-southeast1` (Singapore) → **Production mode**.
   - Vào tab **Rules**, dán nguyên nội dung tệp `firestore.rules` (đã điền sẵn `vanloinguyenag@gmail.com`) → bấm **Publish**.
4. **Lấy `firebaseConfig`**:
   - Vào biểu tượng bánh răng **Project settings → General → Your apps → Web (`</>`)** → đăng ký ứng dụng `Pablet Mini` → sao chép đối tượng `firebaseConfig`.

---

### Bước 3: Hoàn thiện `js/config.js`

Mở `js/config.js` và thay 2 mục sau (giữ nguyên `ADMIN_EMAILS`):

1. Dán đối tượng `firebaseConfig` từ Bước 2.
2. Dán URL `/exec` từ Bước 1 vào `GAS_UPLOAD_URL`.

---

### Bước 4: Đẩy lên GitHub `dtoffice1921` và bật GitHub Pages (1 phút)

1. Mở [https://github.com/new](https://github.com/new) (đăng nhập tài khoản `dtoffice1921`), tạo repository công khai tên **`pablet-mini`**.
2. Đẩy toàn bộ tệp trong thư mục `pablet-mini/` lên nhánh `main` (có thể tải lên trực tiếp qua nút **Upload files** trên GitHub hoặc chạy lệnh):

```bash
cd pablet-mini
git init
git add .
git commit -m "Khoi tao ung dung Pablet Mini"
git branch -M main
git remote add origin https://github.com/dtoffice1921/pablet-mini.git
git push -u origin main
```

3. Vào **Settings → Pages** của repository `pablet-mini`:
   - **Source**: `Deploy from a branch`.
   - **Branch**: `main` và thư mục `/ (root)` → bấm **Save**.
4. Sau 1–2 phút, truy cập trang web tại:
   **`https://dtoffice1921.github.io/pablet-mini/`**

---

## Kiểm tra nghiệm thu

- Đăng nhập bằng `vanloinguyenag@gmail.com` → xuất hiện nhãn **Quản trị viên** và nút **Cài đặt bảng** để đổi tiêu đề, mô tả, màu nền bảng.
- Đăng bài có ảnh từ máy tính → ảnh tự nén tối ưu, hiện trên điện thoại trong 1–2 giây không cần tải lại trang, và tệp có mặt trong thư mục **Pablet Mini** trên Google Drive.
