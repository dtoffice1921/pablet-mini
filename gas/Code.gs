/**
 * DT Padlet — Cầu nối Google Drive & Trợ lý AI Gemini (Google Apps Script v2.0)
 *
 * Tính năng nổi bật:
 * - Lưu tệp đính kèm (Ảnh, PDF, DOCX, PPTX, XLSX) vào thư mục Google Drive của Thầy Lội.
 * - Cầu nối Gemini 3.5 Flash-Lite miễn phí, hỗ trợ ĐỌC TRỰC TIẾP NỘI DUNG TẤT CẢ CÁC TỆP ĐÍNH KÈM:
 *   + Ảnh (JPG, PNG, WEBP) & PDF: gửi trực tiếp đa phương thức cho Gemini đọc chữ, sơ đồ, hình vẽ.
 *   + PowerPoint (.pptx): tự giải nén đọc toàn bộ chữ từng slide + ghi chú thuyết trình (và ảnh slide nếu là slide ảnh Canva).
 *   + Word (.docx): tự giải nén đọc toàn bộ văn bản & bảng biểu.
 *   + Excel (.xlsx): tự giải nén đọc toàn bộ các trang tính & bảng dữ liệu.
 *   + Liên kết Google Docs / Google Slides / Google Sheets: tự xuất PDF qua DriveApp để Gemini đọc.
 *
 * Thư mục đích đã xác minh từ Google Drive (vanloinguyenag@gmail.com):
 * - Tên thư mục: Pablet Mini
 * - Đường dẫn: https://drive.google.com/drive/folders/1QQ2XWNvFLSOzf0tx3wnoPhKi8rAReKmI
 *
 * Cách cập nhật nhanh trên script.google.com (KHÔNG đổi URL cũ, KHÔNG cần cấp lại quyền mới):
 * 1. Dán toàn bộ tệp này vào Code.gs và bấm Lưu (Ctrl+S / Cmd+S).
 * 2. Chọn Triển khai (Deploy) -> Quản lý các bản triển khai (Manage deployments).
 * 3. Bấm biểu tượng cây bút (Chỉnh sửa) -> Phiên bản (Version): chọn "Phiên bản mới" (New version) -> Triển khai (Deploy).
 */

const FOLDER_ID = "1QQ2XWNvFLSOzf0tx3wnoPhKi8rAReKmI";
const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50MB lưu Drive
const MAX_AI_INLINE_BYTES = 10 * 1024 * 1024; // 10MB tối đa mỗi tệp binary gửi Gemini
const MAX_AI_TOTAL_INLINE_BYTES = 14 * 1024 * 1024; // 14MB tổng binary mỗi lượt gọi Gemini
const MAX_OFFICE_UNZIP_BYTES = 25 * 1024 * 1024; // 25MB tối đa giải nén Office
const MAX_DRIVE_FILES_PER_REQUEST = 6;
const MAX_EXTRACTED_TEXT_PER_FILE = 12000;
const MAX_TOTAL_EXTRACTED_TEXT = 28000;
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

const OFFICE_MIME_TO_EXT = {
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx"
};

const GOOGLE_APPS_PDF_EXPORTABLE = [
  "application/vnd.google-apps.document",
  "application/vnd.google-apps.presentation",
  "application/vnd.google-apps.spreadsheet"
];

/**
 * Nhận yêu cầu POST (Content-Type: text/plain) từ trình duyệt DT Padlet:
 * - action === "ai_chat": gọi Gemini API (kèm tự đọc nội dung tệp đính kèm từ trình duyệt hoặc Google Drive).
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

  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const fileId = file.getId();
  const isImage = mimeType.indexOf("image/") === 0;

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
 * Xử lý trò chuyện / kiểm tra bài nộp / kiểm duyệt với Trợ lý AI thông qua Gemini API.
 * Hỗ trợ đọc nội dung thực tế của tệp gửi trực tiếp (attachment) và danh sách tệp đã lưu trên Drive (driveFiles).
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
  const driveFiles = Array.isArray(payload.driveFiles) ? payload.driveFiles : [];

  if (!currentMessage && !attachment && !pendingFileMeta && driveFiles.length === 0) {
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

  const userParts = [];
  const extractedTextBlocks = [];
  const budget = {
    remainingInlineBytes: MAX_AI_TOTAL_INLINE_BYTES,
    remainingTextChars: MAX_TOTAL_EXTRACTED_TEXT
  };
  let inspectedDirectFile = false;

  // 1. Đọc tệp người dùng vừa chọn trực tiếp từ máy (Ảnh, PDF, PPTX, DOCX, XLSX)
  if (attachment && attachment.base64Data && attachment.mimeType) {
    const directName = String(attachment.fileName || (pendingFileMeta && pendingFileMeta.fileName) || "tep-dinh-kem");
    const directMime = String(attachment.mimeType || "").trim();
    const directExt = getOfficeExt(directName, directMime);

    if (AI_INLINE_MIME_TYPES.indexOf(directMime) !== -1) {
      const approxBytes = Math.floor((attachment.base64Data.length * 3) / 4);
      if (approxBytes <= MAX_AI_INLINE_BYTES && approxBytes <= budget.remainingInlineBytes) {
        userParts.push({
          text: "[Tệp đính kèm gửi trực tiếp: " + directName + "]:"
        });
        userParts.push({
          inline_data: {
            mime_type: directMime,
            data: attachment.base64Data
          }
        });
        budget.remainingInlineBytes -= approxBytes;
        inspectedDirectFile = true;
      }
    } else if (directExt) {
      try {
        const rawBytes = Utilities.base64Decode(attachment.base64Data);
        if (rawBytes.length <= MAX_OFFICE_UNZIP_BYTES) {
          const officeBlob = Utilities.newBlob(rawBytes, directMime, directName);
          const officeRes = extractOfficeContentFromBlob(officeBlob, directExt, budget);
          if (officeRes.text) {
            extractedTextBlocks.push(
              "=== NỘI DUNG TỆP ĐÍNH KÈM \"" + directName + "\" ===\n" + officeRes.text
            );
            inspectedDirectFile = true;
          }
          for (let imgIdx = 0; imgIdx < officeRes.images.length; imgIdx++) {
            const imgItem = officeRes.images[imgIdx];
            userParts.push({
              text: "[Hình ảnh trích từ trang chiếu tệp \"" + directName + "\" (" + imgItem.name + ")]:"
            });
            userParts.push({
              inline_data: {
                mime_type: imgItem.mimeType,
                data: imgItem.base64Data
              }
            });
            inspectedDirectFile = true;
          }
        }
      } catch (directErr) {
        extractedTextBlocks.push(
          "[Lưu ý: Không thể giải nén tệp Office \"" + directName + "\": " + directErr.message + "]"
        );
      }
    }
  }

  // 2. Đọc nội dung các tệp đã lưu trên Google Drive (từ các thẻ bài đăng của học sinh/nhóm)
  const seenFileIds = {};
  const maxDriveCount = Math.min(driveFiles.length, MAX_DRIVE_FILES_PER_REQUEST);
  for (let d = 0; d < maxDriveCount; d++) {
    const entry = driveFiles[d];
    if (!entry) continue;
    const fileId = entry.fileId || extractDriveFileIdFromUrl(entry.fileUrl || entry.linkUrl || "");
    if (!fileId || seenFileIds[fileId]) continue;
    seenFileIds[fileId] = true;

    const labelTitle = entry.postTitle ? ' (từ thẻ "' + entry.postTitle + '")' : "";
    const fallbackName = String(entry.fileName || "tep-dinh-kem");

    try {
      const readRes = readDriveFileForAi(fileId, fallbackName, budget);
      if (readRes.text) {
        extractedTextBlocks.push(
          '=== NỘI DUNG TỆP "' + readRes.fileName + '"' + labelTitle + " ===\n" + readRes.text
        );
      }
      for (let pIdx = 0; pIdx < readRes.inlineParts.length; pIdx++) {
        const partItem = readRes.inlineParts[pIdx];
        userParts.push({
          text: '[Tệp "' + partItem.label + '"' + labelTitle + "]:"
        });
        userParts.push({
          inline_data: {
            mime_type: partItem.mimeType,
            data: partItem.base64Data
          }
        });
      }
      if (!readRes.text && readRes.inlineParts.length === 0 && readRes.note) {
        extractedTextBlocks.push(
          '[Tệp "' + readRes.fileName + '"' + labelTitle + ": " + readRes.note + "]"
        );
      }
    } catch (driveErr) {
      extractedTextBlocks.push(
        '[Tệp "' + fallbackName + '"' + labelTitle + ": Không thể đọc từ Drive (" + driveErr.message + ")]"
      );
    }
  }

  let promptText = currentMessage;
  if (pendingFileMeta && pendingFileMeta.fileName) {
    const canRead = inspectedDirectFile || pendingFileMeta.canInspectContent === true;
    const fileInfoLine =
      "[Tệp đính kèm: " +
      pendingFileMeta.fileName +
      " | Loại: " +
      (pendingFileMeta.fileType || "tệp") +
      (pendingFileMeta.sizeText ? " | Dung lượng: " + pendingFileMeta.sizeText : "") +
      (canRead
        ? " | ĐÃ ĐỌC ĐƯỢC NỘI DUNG BÊN TRONG TỆP — hãy nhận xét cụ thể dựa trên nội dung thực tế vừa trích xuất/hiển thị.]"
        : " | Lưu ý: Tệp quá lớn hoặc không đọc được nội dung bên trong, hãy dựa vào tên tệp và mô tả.]");
    promptText = promptText ? fileInfoLine + "\n" + promptText : fileInfoLine + "\nNgười dùng vừa gửi tệp này.";
  }

  if (extractedTextBlocks.length > 0) {
    promptText =
      (promptText ? promptText + "\n\n" : "") +
      "[NỘI DUNG THỰC TẾ ĐÃ ĐỌC TỪ CÁC TỆP ĐÍNH KÈM — HÃY ĐỌC KỸ ĐỂ NHẬN XÉT CỤ THỂ]:\n\n" +
      extractedTextBlocks.join("\n\n");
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
      maxOutputTokens: 2048,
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
 * Đọc tệp từ Google Drive theo fileId để gửi cho Gemini:
 * - Ảnh / PDF -> inline_data đa phương thức
 * - Google Docs / Slides / Sheets -> xuất PDF -> inline_data
 * - PPTX / DOCX / XLSX -> giải nén XML đọc toàn bộ chữ (và ảnh trong slide nếu PPTX thuần ảnh)
 * - Tệp văn bản (TXT/CSV/MD/JSON) -> đọc chuỗi UTF-8
 */
function readDriveFileForAi(fileId, fallbackName, budget) {
  const file = DriveApp.getFileById(fileId);
  const realName = file.getName() || fallbackName;
  const mimeType = String(file.getMimeType() || "").trim();
  const result = {
    fileName: realName,
    text: "",
    inlineParts: [],
    note: ""
  };

  // 1. Tài liệu Google Workspace gốc (Google Docs / Slides / Sheets) -> xuất PDF
  if (GOOGLE_APPS_PDF_EXPORTABLE.indexOf(mimeType) !== -1) {
    const pdfBlob = file.getAs("application/pdf");
    const pdfBytes = pdfBlob.getBytes();
    if (pdfBytes.length <= MAX_AI_INLINE_BYTES && pdfBytes.length <= budget.remainingInlineBytes) {
      result.inlineParts.push({
        label: realName + " (PDF)",
        mimeType: "application/pdf",
        base64Data: Utilities.base64Encode(pdfBytes)
      });
      budget.remainingInlineBytes -= pdfBytes.length;
    } else {
      result.note = "Tài liệu Google quá dung lượng giới hạn gửi AI.";
    }
    return result;
  }

  const fileSize = file.getSize();

  // 2. Ảnh hoặc PDF gửi trực tiếp đa phương thức
  if (AI_INLINE_MIME_TYPES.indexOf(mimeType) !== -1 || mimeType === "image/gif") {
    if (fileSize > MAX_AI_INLINE_BYTES) {
      result.note = "Tệp ảnh/PDF lớn hơn 10MB nên không gửi trực tiếp được.";
      return result;
    }
    const blob = file.getBlob();
    const bytes = blob.getBytes();
    if (bytes.length <= MAX_AI_INLINE_BYTES && bytes.length <= budget.remainingInlineBytes) {
      result.inlineParts.push({
        label: realName,
        mimeType: mimeType === "image/gif" ? "image/png" : mimeType,
        base64Data: Utilities.base64Encode(bytes)
      });
      budget.remainingInlineBytes -= bytes.length;
    } else {
      result.note = "Đã đạt giới hạn dung lượng tệp đính kèm trong một lượt đọc.";
    }
    return result;
  }

  // 3. Tệp Office OpenXML (.pptx, .docx, .xlsx)
  const officeExt = getOfficeExt(realName, mimeType);
  if (officeExt) {
    if (fileSize > MAX_OFFICE_UNZIP_BYTES) {
      result.note = "Tệp Office lớn hơn 25MB nên không thể giải nén đọc trực tiếp.";
      return result;
    }
    const blob = file.getBlob();
    const officeRes = extractOfficeContentFromBlob(blob, officeExt, budget);
    result.text = officeRes.text;
    for (let i = 0; i < officeRes.images.length; i++) {
      const img = officeRes.images[i];
      result.inlineParts.push({
        label: realName + " - " + img.name,
        mimeType: img.mimeType,
        base64Data: img.base64Data
      });
    }
    if (!result.text && result.inlineParts.length === 0) {
      result.note = "Tệp Office không có chữ đọc được.";
    }
    return result;
  }

  // 4. Tệp văn bản thuần (txt, csv, md, json, html)
  const lower = realName.toLowerCase();
  if (
    mimeType.indexOf("text/") === 0 ||
    /\.(txt|csv|md|json|html|xml)$/i.test(lower)
  ) {
    if (fileSize <= 2 * 1024 * 1024 && budget.remainingTextChars > 0) {
      const rawText = file.getBlob().getDataAsString("UTF-8") || "";
      const takeLen = Math.min(rawText.length, MAX_EXTRACTED_TEXT_PER_FILE, budget.remainingTextChars);
      result.text = rawText.slice(0, takeLen).trim();
      budget.remainingTextChars -= result.text.length;
    }
    return result;
  }

  result.note = "Định dạng tệp (" + mimeType + ") chưa hỗ trợ đọc nội dung trực tiếp.";
  return result;
}

/**
 * Xác định loại tệp Office (pptx / docx / xlsx) từ tên tệp hoặc MIME type.
 */
function getOfficeExt(fileName, mimeType) {
  if (mimeType && OFFICE_MIME_TO_EXT[mimeType]) {
    return OFFICE_MIME_TO_EXT[mimeType];
  }
  const lower = String(fileName || "").toLowerCase();
  if (/\.pptx$/.test(lower)) return "pptx";
  if (/\.docx$/.test(lower)) return "docx";
  if (/\.xlsx$/.test(lower)) return "xlsx";
  return "";
}

/**
 * Giải nén tệp PPTX / DOCX / XLSX bằng Utilities.unzip và trích xuất nội dung tiếng Việt chuẩn UTF-8.
 */
function extractOfficeContentFromBlob(blob, ext, budget) {
  const zipBlob = Utilities.newBlob(blob.getBytes(), "application/zip", "office.zip");
  const unzipped = Utilities.unzip(zipBlob);
  let extractedText = "";
  const images = [];

  if (ext === "pptx") {
    extractedText = extractPptxTextFromEntries(unzipped);
    // Nếu PPTX gần như không có chữ (ví dụ: học sinh xuất slide từ Canva dạng ảnh chèn vào PPTX)
    // -> trích xuất tối đa 2 ảnh đại diện trong ppt/media/ để Gemini nhìn trực tiếp!
    if (extractedText.replace(/\s+/g, "").length < 150 && budget.remainingInlineBytes > 256 * 1024) {
      const mediaEntries = [];
      for (let i = 0; i < unzipped.length; i++) {
        const name = String(unzipped[i].getName() || "");
        if (/^ppt\/media\/.*\.(png|jpe?g|webp)$/i.test(name)) {
          mediaEntries.push(unzipped[i]);
        }
      }
      mediaEntries.sort(function (a, b) {
        return getTrailingNumber(a.getName()) - getTrailingNumber(b.getName());
      });
      for (let m = 0; m < mediaEntries.length && images.length < 2; m++) {
        const entry = mediaEntries[m];
        const imgBytes = entry.getBytes();
        if (imgBytes.length > 0 && imgBytes.length <= 3 * 1024 * 1024 && imgBytes.length <= budget.remainingInlineBytes) {
          const lowerName = String(entry.getName() || "").toLowerCase();
          const imgMime = /\.png$/.test(lowerName)
            ? "image/png"
            : /\.webp$/.test(lowerName)
            ? "image/webp"
            : "image/jpeg";
          images.push({
            name: lowerName.split("/").pop() || "slide-image",
            mimeType: imgMime,
            base64Data: Utilities.base64Encode(imgBytes)
          });
          budget.remainingInlineBytes -= imgBytes.length;
        }
      }
    }
  } else if (ext === "docx") {
    extractedText = extractDocxTextFromEntries(unzipped);
  } else if (ext === "xlsx") {
    extractedText = extractXlsxTextFromEntries(unzipped);
  }

  if (extractedText && budget.remainingTextChars > 0) {
    const limit = Math.min(MAX_EXTRACTED_TEXT_PER_FILE, budget.remainingTextChars);
    if (extractedText.length > limit) {
      extractedText = extractedText.slice(0, limit) + "\n...(nội dung tệp còn dài, đã rút gọn)";
    }
    budget.remainingTextChars -= extractedText.length;
  } else if (budget.remainingTextChars <= 0) {
    extractedText = "";
  }

  return {
    text: extractedText,
    images: images
  };
}

/**
 * Đọc toàn bộ slide và ghi chú thuyết trình từ các tệp XML trong .pptx.
 */
function extractPptxTextFromEntries(entries) {
  const slides = [];
  const notesMap = {};

  for (let i = 0; i < entries.length; i++) {
    const name = String(entries[i].getName() || "");
    const slideMatch = name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
    if (slideMatch) {
      slides.push({ num: parseInt(slideMatch[1], 10), blob: entries[i] });
      continue;
    }
    const noteMatch = name.match(/^ppt\/notesSlides\/notesSlide(\d+)\.xml$/i);
    if (noteMatch) {
      notesMap[parseInt(noteMatch[1], 10)] = entries[i];
    }
  }

  slides.sort(function (a, b) {
    return a.num - b.num;
  });

  const parts = [];
  for (let s = 0; s < slides.length; s++) {
    const slideObj = slides[s];
    const xml = slideObj.blob.getDataAsString("UTF-8") || "";
    const slideText = extractPptxXmlParagraphs(xml);
    let block = "[Slide " + slideObj.num + "]: " + (slideText || "(Slide hình ảnh / không có chữ)");

    if (notesMap[slideObj.num]) {
      const noteXml = notesMap[slideObj.num].getDataAsString("UTF-8") || "";
      const noteText = extractPptxXmlParagraphs(noteXml);
      if (noteText) {
        block += "\n  (Ghi chú thuyết trình: " + noteText + ")";
      }
    }
    parts.push(block);
  }

  return parts.join("\n");
}

function extractPptxXmlParagraphs(xml) {
  const paraRegex = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/gi;
  const textRegex = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi;
  const lines = [];
  let pMatch;

  while ((pMatch = paraRegex.exec(xml)) !== null) {
    const pContent = pMatch[1];
    const runs = [];
    let tMatch;
    textRegex.lastIndex = 0;
    while ((tMatch = textRegex.exec(pContent)) !== null) {
      runs.push(decodeXmlEntities(tMatch[1]));
    }
    const line = runs.join("").replace(/\s+/g, " ").trim();
    if (line) lines.push(line);
  }

  return lines.join(" | ");
}

/**
 * Đọc toàn bộ văn bản & bảng biểu từ word/document.xml trong .docx.
 */
function extractDocxTextFromEntries(entries) {
  let docXml = "";
  for (let i = 0; i < entries.length; i++) {
    const name = String(entries[i].getName() || "");
    if (/^word\/document\.xml$/i.test(name)) {
      docXml = entries[i].getDataAsString("UTF-8") || "";
      break;
    }
  }
  if (!docXml) return "";
  return extractDocxXmlParagraphs(docXml);
}

function extractDocxXmlParagraphs(xml) {
  const cleaned = String(xml || "")
    .replace(/<w:tab\b[^>]*\/>/gi, "\t")
    .replace(/<w:br\b[^>]*\/>/gi, "\n");
  const paraRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
  const textRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
  const lines = [];
  let pMatch;

  while ((pMatch = paraRegex.exec(cleaned)) !== null) {
    const pContent = pMatch[1];
    const runs = [];
    let tMatch;
    textRegex.lastIndex = 0;
    while ((tMatch = textRegex.exec(pContent)) !== null) {
      runs.push(decodeXmlEntities(tMatch[1]));
    }
    const line = runs.join("").replace(/[ \t]+/g, " ").trim();
    if (line) lines.push(line);
  }

  return lines.join("\n");
}

/**
 * Đọc toàn bộ các trang tính & bảng dữ liệu từ .xlsx.
 */
function extractXlsxTextFromEntries(entries) {
  let sharedStringsXml = "";
  const sheets = [];

  for (let i = 0; i < entries.length; i++) {
    const name = String(entries[i].getName() || "");
    if (/^xl\/sharedStrings\.xml$/i.test(name)) {
      sharedStringsXml = entries[i].getDataAsString("UTF-8") || "";
    } else {
      const sheetMatch = name.match(/^xl\/worksheets\/sheet(\d+)\.xml$/i);
      if (sheetMatch) {
        sheets.push({ num: parseInt(sheetMatch[1], 10), blob: entries[i] });
      }
    }
  }

  const sharedStrings = parseXlsxSharedStrings(sharedStringsXml);
  sheets.sort(function (a, b) {
    return a.num - b.num;
  });

  const output = [];
  for (let s = 0; s < sheets.length; s++) {
    const sheetXml = sheets[s].blob.getDataAsString("UTF-8") || "";
    const rowsText = parseXlsxSheetXml(sheetXml, sharedStrings);
    if (rowsText) {
      output.push("[Trang tính " + sheets[s].num + "]:\n" + rowsText);
    }
  }

  return output.join("\n\n");
}

function parseXlsxSharedStrings(xml) {
  if (!xml) return [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
  const list = [];
  let siMatch;

  while ((siMatch = siRegex.exec(xml)) !== null) {
    const siBody = siMatch[1];
    const parts = [];
    let tMatch;
    tRegex.lastIndex = 0;
    while ((tMatch = tRegex.exec(siBody)) !== null) {
      parts.push(decodeXmlEntities(tMatch[1]));
    }
    list.push(parts.join(""));
  }
  return list;
}

function parseXlsxSheetXml(xml, sharedStrings) {
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
  const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/gi;
  const rows = [];
  let rowMatch;

  while ((rowMatch = rowRegex.exec(xml)) !== null && rows.length < 120) {
    const rowBody = rowMatch[1];
    const cells = [];
    let cMatch;
    cellRegex.lastIndex = 0;
    while ((cMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cMatch[1] || "";
      const body = cMatch[2] || "";
      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const cellType = typeMatch ? typeMatch[1] : "";
      let val = "";

      if (cellType === "s") {
        const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        const idx = vMatch ? parseInt(vMatch[1], 10) : -1;
        val = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : "";
      } else if (cellType === "inlineStr") {
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
        const parts = [];
        let tMatch;
        while ((tMatch = tRegex.exec(body)) !== null) {
          parts.push(decodeXmlEntities(tMatch[1]));
        }
        val = parts.join("");
      } else {
        const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        val = vMatch ? decodeXmlEntities(vMatch[1]) : "";
      }

      val = String(val || "").replace(/\s+/g, " ").trim();
      if (val) cells.push(val);
    }
    if (cells.length > 0) {
      rows.push(cells.join(" | "));
    }
  }
  return rows.join("\n");
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) {
      return String.fromCharCode(parseInt(hex, 16));
    })
    .replace(/&#(\d+);/g, function (_, dec) {
      return String.fromCharCode(parseInt(dec, 10));
    });
}

function getTrailingNumber(name) {
  const m = String(name || "").match(/(\d+)(?=\.[^.]+$)/);
  return m ? parseInt(m[1], 10) : 999999;
}

/**
 * Trích xuất Google Drive File ID từ các dạng đường dẫn Drive / Docs / Slides / Sheets / lh3.
 */
function extractDriveFileIdFromUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";

  const patterns = [
    /lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]{15,})/i,
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{15,})/i,
    /docs\.google\.com\/(?:document|presentation|spreadsheets)\/d\/([a-zA-Z0-9_-]{15,})/i,
    /[?&]id=([a-zA-Z0-9_-]{15,})/i
  ];
  for (let i = 0; i < patterns.length; i++) {
    const m = raw.match(patterns[i]);
    if (m && m[1]) return m[1];
  }
  return "";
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
 * Tạo System Prompt cho Trợ lý AI của Thầy Lội dựa trên ngữ cảnh từng bảng và chế độ gọi.
 */
function buildAiSystemInstruction(boardContext, pendingFileMeta) {
  const title = String(boardContext.title || "DT Padlet").trim();
  const desc = String(boardContext.description || "").trim();
  const customPrompt = String(boardContext.aiPrompt || "").trim();
  const userName = String(boardContext.userName || "").trim();
  const sections = Array.isArray(boardContext.sections) ? boardContext.sections : [];
  const mode = String(boardContext.mode || "").trim().toLowerCase();
  const isReviewOrModeration = mode === "review" || mode === "moderate";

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

  if (!isReviewOrModeration) {
    lines.push("");
    lines.push("QUY TẮC XỬ LÝ KHI HỌC SINH HỎI BÀI HOẶC GỬI TỆP NỘP BÀI:");
    lines.push("1. Nếu người dùng chỉ hỏi kiến thức/bài tập hoặc hỏi nhận xét bài trên bảng (không có tệp mới chờ nộp): trả lời tận tình, súc tích dựa trên dữ liệu và nội dung tệp đã đọc được.");
    lines.push("2. Khi có tệp mới gửi để nộp lên bảng: " + (hasFile ? "HIỆN ĐANG CÓ TỆP CHỜ NỘP (" + pendingFileMeta.fileName + ")." : "Hiện chưa có tệp mới chờ nộp."));
    lines.push("   - Hãy nhận xét cụ thể, khích lệ về nội dung thực tế bên trong tệp/ảnh/slide/tài liệu đã đọc được.");
    lines.push("   - Kiểm tra xem học sinh ĐÃ ĐỀ CẬP NHÓM CỦA MÌNH CHƯA (trong tin nhắn hiện tại, lịch sử chat, hoặc tên tài khoản đang đăng nhập có ghi rõ nhóm/tổ/tên cột).");
    lines.push("   - QUAN TRỌNG: Nếu học sinh CHƯA đề cập mình thuộc nhóm nào -> BẮT BUỘC đặt needsGroup = true, và trong câu trả lời (reply) phải nhận xét ngắn về bài rồi HỎI RÕ học sinh thuộc nhóm nào để đăng đúng nhóm/cột" + (sections.length > 0 ? " (gợi ý các cột hiện có trên bảng)." : "."));
    lines.push("   - Nếu học sinh ĐÃ đề cập nhóm (hoặc vừa trả lời tên nhóm) -> đặt needsGroup = false, điền chính xác groupName, chọn đúng sectionId khớp với danh sách cột của bảng (nếu có cột), và điền sẵn submission (title <= 120 ký tự có kèm tên nhóm, content tóm tắt/mô tả bài làm, sectionId, groupName, ready = true). Trong reply nhắc học sinh kiểm tra bản xem trước và bấm nút 'Xác nhận nộp bài'.");
    lines.push("   - Nếu bảng có cột nhưng không có cột nào khớp hoàn toàn với nhóm học sinh nói, chọn cột gần đúng nhất hoặc để sectionId = \"\" để học sinh tự chọn ở bản xem trước.");
  }

  lines.push("");
  lines.push("ĐỊNH DẠNG JSON BẮT BUỘC TRẢ VỀ (chỉ trả JSON thuần, không bọc markdown):");
  lines.push("{");
  lines.push('  "reply": "Câu trả lời tiếng Việt (có thể xuống dòng bằng \\n)",');
  lines.push('  "needsGroup": false,');
  lines.push('  "detectedGroup": "",');
  lines.push('  "submission": null hoặc {');
  lines.push('    "ready": true,');
  lines.push('    "title": "Tiêu đề bài đăng gợi ý hoặc mã hành động nếu ở chế độ quản trị/chấm bài",');
  lines.push('    "content": "Mô tả ngắn hoặc nhận xét tóm tắt",');
  lines.push('    "sectionId": "id chính xác của cột từ danh sách trên hoặc chuỗi rỗng",');
  lines.push('    "groupName": "Tên nhóm hoặc tham số bổ sung"');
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
      groupName: String(parsed.submission.groupName || parsed.detectedGroup || "").trim().slice(0, 120)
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
    version: "2.0",
    message: "DT Padlet Drive & Gemini AI Bridge v2.0 (Đọc trực tiếp Ảnh, PDF, PPTX, DOCX, XLSX, Google Docs/Slides/Sheets) đang hoạt động.",
    aiConfigured: hasGeminiKey,
    capabilities: {
      driveFileReader: true,
      officeExtract: ["pptx", "docx", "xlsx"],
      multimodal: ["image", "pdf", "google_apps"]
    }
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
