/**
 * Tệp cấu hình tập trung cho ứng dụng Pablet Mini.
 * Toàn bộ thông số Firebase, cầu nối Google Apps Script và Quản trị viên đã được cấu hình hoàn chỉnh.
 */

export const firebaseConfig = {
  apiKey: "AIzaSyC3tbbPZmznqUD5JOhdpXfSFrcXGTcol3c",
  authDomain: "pablet-mini.firebaseapp.com",
  projectId: "pablet-mini",
  storageBucket: "pablet-mini.firebasestorage.app",
  messagingSenderId: "555969650268",
  appId: "1:555969650268:web:948118a8d91a1437171099",
  measurementId: "G-RSZRZX8NTF"
};

/**
 * Đường dẫn Web App của Google Apps Script đã triển khai cho thư mục Pablet Mini trên Google Drive.
 */
export const GAS_UPLOAD_URL = "https://script.google.com/macros/s/AKfycbyjME5k4hF47MJrTBYOVvaDHGhAjiLBgpeM1XDi2pvaOtQovjNqhvKOhxMQ7dMHInWd/exec";

/**
 * Danh sách email Quản trị viên (Chủ bảng).
 * Đồng bộ với quy tắc bảo mật trong tệp firestore.rules.
 */
export const ADMIN_EMAILS = [
  "vanloinguyenag@gmail.com"
];

/**
 * Cấu hình giới hạn tệp đính kèm và nén ảnh phía trình duyệt.
 */
export const UPLOAD_CONFIG = {
  maxFileSizeBytes: 10 * 1024 * 1024, // Giới hạn 10MB
  maxImageWidth: 1600,                // Chiều rộng tối đa sau khi nén (px)
  imageQuality: 0.8                   // Chất lượng nén ảnh (0.0 - 1.0)
};

/**
 * Thông tin bảng mặc định hiển thị trước khi đồng bộ từ Firestore.
 */
export const DEFAULT_BOARD_SETTINGS = {
  title: "Pablet Mini",
  description: "Bảng tương tác trực tuyến chia sẻ ý tưởng, hình ảnh và tài liệu học tập theo thời gian thực.",
  background: "slate"
};

/**
 * Kiểm tra xem người dùng đã điền cấu hình Firebase thật hay chưa.
 */
export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey &&
    !firebaseConfig.apiKey.startsWith("YOUR_") &&
    firebaseConfig.projectId &&
    !firebaseConfig.projectId.startsWith("YOUR_")
  );
}

/**
 * Kiểm tra xem đường dẫn Google Apps Script đã được cấu hình hay chưa.
 */
export function isDriveUploadConfigured() {
  return Boolean(
    GAS_UPLOAD_URL &&
    GAS_UPLOAD_URL.startsWith("https://script.google.com/")
  );
}
