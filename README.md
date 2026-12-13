# Pablet Mini v2 — Bảng Tương Tác Trực Tuyến (Đa Bảng & Mã QR)

**Pablet Mini** chạy miễn phí trên **GitHub Pages** (`https://dtoffice1921.github.io/pablet-mini/`), kết hợp **Firebase (gói Spark)** cho xác thực Google & Cloud Firestore thời gian thực, cùng **Google Apps Script** lưu trữ ảnh và tài liệu thẳng vào thư mục **Pablet Mini** trên Google Drive (`vanloinguyenag@gmail.com`).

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
