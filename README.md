# DT Padlet v2 — Bảng Tương Tác Trực Tuyến (Đa Bảng & Mã QR)

**DT Padlet** chạy miễn phí trên **GitHub Pages** (`https://dtoffice1921.github.io/pablet-mini/`), kết hợp **Firebase (gói Spark)** cho xác thực Google & Cloud Firestore thời gian thực, cùng **Google Apps Script** lưu trữ ảnh và tài liệu thẳng vào thư mục **DT Padlet** trên Google Drive (`vanloinguyenag@gmail.com`).

## Tính năng mới ở phiên bản v2

- **Quản lý nhiều bảng thảo luận độc lập**: Giáo viên (Quản trị viên) bấm nút **Các bảng** trên thanh công cụ để tạo phòng thảo luận riêng cho từng lớp hoặc từng tiết học (`?board=...`), chuyển qua lại nhanh chóng mà vẫn giữ nguyên dữ liệu các bảng cũ.
- **Chia sẻ bằng Mã QR tích hợp sẵn**: Bấm nút **Chia sẻ / QR** để chiếu mã QR cỡ lớn lên tivi/máy chiếu lớp học hoặc sao chép nhanh đường dẫn gửi vào nhóm Zalo lớp.
- **Tương thích hoàn toàn dữ liệu cũ**: Bảng mặc định vẫn giữ nguyên toàn bộ bài đăng bạn đã tạo ở phiên bản đầu tiên.

## Cập nhật nhanh từ bản v1 lên bản v2

1. **Cập nhật Firestore Rules** (chỉ làm 1 lần):
   - Mở Firebase Console → **Firestore Database → Rules**, dán nội dung tệp `firestore.rules` mới rồi bấm **Publish**.
2. **Tải các tệp mới lên GitHub**:
   - Giải nén `pablet-mini-v2.zip`, kéo thả các tệp bên trong thư mục `pablet-mini/` lên repository `dtoffice1921/pablet-mini` (chọn **Add file → Upload files → Commit changes**).
   - Chờ 1 phút để GitHub Pages cập nhật là sử dụng ngay.

## Trợ lý AI của Thầy Lội (Gemini API miễn phí)

DT Padlet tích hợp sẵn nút **🤖 Trợ lý AI** cho phép học sinh hỏi bài trực tiếp, gửi tệp bài làm (ảnh/PDF/Word/PowerPoint/Excel) để AI nhận xét, hỏi xác nhận đúng nhóm, tạo bản xem trước (Tiêu đề + Mô tả + Cột) và bấm **1 nút "Xác nhận nộp bài"** để tự động đẩy lên Google Drive và đăng lên bảng.

### Cài đặt 1 lần trên Google Apps Script (miễn phí, bảo mật API Key)
1. **Lấy Gemini API Key miễn phí**: Truy cập [Google AI Studio](https://aistudio.google.com/app/apikey) và bấm **Create API key**.
2. **Cập nhật mã `gas/Code.gs`**:
   - Mở dự án Google Apps Script hiện tại tại [script.google.com](https://script.google.com/), thay nội dung `Code.gs` bằng tệp `gas/Code.gs` mới rồi bấm **Lưu (Ctrl+S)**.
3. **Lưu `GEMINI_API_KEY` bảo mật**:
   - Chọn biểu tượng bánh răng **Cài đặt dự án (Project Settings)** → mục **Thuộc tính tập lệnh (Script Properties)** → bấm **Thêm thuộc tính tập lệnh**:
     - **Thuộc tính**: `GEMINI_API_KEY`
     - **Giá trị**: dán API Key vừa tạo → bấm **Lưu**.
4. **Cập nhật bản triển khai Web App (giữ nguyên URL cũ)**:
   - Chọn **Triển khai (Deploy) → Quản lý các bản triển khai (Manage deployments)** → bấm biểu tượng cây bút **Chỉnh sửa** → mục **Phiên bản** chọn **Phiên bản mới (New version)** → bấm **Triển khai (Deploy)**.
5. **Tùy chỉnh theo từng bảng**:
   - Đăng nhập Quản trị viên trên DT Padlet → mở **Cài đặt** (hoặc **Tạo bảng mới**) → bật/tắt **Trợ lý AI** và nhập **Hướng dẫn riêng cho Trợ lý AI** của từng tiết học/lớp.

