import { GAS_UPLOAD_URL, UPLOAD_CONFIG, isDriveUploadConfigured } from "./config.js?v=14";

const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
const DOC_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
];

const DOC_EXT_TO_MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

/**
 * Kiểm tra định dạng và dung lượng tệp trước khi xử lý.
 * Trả về phân loại 'image' hoặc 'document', hoặc ném lỗi tiếng Việt nếu không hợp lệ.
 */
export function validateAttachmentFile(file) {
  if (!file) {
    throw new Error("Không tìm thấy tệp để tải lên.");
  }

  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const isImage = IMAGE_MIME_TYPES.includes(file.type) || ["jpg", "jpeg", "png", "webp"].includes(ext);
  const isDoc = DOC_MIME_TYPES.includes(file.type) || ["pdf", "docx", "pptx", "xlsx"].includes(ext);

  if (!isImage && !isDoc) {
    throw new Error("Định dạng tệp không được hỗ trợ. Vui lòng chọn ảnh (JPG, PNG, WEBP) hoặc tài liệu (PDF, DOCX, PPTX, XLSX).");
  }

  if (file.size > UPLOAD_CONFIG.maxFileSizeBytes) {
    const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
    const maxMB = Math.round(UPLOAD_CONFIG.maxFileSizeBytes / (1024 * 1024));
    throw new Error(`Tệp quá lớn (${sizeMB}MB). Vui lòng chọn tệp nhỏ hơn ${maxMB}MB.`);
  }

  return isImage ? "image" : "document";
}

/**
 * Tự động nén hình ảnh trên trình duyệt bằng thẻ Canvas.
 * Giới hạn chiều rộng tối đa (mặc định 1600px) và chất lượng 0.8 để tăng tốc tải lên Drive.
 */
export function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không thể đọc tệp hình ảnh từ máy của bạn."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Tệp hình ảnh bị hỏng hoặc trình duyệt không hỗ trợ."));
      img.onload = () => {
        const maxWidth = UPLOAD_CONFIG.maxImageWidth;
        let targetWidth = img.naturalWidth || img.width;
        let targetHeight = img.naturalHeight || img.height;

        if (targetWidth > maxWidth) {
          targetHeight = Math.round((targetHeight * maxWidth) / targetWidth);
          targetWidth = maxWidth;
        }

        const canvas = document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Trình duyệt không hỗ trợ xử lý nén ảnh bằng Canvas."));
          return;
        }

        // Giữ nền trắng nếu chuyển sang JPEG để tránh vùng trong suốt bị đen
        const outputMime = file.type === "image/webp" ? "image/webp" : "image/jpeg";
        if (outputMime === "image/jpeg") {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, targetWidth, targetHeight);
        }

        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

        const dataUrl = canvas.toDataURL(outputMime, UPLOAD_CONFIG.imageQuality);
        const base64Data = dataUrl.split(",")[1];
        const safeName = replaceExtension(file.name, outputMime === "image/webp" ? "webp" : "jpg");

        resolve({
          base64Data,
          mimeType: outputMime,
          fileName: safeName,
          previewDataUrl: dataUrl
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Đọc tệp tài liệu (PDF, DOCX) sang chuỗi Base64 thuần.
 */
export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không thể đọc tệp đính kèm."));
    reader.onload = () => {
      const result = String(reader.result || "");
      const base64Data = result.includes(",") ? result.split(",")[1] : result;
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      const fallbackMime = DOC_EXT_TO_MIME[ext] || "application/octet-stream";

      resolve({
        base64Data,
        mimeType: file.type || fallbackMime,
        fileName: file.name
      });
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Tải tệp (ảnh đã nén hoặc tài liệu) lên Google Drive thông qua cầu nối Google Apps Script.
 * Dùng Content-Type: text/plain để tránh yêu cầu preflight CORS của trình duyệt.
 */
export async function uploadFileToDrive(file) {
  if (!isDriveUploadConfigured()) {
    throw new Error("Chưa cấu hình đường dẫn Google Apps Script (GAS_UPLOAD_URL) trong tệp js/config.js.");
  }

  const fileCategory = validateAttachmentFile(file);
  const prepared = fileCategory === "image"
    ? await compressImageFile(file)
    : await readFileAsBase64(file);

  let response;
  try {
    response = await fetch(GAS_UPLOAD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        base64Data: prepared.base64Data
      })
    });
  } catch (networkErr) {
    throw new Error("Lỗi kết nối mạng khi tải tệp lên Google Drive. Vui lòng kiểm tra Internet và thử lại.");
  }

  if (!response.ok) {
    throw new Error(`Máy chủ lưu trữ phản hồi lỗi (mã ${response.status}). Vui lòng kiểm tra lại cấu hình Web App.`);
  }

  let data;
  try {
    data = await response.json();
  } catch (parseErr) {
    throw new Error("Phản hồi từ Google Apps Script không hợp lệ. Hãy chắc chắn bạn đã bật quyền truy cập 'Bất kỳ ai' (Anyone).");
  }

  if (!data || !data.success || !data.fileUrl) {
    throw new Error(data?.error || "Không thể lưu tệp vào Google Drive.");
  }

  return {
    fileUrl: data.fileUrl,
    fileName: data.fileName || prepared.fileName,
    fileType: data.fileType || fileCategory
  };
}

/**
 * Đổi phần mở rộng của tên tệp sau khi nén ảnh.
 */
function replaceExtension(fileName, newExt) {
  const base = fileName.replace(/\.[^/.]+$/, "");
  return `${base}.${newExt}`;
}

/**
 * Định dạng dung lượng tệp dễ đọc (KB / MB).
 */
export function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
