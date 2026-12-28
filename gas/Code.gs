/**
 * DT Padlet — Cầu nối Google Drive & Trợ lý AI Gemini (Google Apps Script)
 *
 * Thư mục đích đã được điền sẵn và xác minh từ Google Drive (vanloinguyenag@gmail.com):
 * - Tên thư mục: Pablet Mini
 * - Đường dẫn: https://drive.google.com/drive/folders/1QQ2XWNvFLSOzf0tx3wnoPhKi8rAReKmI
 *
 * Cách triển khai nhanh trên script.google.com:
 * 1. Dán toàn bộ tệp này vào Code.gs và bấm Lưu (Ctrl+S).
 * 2. Cài đặt Gemini API Key miễn phí (bảo mật, không lộ trên GitHub):
 *    - Lấy key miễn phí tại: https://aistudio.google.com/app/apikey
 *    - Trong Apps Script, vào biểu tượng bánh răng "Cài đặt dự án" (Project Settings)
 *      -> mục "Thuộc tính tập lệnh" (Script Properties) -> Thêm thuộc tính:
 *        + Thuộc tính (Property): GEMINI_API_KEY
 *        + Giá trị (Value): dán API Key của bạn vào đây
 *    - (Tùy chọn) Có thể thêm thuộc tính GEMINI_MODEL nếu muốn đổi model (mặc định: gemini-3.5-flash-lite).
 * 3. Cập nhật bản triển khai Web App (giữ nguyên URL cũ để không cần sửa js/config.js):
 *    - Chọn Triển khai (Deploy) -> Quản lý các bản triển khai (Manage deployments)
 *    - Bấm biểu tượng cây bút (Chỉnh sửa) -> Phiên bản (Version): chọn "Phiên bản mới" (New version) -> Triển khai (Deploy).
 *    (Nếu tạo bản triển khai mới thì dán URL Web App /exec mới vào GAS_UPLOAD_URL trong js/config.js).
 */

const FOLDER_ID = "1QQ2XWNvFLSOzf0tx3wnoPhKi8rAReKmI";
const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50MB
const MAX_AI_INLINE_BYTES = 10 * 1024 * 1024; // 10MB tối đa gửi trực tiếp cho Gemini
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_GEMINI_MODEL = "gemini-3.1-flash-lite";

const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
];

const AI_INLINE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf"
];

/**
 * Nhận yêu cầu POST (Content-Type: text/plain) từ trình duyệt DT Padlet:
 * - action === "ai_chat": gọi Gemini API trả lời học sinh & tạo bản xem trước nộp bài.
 * - mặc định (hoặc action === "upload"): lưu tệp Base64 lên Google Drive.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return createJsonResponse({
        success: false,
        error: "Không nhận được dữ liệu gửi lên."
      });
    }

    const payload = JSON.parse(e.postData.contents);

    if (payload.action === "ai_chat") {
      return handleAiChat(payload);
    }

    return handleDriveUpload(payload);
  } catch (err) {
    return createJsonResponse({
      success: false,
      error: "Lỗi máy chủ Apps Script: " + err.message
    });
  }
}

/**
 * Tải tệp Base64 lên thư mục Google Drive chỉ định và trả về đường dẫn xem công khai.
 */
function handleDriveUpload(payload) {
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
}

/**
 * Xử lý trò chuyện với Trợ lý AI của Thầy Lội thông qua Gemini API miễn phí.
 */
function handleAiChat(payload) {
  const props = PropertiesService.getScriptProperties();
  const apiKey = (props.getProperty("GEMINI_API_KEY") || "").trim();
  if (!apiKey) {
    return createJsonResponse({
      success: false,
      error: "Chưa cấu hình GEMINI_API_KEY trong Script Properties của Google Apps Script."
    });
  }

  const primaryModel = (props.getProperty("GEMINI_MODEL") || DEFAULT_GEMINI_MODEL).trim();
  const boardContext = payload.boardContext || {};
  const history = Array.isArray(payload.messages) ? payload.messages.slice(-10) : [];
  const currentMessage = String(payload.message || "").trim();
  const attachment = payload.attachment || null;
  const pendingFileMeta = payload.pendingFileMeta || null;

  if (!currentMessage && !attachment && !pendingFileMeta) {
    return createJsonResponse({
      success: false,
      error: "Vui lòng nhập nội dung câu hỏi hoặc gửi tệp đính kèm."
    });
  }

  const systemInstruction = buildAiSystemInstruction(boardContext, pendingFileMeta);
  const contents = [];

  for (let i = 0; i < history.length; i++) {
    const item = history[i];
    const role = item.role === "assistant" ? "model" : "user";
    const text = String(item.text || "").trim();
    if (!text) continue;
    contents.push({
      role: role,
      parts: [{ text: text }]
    });
  }

  // Xây dựng lượt nhắn hiện tại của học sinh
  const userParts = [];
  if (attachment && attachment.base64Data && attachment.mimeType) {
    if (AI_INLINE_MIME_TYPES.indexOf(attachment.mimeType) !== -1) {
      const approxBytes = Math.floor((attachment.base64Data.length * 3) / 4);
      if (approxBytes <= MAX_AI_INLINE_BYTES) {
        userParts.push({
          inline_data: {
            mime_type: attachment.mimeType,
            data: attachment.base64Data
          }
        });
      }
    }
  }

  let promptText = currentMessage;
  if (pendingFileMeta && pendingFileMeta.fileName) {
    const fileInfoLine =
      "[Học sinh đang đính kèm tệp: " +
      pendingFileMeta.fileName +
      " | Loại: " +
      (pendingFileMeta.fileType || "tệp") +
      (pendingFileMeta.sizeText ? " | Dung lượng: " + pendingFileMeta.sizeText : "") +
      (pendingFileMeta.canInspectContent === false
        ? " | Lưu ý: Không đọc trực tiếp được nội dung bên trong tệp Office/tệp lớn này, hãy dựa vào tên tệp và mô tả của học sinh."
        : "") +
      "]";
    promptText = promptText ? fileInfoLine + "\n" + promptText : fileInfoLine + "\nHọc sinh vừa gửi tệp này.";
  }

  userParts.push({ text: promptText || "Xin chào!" });
  contents.push({
    role: "user",
    parts: userParts
  });

  const requestBody = {
    system_instruction: {
      parts: [{ text: systemInstruction }]
    },
    contents: contents,
    generationConfig: {
      maxOutputTokens: 1200,
      responseMimeType: "application/json"
    }
  };

  let geminiRes = callGeminiGenerateContent(primaryModel, apiKey, requestBody);
  if (!geminiRes.ok && primaryModel !== FALLBACK_GEMINI_MODEL && (geminiRes.code === 404 || geminiRes.code === 400)) {
    geminiRes = callGeminiGenerateContent(FALLBACK_GEMINI_MODEL, apiKey, requestBody);
  }

  if (!geminiRes.ok) {
    return createJsonResponse({
      success: false,
      error: geminiRes.error || "Không thể kết nối tới Gemini API."
    });
  }

  const parsed = parseAiStructuredResponse(geminiRes.rawText, boardContext, pendingFileMeta);
  return createJsonResponse({
    success: true,
    data: parsed
  });
}

/**
 * Gọi REST API của Google Gemini từ Apps Script.
 */
function callGeminiGenerateContent(modelName, apiKey, requestBody) {
  const endpoint =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(modelName) +
    ":generateContent?key=" +
    encodeURIComponent(apiKey);

  const response = UrlFetchApp.fetch(endpoint, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(requestBody),
    muteHttpExceptions: true
  });

  const code = response.getResponseCode();
  const bodyText = response.getContentText() || "";

  if (code < 200 || code >= 300) {
    let errMsg = "Gemini API trả về lỗi (mã " + code + ").";
    try {
      const errJson = JSON.parse(bodyText);
      if (errJson && errJson.error && errJson.error.message) {
        errMsg = errJson.error.message;
      }
    } catch (_) {}
    if (code === 429) {
      errMsg = "Trợ lý AI đang nhận nhiều yêu cầu cùng lúc (vượt hạn mức phút của gói miễn phí). Bạn chờ vài giây rồi thử lại nhé!";
    } else if (code === 403 || code === 401) {
      errMsg = "GEMINI_API_KEY không hợp lệ hoặc chưa được cấp quyền. Giáo viên vui lòng kiểm tra lại trong Apps Script.";
    }
    return { ok: false, code: code, error: errMsg };
  }

  let data;
  try {
    data = JSON.parse(bodyText);
  } catch (_) {
    return { ok: false, code: code, error: "Không đọc được phản hồi JSON từ Gemini." };
  }

  const candidate = data && data.candidates && data.candidates[0];
  const parts = candidate && candidate.content && candidate.content.parts;
  let rawText = "";
  if (Array.isArray(parts)) {
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].text) {
        rawText += parts[i].text;
      }
    }
  }

  if (!rawText) {
    return {
      ok: false,
      code: code,
      error: "Trợ lý AI không tạo được câu trả lời cho nội dung này. Bạn thử diễn đạt lại nhé!"
    };
  }

  return { ok: true, code: code, rawText: rawText };
}

/**
 * Tạo System Prompt cho Trợ lý AI của Thầy Lội dựa trên ngữ cảnh từng bảng.
 */
function buildAiSystemInstruction(boardContext, pendingFileMeta) {
  const title = String(boardContext.title || "DT Padlet").trim();
  const desc = String(boardContext.description || "").trim();
  const customPrompt = String(boardContext.aiPrompt || "").trim();
  const userName = String(boardContext.userName || "").trim();
  const sections = Array.isArray(boardContext.sections) ? boardContext.sections : [];

  const sectionsListText = sections.length > 0
    ? sections.map(function (s) {
        return '- id: "' + s.id + '", tên cột/nhóm: "' + s.title + '"';
      }).join("\n")
    : "(Bảng này chưa chia cột/nhóm)";

  const hasFile = Boolean(pendingFileMeta && pendingFileMeta.fileName);

  const lines = [
    "Bạn là Trợ lý AI của Thầy Lội trên ứng dụng bảng tương tác DT Padlet.",
    "Phong cách giao tiếp: thân thiện, sư phạm, ngắn gọn, dễ hiểu, xưng 'tôi' và gọi học sinh là 'bạn', luôn trả lời bằng tiếng Việt.",
    "",
    "THÔNG TIN BẢNG HIỆN TẠI:",
    "- Tiêu đề bảng: " + title,
    "- Mô tả / yêu cầu bảng: " + (desc || "(Không có)"),
    "- Tên người dùng đang đăng nhập: " + (userName || "(Chưa đăng nhập)"),
    "- Danh sách cột / nhóm trên bảng:",
    sectionsListText
  ];

  if (customPrompt) {
    lines.push("");
    lines.push("HƯỚNG DẪN RIÊNG CỦA THẦY LỘI CHO BẢNG NÀY (ưu tiên tuân thủ):");
    lines.push(customPrompt);
  }

  lines.push("");
  lines.push("QUY TẮC XỬ LÝ KHI HỌC SINH HỎI BÀI HOẶC GỬI TỆP NỘP BÀI:");
  lines.push("1. Nếu học sinh chỉ hỏi kiến thức/bài tập (không có tệp đính kèm): trả lời tận tình, súc tích, không cần tạo submission (đặt submission = null, needsGroup = false).");
  lines.push("2. Khi học sinh gửi tệp (hoặc đang có tệp chờ nộp): " + (hasFile ? "HIỆN ĐANG CÓ TỆP CHỜ NỘP (" + pendingFileMeta.fileName + ")." : "Hiện chưa có tệp đính kèm."));
  lines.push("   - Hãy nhận xét ngắn gọn, khích lệ về tệp/ảnh bài làm (nếu nhìn thấy nội dung ảnh/PDF; nếu là tệp Office/không xem được nội dung thì ghi nhận tên tệp).");
  lines.push("   - Kiểm tra xem học sinh ĐÃ ĐỀ CẬP NHÓM CỦA MÌNH CHƯA (trong tin nhắn hiện tại, lịch sử chat, hoặc tên tài khoản đang đăng nhập có ghi rõ nhóm/tổ/tên cột).");
  lines.push("   - QUAN TRỌNG: Nếu học sinh CHƯA đề cập mình thuộc nhóm nào -> BẮT BUỘC đặt needsGroup = true, và trong câu trả lời (reply) phải nhận xét ngắn về bài (nếu có) rồi HỎI RÕ học sinh thuộc nhóm nào để đăng đúng nhóm/cột" + (sections.length > 0 ? " (gợi ý các cột hiện có trên bảng)." : "."));
  lines.push("   - Nếu học sinh ĐÃ đề cập nhóm (hoặc vừa trả lời tên nhóm) -> đặt needsGroup = false, điền chính xác groupName, chọn đúng sectionId khớp với danh sách cột của bảng (nếu có cột), và điền sẵn submission (title <= 120 ký tự có kèm tên nhóm, content tóm tắt/mô tả bài làm, sectionId, groupName, ready = true). Trong reply nhắc học sinh kiểm tra bản xem trước và bấm nút 'Xác nhận nộp bài'.");
  lines.push("   - Nếu bảng có cột nhưng không có cột nào khớp hoàn toàn với nhóm học sinh nói, chọn cột gần đúng nhất hoặc để sectionId = \"\" để học sinh tự chọn ở bản xem trước.");
  lines.push("");
  lines.push("ĐỊNH DẠNG JSON BẮT BUỘC TRẢ VỀ (chỉ trả JSON thuần, không bọc markdown):");
  lines.push("{");
  lines.push('  "reply": "Câu trả lời tiếng Việt dành cho học sinh (có thể xuống dòng bằng \\n)",');
  lines.push('  "needsGroup": false,');
  lines.push('  "detectedGroup": "",');
  lines.push('  "submission": null hoặc {');
  lines.push('    "ready": true,');
  lines.push('    "title": "Tiêu đề bài đăng gợi ý (ví dụ: Nhóm 2 - Bài làm thí nghiệm...)",');
  lines.push('    "content": "Mô tả ngắn hoặc nhận xét tóm tắt bài nộp",');
  lines.push('    "sectionId": "id chính xác của cột từ danh sách trên hoặc chuỗi rỗng",');
  lines.push('    "groupName": "Tên nhóm học sinh (ví dụ: Nhóm 2)"');
  lines.push("  }");
  lines.push("}");

  return lines.join("\n");
}

/**
 * Chuẩn hóa JSON trả về từ Gemini để frontend luôn nhận đúng cấu trúc.
 */
function parseAiStructuredResponse(rawText, boardContext, pendingFileMeta) {
  let cleaned = String(rawText || "").trim();
  if (cleaned.indexOf("```") === 0) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }

  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    // Thử trích xuất khối JSON nếu model kèm thêm chữ thừa
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch (__) {}
    }
  }

  if (!parsed || typeof parsed !== "object") {
    return {
      reply: cleaned || "Tôi đã nhận được thông tin của bạn.",
      needsGroup: Boolean(pendingFileMeta && pendingFileMeta.fileName),
      detectedGroup: "",
      submission: null
    };
  }

  const sections = Array.isArray(boardContext.sections) ? boardContext.sections : [];
  const validSectionIds = {};
  for (let i = 0; i < sections.length; i++) {
    validSectionIds[sections[i].id] = sections[i].title;
  }

  let submission = null;
  if (parsed.submission && typeof parsed.submission === "object") {
    const rawSecId = String(parsed.submission.sectionId || "").trim();
    const safeSecId = validSectionIds[rawSecId] ? rawSecId : "";
    submission = {
      ready: Boolean(parsed.submission.ready),
      title: String(parsed.submission.title || "").trim().slice(0, 140),
      content: String(parsed.submission.content || "").trim().slice(0, 2000),
      sectionId: safeSecId,
      groupName: String(parsed.submission.groupName || parsed.detectedGroup || "").trim().slice(0, 60)
    };
  }

  return {
    reply: String(parsed.reply || "").trim() || "Tôi đã sẵn sàng hỗ trợ bạn!",
    needsGroup: Boolean(parsed.needsGroup),
    detectedGroup: String(parsed.detectedGroup || (submission ? submission.groupName : "") || "").trim().slice(0, 60),
    submission: submission
  };
}

/**
 * Phản hồi GET đơn giản giúp kiểm tra nhanh Web App và trạng thái GEMINI_API_KEY.
 */
function doGet() {
  const props = PropertiesService.getScriptProperties();
  const hasGeminiKey = Boolean((props.getProperty("GEMINI_API_KEY") || "").trim());
  return createJsonResponse({
    success: true,
    message: "DT Padlet Drive & Gemini AI Bridge đang hoạt động.",
    aiConfigured: hasGeminiKey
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
