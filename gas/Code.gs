/**
 * Pablet Mini — Cầu nối lưu trữ tệp lên Google Drive (Google Apps Script)
 *
 * Thư mục đích đã được điền sẵn và xác minh từ Google Drive (vanloinguyenag@gmail.com):
 * - Tên thư mục: Pablet Mini
 * - Đường dẫn: https://drive.google.com/drive/folders/1QQ2XWNvFLSOzf0tx3wnoPhKi8rAReKmI
 *
 * Cách triển khai nhanh trên script.google.com:
 * 1. Dán toàn bộ tệp này vào Code.gs và bấm Lưu (Ctrl+S).
 * 2. Chọn Triển khai (Deploy) -> Triển khai mới (New deployment) -> Ứng dụng web (Web app):
 *    - Thực thi dưới dạng (Execute as): Tôi (Me - vanloinguyenag@gmail.com)
 *    - Ai có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 * 3. Sao chép URL Web App (/exec) và dán vào GAS_UPLOAD_URL trong js/config.js.
 */

const FOLDER_ID = "1QQ2XWNvFLSOzf0tx3wnoPhKi8rAReKmI";
const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50MB

const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
];

/**
 * Nhận yêu cầu POST (Content-Type: text/plain) từ trình duyệt Pablet Mini,
 * giải mã Base64, lưu vào thư mục Drive chỉ định và trả về JSON kết quả.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return createJsonResponse({
        success: false,
        error: "Không nhận được dữ liệu tệp gửi lên."
      });
    }

    const payload = JSON.parse(e.postData.contents);
    const fileName = sanitizeFileName(payload.fileName || "tep-dinh-kem");
    const mimeType = payload.mimeType || "application/octet-stream";
    const base64Data = payload.base64Data || "";

    if (!base64Data) {
      return createJsonResponse({
        success: false,
        error: "Thiếu dữ liệu Base64 của tệp."
      });
    }

    if (ALLOWED_MIME_TYPES.indexOf(mimeType) === -1) {
      return createJsonResponse({
        success: false,
        error: "Định dạng tệp không được hỗ trợ. Chỉ chấp nhận JPG, PNG, WEBP, PDF, DOCX, PPTX hoặc XLSX."
      });
    }

    // Giải mã chuỗi Base64 thành mảng byte và kiểm tra dung lượng
    const bytes = Utilities.base64Decode(base64Data);
    if (bytes.length > MAX_FILE_BYTES) {
      return createJsonResponse({
        success: false,
        error: "Dung lượng tệp vượt quá giới hạn 50MB."
      });
    }

    const uniqueName = Utilities.formatDate(new Date(), "GMT+7", "yyyyMMdd_HHmmss") + "_" + fileName;
    const blob = Utilities.newBlob(bytes, mimeType, uniqueName);
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const file = folder.createFile(blob);

    // Bật quyền chỉ xem công khai cho người có đường dẫn
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    const fileId = file.getId();
    const isImage = mimeType.indexOf("image/") === 0;

    // Ảnh dùng đường dẫn trực tiếp lh3.googleusercontent.com; tài liệu dùng link xem Drive
    const fileUrl = isImage
      ? "https://lh3.googleusercontent.com/d/" + fileId
      : "https://drive.google.com/file/d/" + fileId + "/view";

    return createJsonResponse({
      success: true,
      fileId: fileId,
      fileUrl: fileUrl,
      fileName: fileName,
      fileType: isImage ? "image" : "document"
    });
  } catch (err) {
    return createJsonResponse({
      success: false,
      error: "Lỗi máy chủ Apps Script: " + err.message
    });
  }
}

/**
 * Phản hồi GET đơn giản giúp kiểm tra nhanh Web App đã hoạt động hay chưa.
 */
function doGet() {
  return createJsonResponse({
    success: true,
    message: "Pablet Mini Drive Bridge đang hoạt động."
  });
}

/**
 * Loại bỏ ký tự đặc biệt khỏi tên tệp để lưu trữ an toàn trên Drive.
 */
function sanitizeFileName(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, "_").trim() || "tep-dinh-kem";
}

/**
 * Đóng gói đối tượng JSON trả về cho trình duyệt.
 */
function createJsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
