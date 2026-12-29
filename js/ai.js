import {
  GAS_UPLOAD_URL,
  AI_ASSISTANT_CONFIG,
  isDriveUploadConfigured
} from "./config.js?v=31";
import {
  validateAttachmentFile,
  readFileAsBase64,
  uploadFileToDrive,
  formatFileSize
} from "./drive.js?v=31";

/**
 * Chuẩn hóa chuỗi tiếng Việt (bỏ dấu, chữ thường) để so khớp tên nhóm / tên cột chính xác.
 */
function normalizeVi(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Tìm cột (section) khớp nhất với nội dung văn bản (tên nhóm, tin nhắn hoặc tên tài khoản).
 */
export function matchSectionByText(text, sections) {
  if (!text || !Array.isArray(sections) || sections.length === 0) return null;
  const normText = normalizeVi(text);
  if (!normText) return null;

  // 1. Khớp chính xác tên cột trong văn bản
  for (const sec of sections) {
    const normTitle = normalizeVi(sec.title);
    if (!normTitle) continue;
    if (normText === normTitle || normText.includes(normTitle)) {
      return sec;
    }
  }

  // 2. Khớp số nhóm/tổ (ví dụ "nhóm 2", "tổ 2", "n2", "group 2", hoặc chỉ gõ "2")
  const numMatch = normText.match(/(?:nhom|to|group|team|n)\s*0*(\d+)/) || (/^0*(\d+)$/.test(normText) ? normText.match(/^0*(\d+)$/) : null);
  if (numMatch) {
    const targetNum = numMatch[1];
    for (const sec of sections) {
      const secNorm = normalizeVi(sec.title);
      const secNumMatch = secNorm.match(/(?:nhom|to|group|team|n)?\s*0*(\d+)/);
      if (secNumMatch && secNumMatch[1] === targetNum) {
        return sec;
      }
    }
  }

  return null;
}

/**
 * Nén ảnh nhẹ hơn dành riêng cho bước gửi sang Gemini AI phân tích nhanh.
 */
function compressImageForAi(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không thể đọc ảnh để gửi trợ lý AI."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Ảnh không hợp lệ."));
      img.onload = () => {
        const maxWidth = AI_ASSISTANT_CONFIG.maxAiImageWidth || 1200;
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
          reject(new Error("Trình duyệt không hỗ trợ xử lý ảnh."));
          return;
        }

        const outputMime = file.type === "image/webp" ? "image/webp" : "image/jpeg";
        if (outputMime === "image/jpeg") {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, targetWidth, targetHeight);
        }
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

        const dataUrl = canvas.toDataURL(outputMime, AI_ASSISTANT_CONFIG.aiImageQuality || 0.72);
        resolve({
          base64Data: dataUrl.split(",")[1],
          mimeType: outputMime
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

const MAX_INLINE_OFFICE_BYTES = 12 * 1024 * 1024; // 12MB gửi Apps Script giải nén đọc nội dung Office
const OFFICE_MIME_MAP = {
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

/**
 * Trích xuất Google Drive File ID từ URL (Drive, Docs, Slides, Sheets, lh3).
 */
export function extractDriveFileId(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  const patterns = [
    /lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]{15,})/i,
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{15,})/i,
    /docs\.google\.com\/(?:document|presentation|spreadsheets)\/d\/([a-zA-Z0-9_-]{15,})/i,
    /[?&]id=([a-zA-Z0-9_-]{15,})/i
  ];
  for (const rx of patterns) {
    const m = raw.match(rx);
    if (m && m[1]) return m[1];
  }
  return "";
}

/**
 * Thu thập danh sách tệp đính kèm trên Google Drive từ các thẻ bài đăng để gửi Apps Script đọc nội dung.
 * Ưu tiên tệp tài liệu sản phẩm (PPTX/PDF/DOCX/XLSX/Docs/Slides) trước, sau đó đến hình ảnh.
 */
function collectDriveFilesFromPosts(posts, maxCount = 6, skipPostIds = null) {
  const list = Array.isArray(posts) ? posts : [];
  const docs = [];
  const images = [];
  const seenIds = new Set();

  for (const p of list) {
    if (!p || (skipPostIds && skipPostIds.has(p.id))) continue;
    const candidates = [
      { url: p.fileUrl, name: p.fileName || p.title || "tep-dinh-kem", type: p.fileType || "document" },
      { url: p.linkUrl, name: p.title || "lien-ket-drive", type: "document" }
    ];
    for (const c of candidates) {
      const fid = extractDriveFileId(c.url);
      if (!fid || seenIds.has(fid)) continue;
      seenIds.add(fid);
      const item = {
        fileId: fid,
        fileUrl: c.url,
        fileName: c.name,
        fileType: c.type,
        postTitle: p.title || ""
      };
      if (c.type === "image") images.push(item);
      else docs.push(item);
    }
  }

  return [...docs, ...images].slice(0, maxCount);
}

/**
 * Chuẩn bị dữ liệu đính kèm gửi lên Gemini qua Google Apps Script.
 * Hỗ trợ đọc nội dung trực tiếp cho Ảnh, PDF, PPTX, DOCX và XLSX.
 */
async function prepareAttachmentForAi(file, category) {
  const meta = {
    fileName: file.name,
    fileType: category,
    sizeText: formatFileSize(file.size),
    canInspectContent: false
  };

  if (category === "image") {
    const compressed = await compressImageForAi(file);
    meta.canInspectContent = true;
    return {
      attachment: {
        ...compressed,
        fileName: file.name
      },
      pendingFileMeta: meta
    };
  }

  const lowerName = file.name.toLowerCase();
  const isPdf = file.type === "application/pdf" || lowerName.endsWith(".pdf");
  if (isPdf && file.size <= AI_ASSISTANT_CONFIG.maxInlinePdfBytes) {
    const encoded = await readFileAsBase64(file);
    meta.canInspectContent = true;
    return {
      attachment: {
        base64Data: encoded.base64Data,
        mimeType: "application/pdf",
        fileName: file.name
      },
      pendingFileMeta: meta
    };
  }

  const officeExt = lowerName.endsWith(".pptx")
    ? "pptx"
    : lowerName.endsWith(".docx")
    ? "docx"
    : lowerName.endsWith(".xlsx")
    ? "xlsx"
    : "";
  if (officeExt && file.size <= MAX_INLINE_OFFICE_BYTES) {
    const encoded = await readFileAsBase64(file);
    meta.canInspectContent = true;
    return {
      attachment: {
        base64Data: encoded.base64Data,
        mimeType: file.type || OFFICE_MIME_MAP[officeExt],
        fileName: file.name
      },
      pendingFileMeta: meta
    };
  }

  return {
    attachment: null,
    pendingFileMeta: meta
  };
}

/**
 * Gửi yêu cầu trò chuyện / chấm bài tới cầu nối Google Apps Script -> Gemini API.
 */
async function requestAiChat({ message, messages, boardContext, attachment, pendingFileMeta, driveFiles = [] }) {
  if (!isDriveUploadConfigured()) {
    throw new Error("Chưa cấu hình đường dẫn Google Apps Script (GAS_UPLOAD_URL) trong tệp js/config.js.");
  }

  let response;
  try {
    response = await fetch(GAS_UPLOAD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        action: "ai_chat",
        message,
        messages,
        boardContext,
        attachment,
        pendingFileMeta,
        driveFiles: Array.isArray(driveFiles) && driveFiles.length > 0 ? driveFiles : undefined
      })
    });
  } catch (_) {
    throw new Error("Không thể kết nối mạng tới Trợ lý AI. Bạn vui lòng kiểm tra Internet và thử lại.");
  }

  if (!response.ok) {
    throw new Error(`Máy chủ Trợ lý AI phản hồi lỗi (mã ${response.status}).`);
  }

  let json;
  try {
    json = await response.json();
  } catch (_) {
    throw new Error("Phản hồi từ Google Apps Script không hợp lệ. Hãy chắc chắn đã cập nhật Code.gs và triển khai phiên bản Web App mới.");
  }

  if (!json || !json.success || !json.data) {
    throw new Error(json?.error || "Trợ lý AI không thể xử lý yêu cầu lúc này.");
  }

  return json.data;
}

/**
 * Định dạng văn bản trả lời an toàn (chống XSS, hỗ trợ in đậm **...** và xuống dòng).
 */
function formatAiRichText(rawText) {
  const escaped = String(rawText || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  return escaped
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(?<!\*)\*([^*\n]+?)\*(?!\*)/g, "<em>$1</em>")
    .replace(/\n/g, "<br>");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripExtension(name) {
  return String(name || "Bài nộp").replace(/\.[^/.]+$/, "").trim() || "Bài nộp";
}

function ensureGroupInTitle(title, groupName) {
  const cleanTitle = String(title || "").trim();
  const cleanGroup = String(groupName || "").trim();
  if (!cleanGroup) return cleanTitle;
  if (!cleanTitle) return `${cleanGroup} - Bài nộp`;
  if (normalizeVi(cleanTitle).includes(normalizeVi(cleanGroup))) {
    return cleanTitle;
  }
  return `${cleanGroup} - ${cleanTitle}`.slice(0, 140);
}

/**
 * Tổng hợp danh sách các bài đăng thực tế đang có trên bảng (phân theo cột/nhóm)
 * để Trợ lý AI có thể kiểm tra chính xác nhóm nào đã nộp, chưa nộp, danh sách thành viên, tệp đính kèm...
 */
function buildBoardPostsSummary(sections, posts, boardTitle = "", options = {}) {
  const safeSections = Array.isArray(sections) ? sections : [];
  const safePosts = Array.isArray(posts) ? posts : [];
  const MAX_CHARS = typeof options.maxChars === "number" ? options.maxChars : 32000;
  const PER_POST_CHARS = typeof options.perPostChars === "number" ? options.perPostChars : 800;

  const getExtTag = (p) => {
    if (!p.fileName) return "";
    const ext = (String(p.fileName).split(".").pop() || "").toUpperCase();
    return ext ? `${ext}` : (p.fileType === "image" ? "Ảnh" : "Tài liệu");
  };

  const formatPostLine = (p, indexInCol) => {
    const parts = [];
    const prefix = typeof indexInCol === "number" ? `[Thẻ #${indexInCol + 1}] ` : "";
    const authorTag = p.authorIsAdmin ? `${p.authorName} (Giáo viên)` : p.authorName;
    parts.push(`${prefix}"${p.title || "(Không tiêu đề)"}" — Tác giả: ${authorTag}`);
    if (p.fileName) {
      parts.push(`Tệp đính kèm: ${p.fileName} (${p.fileType === "image" ? "Ảnh" : `Tài liệu ${getExtTag(p)}`})`);
    } else if (p.linkUrl) {
      parts.push(`Liên kết: ${p.linkUrl}`);
    } else {
      parts.push("Không có tệp đính kèm");
    }
    if (p.content) {
      const compactContent = String(p.content).replace(/\s+/g, " ").trim().slice(0, PER_POST_CHARS);
      parts.push(`Nội dung: ${compactContent}`);
    }
    if (p.aiReviewStatus === "pass") {
      parts.push("AI hiện đánh giá: Đạt");
    } else if (p.aiReviewStatus === "needs_revision") {
      parts.push("AI hiện đánh giá: Cần bổ sung");
    }
    if (p.approvalStatus === "pending") {
      parts.push("Trạng thái: Chờ duyệt");
    }
    if (typeof p.grade === "number") {
      parts.push(`Điểm: ${p.grade}/10`);
    }
    return `  * ${parts.join(" | ")}`;
  };

  const boardLabel = boardTitle ? ` "${boardTitle}"` : "";
  const heading = options.heading || `[DỮ LIỆU THỰC TẾ CÁC BÀI ĐĂNG ĐANG MỞ TRÊN BẢNG HIỆN TẠI${boardLabel} — Tổng cộng: ${safePosts.length} bài đăng]:`;
  const lines = [
    heading,
    "(Hãy đọc kỹ nội dung thực tế của từng nhóm dưới đây để đưa ra nhận xét cụ thể, sát với bài làm của các nhóm.)"
  ];

  if (safePosts.length === 0) {
    lines.push("- Hiện bảng chưa có bài đăng nào.");
    return lines.join("\n");
  }

  if (safeSections.length > 0) {
    const firstId = safeSections[0].id;
    const validIds = new Set(safeSections.map((s) => s.id));
    const grouped = new Map(safeSections.map((s) => [s.id, []]));

    for (const p of safePosts) {
      const targetId = validIds.has(p.sectionId) ? p.sectionId : firstId;
      grouped.get(targetId).push(p);
    }

    for (const sec of safeSections) {
      const colPosts = grouped.get(sec.id) || [];
      lines.push(`- Cột "${sec.title}" (id: "${sec.id}", ${colPosts.length} thẻ):`);
      if (colPosts.length === 0) {
        lines.push("  * (Chưa có bài đăng nào)");
      } else {
        colPosts.forEach((p, idx) => {
          lines.push(formatPostLine(p, idx));
        });
      }
    }
  } else {
    safePosts.forEach((p, idx) => {
      lines.push(formatPostLine(p, idx));
    });
  }

  const fullText = lines.join("\n");
  return fullText.length > MAX_CHARS
    ? fullText.slice(0, MAX_CHARS) + "\n...(danh sách bài đăng còn dài, đã rút gọn bớt)"
    : fullText;
}

/**
 * Nhận diện quy cách nộp bài thực tế của ĐA SỐ các nhóm trên CHÍNH BẢNG HIỆN TẠI.
 * Chỉ coi bảng là "bắt buộc nộp tệp tài liệu (PPTX/PDF/DOCX...)" khi đa số (>= 50% và >= 2 cột)
 * thực sự nộp tệp tài liệu, tránh áp nhầm tiêu chí bảng khác lên bảng nộp hoạt động dạng chữ/ảnh.
 */
function detectBoardProductPattern(allPosts) {
  const docExtCounts = new Map();
  const bySection = new Map();

  for (const p of allPosts) {
    if (p.authorIsAdmin) continue;
    const secKey = p.sectionId || "__no_section__";
    if (!bySection.has(secKey)) bySection.set(secKey, []);
    bySection.get(secKey).push(p);

    if (p.fileName && p.fileType === "document") {
      const ext = (String(p.fileName).split(".").pop() || "").toUpperCase();
      if (ext) docExtCounts.set(ext, (docExtCounts.get(ext) || 0) + 1);
    }
  }

  const activeGroupCols = bySection.size;
  let colsWithDoc = 0;
  let colsWithMultipleCards = 0;

  for (const colPosts of bySection.values()) {
    if (colPosts.length >= 2) colsWithMultipleCards += 1;
    if (colPosts.some((p) => p.fileType === "document")) {
      colsWithDoc += 1;
    }
  }

  const sortedExts = Array.from(docExtCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([ext, cnt]) => `${ext} (${cnt} bài)`)
    .join(", ");

  const requiresDocFile = activeGroupCols > 0 && colsWithDoc >= 2 && colsWithDoc * 2 >= activeGroupCols;

  if (requiresDocFile) {
    return {
      requiresDocFile: true,
      summary:
        colsWithMultipleCards >= 2
          ? `Quy cách phổ biến trên BẢNG NÀY (${colsWithDoc}/${activeGroupCols} nhóm): mỗi nhóm có thẻ danh sách thành viên và thẻ nộp tệp tài liệu sản phẩm (${sortedExts}).`
          : `Đa số các nhóm trên BẢNG NÀY (${colsWithDoc}/${activeGroupCols} nhóm) nộp tệp tài liệu sản phẩm: ${sortedExts}.`
    };
  }

  if (activeGroupCols >= 2) {
    return {
      requiresDocFile: false,
      summary:
        `Quy cách thực tế trên BẢNG NÀY: đa số các nhóm (${activeGroupCols - colsWithDoc}/${activeGroupCols} nhóm) nộp bài bằng nội dung chữ hoặc hình ảnh trực tiếp trên các thẻ hoạt động (KHÔNG bắt buộc phải có tệp PPTX/PDF/DOCX trừ khi hướng dẫn riêng của Thầy trên bảng này yêu cầu).`
    };
  }

  return { requiresDocFile: false, summary: "" };
}

/**
 * Dùng Trợ lý AI kiểm tra một bài đăng cụ thể của học sinh (khi HS bấm '+' nộp/sửa bài
 * hoặc khi Giáo viên bấm duyệt đơn lẻ / kiểm tra toàn bảng).
 * Trả về: { status: "pass" | "needs_revision", comment: string, shortNote: string }
 */
export async function reviewPostWithAi({ post, file = null, category = "", boardContext = {} }) {
  const sections = Array.isArray(boardContext.sections) ? boardContext.sections : [];
  const allPosts = Array.isArray(boardContext.posts) ? boardContext.posts : [];
  const targetSection = sections.find((s) => s.id === post.sectionId);
  const sectionLabel = targetSection ? targetSection.title : "(Chưa chia cột)";

  const colPosts = sections.length > 0 && post.sectionId
    ? allPosts.filter((p) => p.sectionId === post.sectionId)
    : [];
  const idxInCol = colPosts.findIndex((p) => p.id === post.id);
  const cardPositionLabel = colPosts.length > 0
    ? `Thẻ thứ ${idxInCol >= 0 ? idxInCol + 1 : colPosts.length} / tổng ${colPosts.length} thẻ trong cột "${sectionLabel}"`
    : "Bảng chưa chia cột";

  // Lọc các bài khác cùng cột/nhóm để AI thấy đủ bức tranh (ví dụ đã có bài Thành viên + các thẻ hoạt động/sản phẩm chưa)
  const siblingPosts = colPosts.filter((p) => p.id !== post.id);

  const siblingSummary = siblingPosts.length > 0
    ? siblingPosts
        .slice(0, 8)
        .map((p) => {
          const ext = p.fileName ? (String(p.fileName).split(".").pop() || "").toUpperCase() : "";
          const fileTag = p.fileName
            ? `tệp: ${p.fileName} (${p.fileType === "image" ? "Ảnh" : `Tài liệu ${ext}`})`
            : "";
          const contentSnippet = p.content
            ? `nội dung: "${String(p.content).replace(/\s+/g, " ").trim().slice(0, 360)}"`
            : "";
          const detail = [fileTag, contentSnippet].filter(Boolean).join("; ") || "không có nội dung/tệp";
          return `- "${p.title || "(Không tiêu đề)"}" (${p.authorName || "HS"}): ${detail}`;
        })
        .join("\n")
    : "(Không có thẻ nào khác trong cột này)";

  const boardPattern = detectBoardProductPattern(allPosts);

  // Tìm các bài hướng dẫn của Giáo viên trên bảng để AI nắm thêm tiêu chí
  const teacherCards = allPosts
    .filter((p) => p.authorIsAdmin)
    .slice(0, 6)
    .map((p) => `- "${p.title}": ${String(p.content || "").slice(0, 400)}${p.fileName ? ` [Tệp: ${p.fileName}]` : ""}`)
    .join("\n");

  let aiAttachment = null;
  let pendingFileMeta = null;
  if (file) {
    try {
      const prepared = await prepareAttachmentForAi(file, category || (file.type?.startsWith("image/") ? "image" : "document"));
      aiAttachment = prepared.attachment;
      pendingFileMeta = prepared.pendingFileMeta;
    } catch (_) {
      pendingFileMeta = {
        fileName: file.name,
        fileType: category || "document",
        sizeText: formatFileSize(file.size),
        canInspectContent: false
      };
    }
  } else if (post.fileName) {
    pendingFileMeta = {
      fileName: post.fileName,
      fileType: post.fileType || "document",
      sizeText: "",
      canInspectContent: false
    };
  }

  const skipDriveIds = aiAttachment && post.id ? new Set([post.id]) : null;
  const driveFiles = collectDriveFilesFromPosts([post, ...siblingPosts], 4, skipDriveIds);
  if (!aiAttachment && post.fileName && driveFiles.some((d) => d.fileUrl === post.fileUrl)) {
    pendingFileMeta = {
      fileName: post.fileName,
      fileType: post.fileType || "document",
      sizeText: "",
      canInspectContent: true
    };
  }

  const formatSpecificRule = boardPattern.requiresDocFile
    ? "- TRÊN BẢNG NÀY ĐA SỐ NHÓM NỘP TỆP TÀI LIỆU: KHÔNG nhầm ảnh chụp nhóm trên thẻ 'Thành viên' thành tệp sản phẩm. Nếu cột nhóm CHƯA có thẻ nộp tệp tài liệu sản phẩm theo quy cách của bảng/hướng dẫn của Thầy -> đánh giá CẦN BỔ SUNG (NEEDS_REVISION)."
    : "- KHÔNG TỰ Ý ĐÒI HỎI TỆP PPTX/PDF/DOCX NẾU BẢNG NÀY KHÔNG YÊU CẦU: Nếu học sinh nộp bài dạng nội dung chữ, danh sách thành viên (khi cột nhóm đã có thêm các thẻ hoạt động khác) hoặc hình ảnh phù hợp với các thẻ hướng dẫn của Giáo viên trên BẢNG NÀY -> đánh giá ĐẠT (PASS). Chỉ yêu cầu bổ sung tệp cụ thể nếu Hướng dẫn riêng của Thầy hoặc thẻ hướng dẫn của Giáo viên trên BẢNG NÀY nêu rõ.";

  const reviewInstruction = [
    `[CHẾ ĐỘ KIỂM TRA & NHẬN XÉT CHUYÊN SÂU SẢN PHẨM HỌC TẬP CHO BẢNG "${boardContext.title || "DT Padlet"}"]:`,
    "BỐI CẢNH: Đây là bài học sinh ĐÃ NỘP SẴN trên bảng. Bạn được cung cấp toàn bộ chữ trên thẻ và NỘI DUNG THỰC TẾ ĐÃ ĐỌC TỪ TỆP ĐÍNH KÈM (Ảnh, PDF, PPTX từng slide, DOCX, XLSX, Google Docs/Slides). Hãy đọc kỹ cả nội dung chữ lẫn nội dung bên trong tệp đính kèm trước khi nhận xét.",
    teacherCards ? `Các thẻ hướng dẫn do Giáo viên đăng trên BẢNG NÀY:\n${teacherCards}` : "",
    boardPattern.summary ? `Bối cảnh nộp bài thực tế của lớp trên BẢNG NÀY:\n${boardPattern.summary}` : "",
    boardContext.aiPrompt ? `Tiêu chí / hướng dẫn riêng của Thầy Lội cho BẢNG NÀY (ƯU TIÊN TUYỆT ĐỐI):\n${boardContext.aiPrompt}` : "",
    "",
    "NGUYÊN TẮC ĐÁNH GIÁ & CẤU TRÚC NHẬN XÉT CHUẨN SƯ PHẠM (BẮT BUỘC):",
    formatSpecificRule,
    "- ĐẠT (PASS): Bài đăng có nội dung nghiêm túc, đúng chủ đề/hoạt động và đáp ứng yêu cầu cơ bản của sản phẩm chuẩn trên BẢNG NÀY.",
    "- CẦN BỔ SUNG (NEEDS_REVISION): Bài đăng trống rỗng/quá sơ sài, sai trọng tâm, thiếu phần quan trọng theo yêu cầu của bảng, hoặc cột nhóm mới chỉ có danh sách thành viên mà chưa có bài làm/sản phẩm.",
    "- BẮT BUỘC NHẬN XÉT CÂN BẰNG 2 VẾ CỤ THỂ (KHÔNG CHỈ KHEN SUÔNG, KHÔNG NÓI CHUNG CHUNG):",
    "  1) Điểm làm được: Nêu rõ 1–2 nội dung/ý chính/slide/hình ảnh/số liệu cụ thể đã đọc được từ bài hoặc tệp đính kèm cho thấy nhóm bám đúng yêu cầu sản phẩm chuẩn.",
    "  2) Cần hoàn thiện cho lần sau: LUÔN chỉ rõ ít nhất 1 khía cạnh cụ thể cần bổ sung/cải thiện để sản phẩm chuẩn chỉnh hơn (ví dụ: bố cục/cô đọng chữ trên slide nào, bổ sung ví dụ thực tế/minh họa/số liệu/nguồn, làm rõ lập luận ở ý nào, hoàn thiện kết luận hoặc trình bày rõ ràng hơn).",
    "- Độ dài `reply`: súc tích, tối đa 460 ký tự, có thể trình bày rõ 2 ý ('• Điểm làm được: ... • Cần bổ sung/hoàn thiện: ...'), xưng 'tôi' với học sinh.",
    "- TUYỆT ĐỐI CẤM: Không viết 'bản xem trước', 'bấm xác nhận nộp bài' hay từ tiếng Anh 'PASS'/'NEEDS_REVISION'.",
    "",
    "BẮT BUỘC TRẢ VỀ ĐÚNG CẤU TRÚC JSON:",
    '- Đặt `needsGroup`: false.',
    '- Đặt `submission.ready`: true nếu ĐẠT, false nếu CẦN BỔ SUNG.',
    '- Đặt `submission.title`: chính xác chuỗi "PASS" nếu ĐẠT, hoặc "NEEDS_REVISION" nếu CẦN BỔ SUNG.',
    '- Đặt `submission.content`: tóm tắt nhận xét ngắn gọn 1 dòng (tối đa 140 ký tự).'
  ]
    .filter(Boolean)
    .join("\n");

  const fileExt = post.fileName ? (String(post.fileName).split(".").pop() || "").toUpperCase() : "";
  const targetPostText = [
    "Hãy đọc kỹ bài viết và nội dung tệp đính kèm sau của học sinh để nhận xét đúng trọng tâm:",
    `- Cột / Nhóm: ${sectionLabel}`,
    `- Vị trí thẻ: ${cardPositionLabel}`,
    `- Người đăng: ${post.authorName || "Học sinh"}`,
    `- Tiêu đề: ${post.title || "(Trống)"}`,
    `- Nội dung bài làm: ${post.content ? String(post.content).slice(0, 2400) : "(Không có nội dung chữ)"}`,
    `- Tệp đính kèm: ${post.fileName ? `${post.fileName} (${post.fileType === "image" ? `Ảnh ${fileExt}` : `Tài liệu ${fileExt}`})` : "(Không có tệp đính kèm)"}`,
    `- Liên kết: ${post.linkUrl || "(Không có)"}`,
    `- Các thẻ khác hiện có trong cùng cột "${sectionLabel}":`,
    siblingSummary
  ].join("\n");

  const aiData = await requestAiChat({
    message: targetPostText,
    messages: [],
    boardContext: {
      title: boardContext.title || "DT Padlet",
      description: boardContext.description || "",
      aiPrompt: reviewInstruction,
      userName: post.authorName || "Học sinh",
      mode: "review",
      sections
    },
    attachment: aiAttachment,
    pendingFileMeta,
    driveFiles
  });

  const verdictToken = String(aiData.submission?.title || "").trim().toUpperCase();
  let isPass;
  if (verdictToken === "PASS") {
    isPass = true;
  } else if (verdictToken === "NEEDS_REVISION") {
    isPass = false;
  } else if (aiData.submission && typeof aiData.submission.ready === "boolean") {
    isPass = aiData.submission.ready;
  } else {
    // Dự phòng kiểm tra theo nội dung nhận xét
    isPass = !/(thiếu|bổ sung|chưa có tệp|chưa nộp|cần thêm|chưa đầy đủ)/i.test(aiData.reply || "");
  }

  const comment = sanitizePostedReviewComment(aiData.reply || "").slice(0, 480) ||
    (isPass
      ? "Bài nộp của nhóm đã bám sát yêu cầu trọng tâm. Lần sau các bạn có thể bổ sung thêm ví dụ minh họa và trình bày cô đọng hơn để sản phẩm hoàn thiện hơn nhé!"
      : "Bài nộp còn thiếu nội dung hoặc tệp sản phẩm trọng tâm. Các bạn bấm ✏️ Sửa bài để bổ sung đầy đủ hơn nhé!");

  const shortNote = sanitizePostedReviewComment(aiData.submission?.content || comment).slice(0, 220);

  return {
    status: isPass ? "pass" : "needs_revision",
    comment,
    shortNote
  };
}

/**
 * Làm sạch câu nhận xét AI trước khi đăng lên thẻ bài đã nộp:
 * loại bỏ hoàn toàn các câu/vế vô tình nhắc tới "bản xem trước" hay "bấm xác nhận nộp bài"
 * (vì đây là bài học sinh ĐÃ NỘP sẵn trên bảng, không phải đang nộp qua khung chat).
 */
export function sanitizePostedReviewComment(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return "";

  const forbiddenPattern =
    /(bản\s*xem\s*trước|xem\s*trước|xác\s*nhận\s*nộp\s*bài|bấm\s*(?:nút\s*)?['"“”]?xác\s*nhận|bấm\s*(?:nút\s*)?['"“”]?nộp\s*bài|nút\s*['"“”]?xác\s*nhận|nút\s*['"“”]?nộp\s*bài|đăng\s*bài\s*lên\s*bảng\s*nhé|xác\s*nhận\s*để\s*đăng)/i;

  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  const cleanedSentences = [];

  for (let s of sentences) {
    s = s.trim();
    if (!s) continue;
    if (!forbiddenPattern.test(s)) {
      cleanedSentences.push(s);
      continue;
    }

    const clauses = s.split(/(?=[,;—–]|\s-\s)/);
    const keptClauses = [];
    for (const c of clauses) {
      if (forbiddenPattern.test(c)) break;
      keptClauses.push(c);
    }
    const rebuilt = keptClauses.join("").replace(/[,;:\-—–\s]+$/, "").trim();
    if (rebuilt.length >= 12) {
      cleanedSentences.push(/[.!?]$/.test(rebuilt) ? rebuilt : `${rebuilt}!`);
    }
  }

  return cleanedSentences
    .join(" ")
    .replace(/\bPASS\b/g, "Đạt")
    .replace(/\bNEEDS_REVISION\b/g, "Cần bổ sung")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Đọc TOÀN BỘ các thẻ bài làm + NỘI DUNG TỆP ĐÍNH KÈM (Ảnh, PDF, PPTX, DOCX, XLSX, Google Docs/Slides)
 * của MỘT NHÓM trên bảng và tạo 1 nhận xét sâu, cân bằng 2 vế (làm được + cần hoàn thiện lần sau).
 */
export async function reviewGroupContentWithAi({
  sectionTitle,
  groupPosts = [],
  boardContext = {},
  forceStatus = "",
  extraInstruction = ""
}) {
  const allPosts = Array.isArray(boardContext.posts) ? boardContext.posts : [];
  const boardPattern = detectBoardProductPattern(allPosts);
  const driveFiles = collectDriveFilesFromPosts(groupPosts, 6);

  const teacherCards = allPosts
    .filter((p) => p.authorIsAdmin)
    .slice(0, 6)
    .map((p) => `- "${p.title}": ${String(p.content || "").slice(0, 400)}${p.fileName ? ` [Tệp: ${p.fileName}]` : ""}`)
    .join("\n");

  const cardsText = groupPosts
    .slice(0, 12)
    .map((p, idx) => {
      const ext = p.fileName ? (String(p.fileName).split(".").pop() || "").toUpperCase() : "";
      const filePart = p.fileName
        ? ` | Tệp: ${p.fileName} (${p.fileType === "image" ? "Ảnh" : `Tài liệu ${ext}`})`
        : "";
      const linkPart = p.linkUrl ? ` | Link: ${p.linkUrl}` : "";
      const body = p.content ? String(p.content).trim().slice(0, 1400) : "(Không có nội dung chữ)";
      return `[Thẻ #${idx + 1}] "${p.title || "(Không tiêu đề)"}" (Tác giả: ${p.authorName || "HS"}${filePart}${linkPart}):\n${body}`;
    })
    .join("\n\n");

  const statusDirective =
    forceStatus === "pass"
      ? "- Thầy Lội đã xác nhận đánh giá ĐẠT (PASS) cho nhóm này: đặt `submission.title` là \"PASS\", `submission.ready` là true, nhưng VẪN PHẢI nhận xét công tâm đủ 2 vế (điểm làm được cụ thể + điểm cần bổ sung/cải thiện để sản phẩm lần sau chuẩn hơn)."
      : forceStatus === "needs_revision"
      ? "- Thầy Lội yêu cầu nhắc nhóm CẦN BỔ SUNG (NEEDS_REVISION): đặt `submission.title` là \"NEEDS_REVISION\", `submission.ready` là false, nêu rõ mặt đã làm được và những thiếu sót bắt buộc phải bổ sung."
      : "- Tự đánh giá nghiêm túc theo chuẩn sản phẩm học tập: PASS nếu nhóm hoàn thành đủ nội dung trọng tâm đúng yêu cầu bảng; NEEDS_REVISION nếu còn thiếu nội dung/tệp chính hoặc làm sơ sài, lệch trọng tâm.";

  const groupReviewInstruction = [
    `[CHẾ ĐỘ ĐỌC SÂU BÀI LÀM & TỆP ĐÍNH KÈM CỦA "${sectionTitle}" TRÊN BẢNG "${boardContext.title || "DT Padlet"}"]:`,
    "BỐI CẢNH: Đây là CÁC BÀI ĐÃ NỘP XONG TRÊN BẢNG. Ngoài nội dung chữ trên các thẻ, hệ thống đã đính kèm/trích xuất NỘI DUNG THỰC TẾ BÊN TRONG CÁC TỆP (PPTX từng slide, DOCX, XLSX, PDF, ảnh chụp bài làm/poster). Hãy đọc thật kỹ tất cả để nhận xét đúng bản chất chuyên môn và yêu cầu của một sản phẩm học tập chuẩn.",
    teacherCards ? `Yêu cầu / nhiệm vụ do Giáo viên giao trên bảng:\n${teacherCards}` : "",
    boardPattern.summary ? `Quy cách nộp bài trên bảng:\n${boardPattern.summary}` : "",
    boardContext.aiPrompt ? `Hướng dẫn riêng của Thầy Lội cho bảng:\n${boardContext.aiPrompt}` : "",
    extraInstruction ? `Yêu cầu bổ sung của Thầy Lội lúc này:\n${extraInstruction}` : "",
    "",
    "YÊU CẦU BẮT BUỘC CHO LỜI NHẬN XÉT (KHÔNG NÓI CHUNG CHUNG, KHÔNG CHỈ KHEN SUÔNG):",
    statusDirective,
    "- BẮT BUỘC CẤU TRÚC ĐỦ 2 PHẦN RÕ RÀNG, ĐÚNG TRỌNG TÂM SẢN PHẨM CHUẨN:",
    "  1) Điểm làm được: Nêu cụ thể 1–2 nội dung/hoạt động/slide/bảng biểu/ví dụ thực tế mà nhóm đã thể hiện đúng và rõ (trích dẫn trực tiếp chi tiết đọc được trong thẻ hoặc trong tệp đính kèm).",
    "  2) Cần bổ sung / hoàn thiện lần sau: LUÔN chỉ ra 1–2 điểm cụ thể còn thiếu hoặc có thể nâng cấp để sản phẩm đạt chuẩn cao hơn vào lần sau (ví dụ: phần phân tích/giải thích chưa sâu ở hoạt động/slide nào, slide còn dày chữ cần cô đọng & thêm hình/sơ đồ, thiếu dẫn chứng/số liệu/nguồn tham khảo, chưa có kết luận/liên hệ bản thân, hoặc bố cục trình bày cần rõ ý hơn).",
    "- TUYỆT ĐỐI CẤM: Không viết kiểu khen một chiều sáo rỗng ('rất xuất sắc, hoàn hảo, phát huy nhé') mà thiếu dẫn chứng cụ thể và thiếu góp ý cải thiện cho lần sau!",
    "- Định dạng gọn, dễ đọc (tối đa 465 ký tự để lưu vừa bình luận): gợi ý dạng `Chào [Nhóm]! • Làm được: ... • Cần hoàn thiện lần sau: ...`, xưng 'tôi', lịch sự, khách quan, sư phạm.",
    "- TUYỆT ĐỐI CẤM nhắc 'bản xem trước', 'bấm xác nhận nộp bài' hay từ tiếng Anh 'PASS'/'NEEDS_REVISION'.",
    "",
    "BẮT BUỘC TRẢ VỀ ĐÚNG JSON:",
    '- `needsGroup`: false',
    '- `submission.ready`: true (PASS) hoặc false (NEEDS_REVISION)',
    '- `submission.title`: "PASS" hoặc "NEEDS_REVISION"',
    '- `submission.content`: tóm tắt 1 dòng điểm mạnh & điểm cần bổ sung của nhóm (tối đa 160 ký tự).'
  ]
    .filter(Boolean)
    .join("\n");

  const aiData = await requestAiChat({
    message: `Đây là toàn bộ bài làm/báo cáo của ${sectionTitle} (${groupPosts.length} thẻ${driveFiles.length > 0 ? `, kèm ${driveFiles.length} tệp đính kèm đã gửi đọc trực tiếp` : ""}) trên bảng "${boardContext.title || "DT Padlet"}":\n\n${cardsText}`,
    messages: [],
    boardContext: {
      title: boardContext.title || "DT Padlet",
      description: boardContext.description || "",
      aiPrompt: groupReviewInstruction,
      userName: sectionTitle,
      mode: "review",
      sections: []
    },
    driveFiles
  });

  const verdictToken = String(aiData.submission?.title || "").trim().toUpperCase();
  let isPass;
  if (forceStatus === "pass") {
    isPass = true;
  } else if (forceStatus === "needs_revision") {
    isPass = false;
  } else if (verdictToken === "PASS") {
    isPass = true;
  } else if (verdictToken === "NEEDS_REVISION") {
    isPass = false;
  } else if (aiData.submission && typeof aiData.submission.ready === "boolean") {
    isPass = aiData.submission.ready;
  } else {
    isPass = true;
  }

  const comment =
    sanitizePostedReviewComment(aiData.reply || "").slice(0, 478) ||
    `Chào ${sectionTitle}! • Làm được: Nhóm đã hoàn thành đầy đủ các thẻ hoạt động đúng chủ đề. • Cần hoàn thiện lần sau: Nên bổ sung thêm ví dụ thực tế và tóm lược ý chính rõ ràng hơn để sản phẩm thuyết phục hơn.`;
  const shortNote = sanitizePostedReviewComment(aiData.submission?.content || comment).slice(0, 220);

  return {
    status: isPass ? "pass" : "needs_revision",
    comment,
    shortNote
  };
}

/**
 * Kiểm tra nhanh phía trình duyệt để chặn ngay các bình luận spam ký tự lặp vô nghĩa
 * trước khi tốn lượt gọi Gemini API.
 */
function quickLocalCommentCheck(text) {
  const clean = String(text || "").trim();
  if (!clean) {
    return { blocked: true, reason: "Vui lòng nhập nội dung bình luận.", suggestion: "" };
  }
  // Toàn dấu câu/ký tự đặc biệt không có chữ hoặc số
  if (!/[\p{L}\p{N}]/u.test(clean) && clean.length > 4) {
    return {
      blocked: true,
      reason: "Bình luận chỉ gồm ký tự đặc biệt/dấu câu, chưa có nội dung trao đổi học tập.",
      suggestion: "Hãy viết nhận xét hoặc góp ý ngắn gọn cho bài đăng nhé!"
    };
  }
  // Lặp 1 ký tự liên tiếp quá nhiều lần (ví dụ: aaaaaaa, hhhhhhh, 1111111)
  if (/(.)\1{6,}/u.test(clean)) {
    return {
      blocked: true,
      reason: "Bình luận có dấu hiệu spam ký tự lặp lại, chưa phù hợp trên bảng học tập.",
      suggestion: "Bạn hãy viết nhận xét rõ ràng, lịch sự về bài của nhóm nhé!"
    };
  }
  return { blocked: false, reason: "", suggestion: "" };
}

/**
 * Dùng Trợ lý AI kiểm duyệt bình luận của học sinh trước khi đăng (hoặc quét bình luận cũ trên bảng):
 * Hạn chế bình luận thiếu lịch sự, chưa chuẩn mực học đường, công kích, spam hoặc ngoài luồng.
 * Trả về: { allowed: boolean, reason: string, suggestion: string }
 */
export async function moderateCommentWithAi({ commentText, post = {}, boardContext = {} }) {
  const localCheck = quickLocalCommentCheck(commentText);
  if (localCheck.blocked) {
    return {
      allowed: false,
      reason: localCheck.reason,
      suggestion: localCheck.suggestion
    };
  }

  const moderationInstruction = [
    "[CHẾ ĐỘ KIỂM DUYỆT BÌNH LUẬN HỌC ĐƯỜNG CỦA TRỢ LÝ AI]:",
    "Nhiệm vụ của bạn là kiểm tra bình luận của học sinh dưới một bài đăng trên bảng học tập DT Padlet trước khi cho phép hiển thị.",
    boardContext.aiPrompt ? `Yêu cầu / quy định riêng của Thầy Lội cho bảng này:\n${boardContext.aiPrompt}` : "",
    "",
    "TIÊU CHÍ CHO PHÉP (ALLOW):",
    "- Lịch sự, tôn trọng thầy cô và bạn bè, ngôn từ chuẩn mực học đường.",
    "- Có liên quan đến bài đăng hoặc hoạt động học tập/nhóm (bao gồm cả lời khen ngắn gọn tích cực như 'Bài đẹp quá', 'Nhóm làm rõ ràng', 'Cảm ơn nhóm bạn', đặt câu hỏi, góp ý sửa lỗi, bổ sung thông tin).",
    "",
    "TIÊU CHÍ CHẶN (BLOCK):",
    "1. Thiếu lịch sự, nói tục, chửi thề, viết tắt/lái từ thô tục (kể cả không dấu, teen code, viết lách luật), xúc phạm, chế giễu, mỉa mai, công kích cá nhân/nhóm.",
    "2. Ngôn từ chưa chuẩn mực môi trường giáo dục, bạo lực, nhạy cảm, kỳ thị.",
    "3. Ngoài luồng rõ rệt (rủ chơi game, rủ đi chơi/đá bóng, quảng cáo, tán gẫu chuyện riêng, trêu chọc không liên quan bài học/bài đăng như 'vô đá', 'xàm', 'ảo quá'...) hoặc spam gõ bừa vô nghĩa.",
    "",
    "BẮT BUỘC TRẢ VỀ ĐÚNG CẤU TRÚC JSON:",
    "- Đặt `needsGroup`: false.",
    "- Đặt `submission.ready`: true nếu ALLOW, false nếu BLOCK.",
    '- Đặt `submission.title`: chính xác chuỗi "ALLOW" nếu cho phép, hoặc "BLOCK" nếu chặn.',
    "- Đặt `reply`: nếu BLOCK thì giải thích nhẹ nhàng, sư phạm vì sao chưa phù hợp (1–2 câu, tối đa 180 ký tự, KHÔNG lặp lại từ thô tục); nếu ALLOW thì ghi ngắn 'Bình luận phù hợp.'",
    "- Đặt `submission.content`: nếu BLOCK thì gợi ý 1 câu ngắn viết lại lịch sự/đúng trọng tâm hơn (tối đa 120 ký tự), nếu ALLOW để chuỗi rỗng."
  ]
    .filter(Boolean)
    .join("\n");

  const promptPayload = [
    "Hãy kiểm duyệt bình luận sau của học sinh:",
    `- Bảng học tập: ${boardContext.title || "DT Padlet"}`,
    boardContext.description ? `- Mô tả bảng: ${String(boardContext.description).slice(0, 200)}` : "",
    `- Bài đăng đang được bình luận: "${post.title || "(Không tiêu đề)"}"`,
    post.content ? `- Nội dung bài đăng: ${String(post.content).slice(0, 220)}` : "",
    `- Bình luận học sinh định gửi: "${String(commentText).trim()}"`
  ]
    .filter(Boolean)
    .join("\n");

  const aiData = await requestAiChat({
    message: promptPayload,
    messages: [],
    boardContext: {
      title: boardContext.title || "DT Padlet",
      description: boardContext.description || "",
      aiPrompt: moderationInstruction,
      userName: "Học sinh",
      mode: "moderate",
      sections: []
    }
  });

  const decisionToken = String(aiData.submission?.title || "").trim().toUpperCase();
  let allowed;
  if (decisionToken === "ALLOW") {
    allowed = true;
  } else if (decisionToken === "BLOCK") {
    allowed = false;
  } else if (aiData.submission && typeof aiData.submission.ready === "boolean") {
    allowed = aiData.submission.ready;
  } else {
    allowed = !/(chặn|không phù hợp|thiếu lịch sự|ngoài luồng|chưa chuẩn mực|spam|xúc phạm|thô tục)/i.test(aiData.reply || "");
  }

  return {
    allowed,
    reason: String(aiData.reply || "").trim().slice(0, 240) ||
      (allowed
        ? "Bình luận phù hợp."
        : "Bình luận chưa phù hợp với môi trường học tập (thiếu lịch sự, chưa chuẩn mực hoặc ngoài luồng)."),
    suggestion: allowed ? "" : String(aiData.submission?.content || "").trim().slice(0, 180)
  };
}

/**
 * Tìm chính xác thẻ bài đăng mục tiêu trên bảng khi Thầy Lội ra lệnh sửa đánh giá / nhắn bình luận qua khung chat AI.
 */
function findTargetPostForTeacherAction(ctx, aiSub, rawUserText) {
  const sections = Array.isArray(ctx.sections) ? ctx.sections : [];
  const allPosts = Array.isArray(ctx.posts) ? ctx.posts : [];
  const studentPosts = allPosts.filter((p) => !p.authorIsAdmin);
  if (studentPosts.length === 0) return null;

  const combinedHint = `${aiSub?.groupName || ""} ${rawUserText || ""}`.trim();
  const normHint = normalizeVi(combinedHint);

  // 1. Xác định cột mục tiêu (ưu tiên sectionId từ AI, sau đó khớp theo tên cột)
  let targetSec = null;
  if (aiSub?.sectionId) {
    targetSec = sections.find((s) => s.id === aiSub.sectionId) || null;
  }
  if (!targetSec && aiSub?.groupName) {
    targetSec = matchSectionByText(aiSub.groupName, sections);
  }
  if (!targetSec && rawUserText) {
    targetSec = matchSectionByText(rawUserText, sections);
  }

  let candidates = targetSec
    ? studentPosts.filter((p) => p.sectionId === targetSec.id)
    : [];

  // 2. Nếu chưa tìm thấy qua cột (hoặc tên nhóm nằm ở tác giả như "Nhóm wibu"), tìm theo tên tác giả / tiêu đề
  if (candidates.length === 0 && normHint) {
    const tokens = normHint.split(" ").filter((t) => t.length >= 2);
    candidates = studentPosts.filter((p) => {
      const hay = normalizeVi(`${p.authorName || ""} ${p.title || ""}`);
      if (!hay) return false;
      const authorNorm = normalizeVi(p.authorName || "");
      if (authorNorm && normHint.includes(authorNorm)) return true;
      return tokens.some((tk) => tk.length >= 4 && hay.includes(tk));
    });
  }

  if (candidates.length === 0) return null;

  // 3. Nếu cột có nhiều thẻ -> chọn đúng thẻ số 1 / thẻ số 2 nếu Thầy nêu rõ, mặc định chọn thẻ cuối cùng (thẻ sản phẩm / mới nhất)
  let chosen = candidates[candidates.length - 1];
  const cardNumMatch = normHint.match(/(?:the|bai)\s*(?:thu|so)?\s*(\d+)/);
  if (cardNumMatch) {
    const idx = Number(cardNumMatch[1]) - 1;
    if (idx >= 0 && idx < candidates.length) {
      chosen = candidates[idx];
    }
  } else if (/(thanh vien|ten thanh vien|the dau)/i.test(normHint)) {
    const memberCard = candidates.find((p) => /thanh vien/i.test(normalizeVi(p.title || "")));
    if (memberCard) chosen = memberCard;
  } else if (/(san pham|pptx|file|tep|the 2)/i.test(normHint)) {
    const prodCard = candidates.find((p) => p.fileType === "document" || /san pham|cuoi ki|cuoi ky/i.test(normalizeVi(p.title || "")));
    if (prodCard) chosen = prodCard;
  }

  const chosenSec = sections.find((s) => s.id === chosen.sectionId);
  return {
    post: chosen,
    sectionTitle: chosenSec ? chosenSec.title : ""
  };
}

/**
 * Khởi tạo bộ điều khiển Trợ lý AI nhúng trên DT Padlet.
 */
export function createAiAssistantController({
  getBoardContext,
  getCurrentUser,
  isAdminUser,
  isBoardLocked,
  ensureGuestLogin,
  publishPost,
  onTeacherBoardAction,
  onTeacherBulkBoardAction,
  onTeacherBulkContentReview,
  onTeacherReadOtherBoards,
  onTeacherScanDeleteComments,
  showToast
}) {
  const dom = {
    toggleBtn: document.getElementById("btnAiChatToggle"),
    panel: document.getElementById("aiChatPanel"),
    btnReset: document.getElementById("btnAiChatReset"),
    btnClose: document.getElementById("btnAiChatClose"),
    boardBadge: document.getElementById("aiChatBoardBadge"),
    messages: document.getElementById("aiChatMessages"),
    form: document.getElementById("aiChatForm"),
    fileInput: document.getElementById("aiChatFileInput"),
    btnAttach: document.getElementById("btnAiAttachFile"),
    composerFileChip: document.getElementById("aiComposerFileChip"),
    composerFileName: document.getElementById("aiComposerFileName"),
    composerFileRemove: document.getElementById("btnAiRemoveComposerFile"),
    input: document.getElementById("aiChatInput"),
    btnSend: document.getElementById("btnAiChatSend")
  };

  const sessions = new Map();
  let currentBoardId = "default";
  let lastSectionsKey = "";
  let lastIsAdmin = Boolean(isAdminUser());
  let isOpen = false;
  let isEnabled = true;

  function getGreetingForCurrentRole() {
    return isAdminUser()
      ? (AI_ASSISTANT_CONFIG.adminGreeting || "Chào Thầy! Thầy cần em làm gì ạ?")
      : AI_ASSISTANT_CONFIG.greeting;
  }

  function updateComposerPlaceholder() {
    if (!dom.input) return;
    dom.input.placeholder = isAdminUser()
      ? "Nhắn yêu cầu hoặc gửi tài liệu để đăng lên bảng..."
      : "Hỏi bài hoặc gửi file để nộp bài...";
  }

  function syncSessionGreetings() {
    const nextGreeting = getGreetingForCurrentRole();
    for (const session of sessions.values()) {
      const greetingMsg = session.messages.find((m) => m.isGreeting);
      if (greetingMsg) {
        greetingMsg.text = nextGreeting;
      }
    }
  }

  function createEmptySession() {
    return {
      messages: [
        {
          id: "greeting",
          role: "assistant",
          text: getGreetingForCurrentRole(),
          isGreeting: true
        }
      ],
      composerFile: null,
      composerFileCategory: "",
      pendingSubmission: null, // { file, category, previewUrl, draft: { title, content, sectionId, groupName, authorName }, status: 'asking_group'|'ready'|'submitting' }
      isSending: false
    };
  }

  function getSession() {
    if (!sessions.has(currentBoardId)) {
      sessions.set(currentBoardId, createEmptySession());
    }
    return sessions.get(currentBoardId);
  }

  function revokeSessionPreviewUrl(session) {
    if (session?.pendingSubmission?.previewUrl) {
      URL.revokeObjectURL(session.pendingSubmission.previewUrl);
      session.pendingSubmission.previewUrl = "";
    }
  }

  function syncVisibility({ boardId, boardExists, boardSettings, hasPostFab }) {
    const prevBoardId = currentBoardId;
    const sections = Array.isArray(boardSettings?.sections) ? boardSettings.sections : [];
    const nextSectionsKey = JSON.stringify(sections.map((s) => `${s.id}:${s.title}`));
    const boardChanged = Boolean(boardId && boardId !== prevBoardId);
    const sectionsChanged = nextSectionsKey !== lastSectionsKey;
    const currentIsAdmin = Boolean(isAdminUser());
    const roleChanged = currentIsAdmin !== lastIsAdmin;

    if (boardChanged) {
      currentBoardId = boardId;
    }
    lastSectionsKey = nextSectionsKey;
    lastIsAdmin = currentIsAdmin;

    if (roleChanged) {
      syncSessionGreetings();
    }
    updateComposerPlaceholder();

    isEnabled = Boolean(boardExists && boardSettings?.aiEnabled !== false);
    if (dom.toggleBtn) {
      dom.toggleBtn.classList.toggle("hidden", !isEnabled);
      dom.toggleBtn.classList.toggle("shifted-for-fab", Boolean(hasPostFab));
    }

    if (dom.boardBadge) {
      dom.boardBadge.textContent = boardSettings?.title || "DT Padlet";
    }

    if (!isEnabled && isOpen) {
      closePanel();
    } else if (isOpen && (boardChanged || sectionsChanged || roleChanged)) {
      if (!boardChanged) syncDraftFieldsFromDom();
      renderAll();
    }
  }

  function openPanel() {
    if (!isEnabled || !dom.panel) return;
    isOpen = true;
    syncSessionGreetings();
    updateComposerPlaceholder();
    dom.panel.classList.remove("hidden");
    dom.toggleBtn?.classList.add("is-open");
    renderAll();
    setTimeout(() => {
      scrollToBottom();
      dom.input?.focus();
    }, 60);
  }

  function closePanel() {
    isOpen = false;
    dom.panel?.classList.add("hidden");
    dom.toggleBtn?.classList.remove("is-open");
  }

  function resetCurrentSession() {
    const prev = sessions.get(currentBoardId);
    if (prev) revokeSessionPreviewUrl(prev);
    sessions.set(currentBoardId, createEmptySession());
    if (dom.fileInput) dom.fileInput.value = "";
    if (dom.input) {
      dom.input.value = "";
      autoResizeInput();
    }
    renderAll();
  }

  function autoResizeInput() {
    if (!dom.input) return;
    dom.input.style.height = "auto";
    dom.input.style.height = `${Math.min(dom.input.scrollHeight, 110)}px`;
  }

  function scrollToBottom() {
    if (!dom.messages) return;
    dom.messages.scrollTop = dom.messages.scrollHeight;
  }

  function renderComposerFile() {
    const session = getSession();
    if (!dom.composerFileChip) return;
    if (session.composerFile) {
      dom.composerFileName.textContent = `${session.composerFile.name} (${formatFileSize(session.composerFile.size)})`;
      dom.composerFileChip.classList.remove("hidden");
    } else {
      dom.composerFileName.textContent = "";
      dom.composerFileChip.classList.add("hidden");
    }
  }

  function renderAll() {
    renderComposerFile();
    renderMessages();
  }

  function renderMessages() {
    if (!dom.messages) return;
    const session = getSession();
    const ctx = getBoardContext();
    const sections = Array.isArray(ctx.sections) ? ctx.sections : [];
    const user = getCurrentUser();
    const savedGuestName = localStorage.getItem("dt_padlet_guest_name") || "";

    const htmlParts = session.messages.map((msg) => {
      const isUser = msg.role === "user";
      const fileBadge = msg.fileInfo
        ? `
          <div class="ai-msg-file">
            <span>${msg.fileInfo.category === "image" ? "🖼️" : "📄"}</span>
            <span class="ai-msg-file-name">${escapeHtml(msg.fileInfo.name)}</span>
            <span class="ai-msg-file-size">${escapeHtml(msg.fileInfo.sizeText || "")}</span>
          </div>
        `
        : "";

      let quickGroupChips = "";
      if (
        !isUser &&
        msg.showGroupPicker &&
        session.pendingSubmission &&
        session.pendingSubmission.status === "asking_group" &&
        sections.length > 0
      ) {
        const chips = sections
          .map(
            (sec) => `
            <button
              type="button"
              class="ai-group-chip"
              data-ai-action="pick-group"
              data-section-id="${escapeHtml(sec.id)}"
              data-section-title="${escapeHtml(sec.title)}"
            >
              ${escapeHtml(sec.title)}
            </button>
          `
          )
          .join("");
        quickGroupChips = `
          <div class="ai-group-picker">
            <span class="ai-group-picker-label">Chọn nhanh nhóm / cột của bạn:</span>
            <div class="ai-group-chip-list">${chips}</div>
          </div>
        `;
      }

      return `
        <div class="ai-msg ${isUser ? "ai-msg-user" : "ai-msg-bot"}">
          ${!isUser ? `<div class="ai-msg-avatar" aria-hidden="true"><img src="./assets/ai-assistant.png" alt="" /></div>` : ""}
          <div class="ai-msg-content">
            ${fileBadge}
            ${msg.text ? `<div class="ai-msg-bubble">${formatAiRichText(msg.text)}</div>` : ""}
            ${quickGroupChips}
          </div>
        </div>
      `;
    });

    // Hiển thị thẻ Bản xem trước nộp bài khi đã có đủ thông tin (hoặc sau khi HS chọn nhóm)
    if (session.pendingSubmission && session.pendingSubmission.status !== "asking_group") {
      const sub = session.pendingSubmission;
      const isSubmitted = sub.status === "submitted";
      const isSubmitting = sub.status === "submitting";
      const draft = sub.draft || {};
      const locked = isBoardLocked();

      const sectionOptionsHTML = sections.length > 0
        ? `
          <div class="ai-preview-field">
            <label for="aiPreviewSection">Đăng vào cột / nhóm <span class="required">*</span></label>
            <select id="aiPreviewSection" ${isSubmitted || isSubmitting ? "disabled" : ""}>
              <option value="">-- Chọn đúng nhóm / cột --</option>
              ${sections
                .map(
                  (s) =>
                    `<option value="${escapeHtml(s.id)}" ${draft.sectionId === s.id ? "selected" : ""}>${escapeHtml(s.title)}</option>`
                )
                .join("")}
            </select>
          </div>
        `
        : "";

      const guestAuthorHTML = !user && !isSubmitted
        ? `
          <div class="ai-preview-field">
            <label for="aiPreviewAuthor">Tên học sinh / Nhóm đăng bài <span class="required">*</span></label>
            <input
              id="aiPreviewAuthor"
              type="text"
              maxlength="60"
              value="${escapeHtml(draft.authorName || draft.groupName || savedGuestName)}"
              placeholder="Ví dụ: Minh Anh - Nhóm 2"
              ${isSubmitting ? "disabled" : ""}
            />
          </div>
        `
        : "";

      const thumbHTML = sub.category === "image" && sub.previewUrl
        ? `<img class="ai-preview-thumb" src="${escapeHtml(sub.previewUrl)}" alt="Xem trước tệp nộp" />`
        : `<div class="ai-preview-doc-icon">${sub.category === "image" ? "🖼️" : "📄"}</div>`;

      htmlParts.push(`
        <div class="ai-preview-card ${isSubmitted ? "is-submitted" : ""}">
          <div class="ai-preview-header">
            <span>${isSubmitted ? "✅ Đã nộp bài lên bảng" : "📋 Bản xem trước bài nộp"}</span>
            ${!isSubmitted && !isSubmitting ? `<button type="button" class="ai-preview-cancel-link" data-ai-action="cancel-submission">Hủy tệp</button>` : ""}
          </div>

          <div class="ai-preview-file-row">
            ${thumbHTML}
            <div class="ai-preview-file-meta">
              <strong>${escapeHtml(sub.file.name)}</strong>
              <span>${sub.category === "image" ? "Hình ảnh" : "Tài liệu"} • ${formatFileSize(sub.file.size)}</span>
            </div>
          </div>

          ${sectionOptionsHTML}
          ${guestAuthorHTML}

          <div class="ai-preview-field">
            <label for="aiPreviewTitle">Tiêu đề bài đăng <span class="required">*</span></label>
            <input
              id="aiPreviewTitle"
              type="text"
              maxlength="140"
              value="${escapeHtml(draft.title || "")}"
              placeholder="Nhập tiêu đề bài nộp..."
              ${isSubmitted || isSubmitting ? "disabled" : ""}
            />
          </div>

          <div class="ai-preview-field">
            <label for="aiPreviewContent">Mô tả / Nội dung</label>
            <textarea
              id="aiPreviewContent"
              rows="2"
              maxlength="2000"
              placeholder="Mô tả ngắn gọn bài làm của nhóm..."
              ${isSubmitted || isSubmitting ? "disabled" : ""}
            >${escapeHtml(draft.content || "")}</textarea>
          </div>

          ${
            locked && !isSubmitted
              ? `<p class="ai-preview-lock-note">❄️ Bảng này đang được Giáo viên khóa, tạm thời không thể nộp bài mới.</p>`
              : ""
          }

          ${
            !isSubmitted
              ? `
                <div class="ai-preview-actions">
                  <button
                    type="button"
                    class="btn btn-primary ai-btn-confirm-submit"
                    data-ai-action="confirm-submission"
                    ${isSubmitting || locked ? "disabled" : ""}
                  >
                    <span class="btn-spinner ${isSubmitting ? "" : "hidden"}" aria-hidden="true"></span>
                    <span>${isSubmitting ? "Đang tải tệp & nộp bài..." : "✅ Xác nhận nộp bài"}</span>
                  </button>
                </div>
              `
              : `<div class="ai-preview-done-note">Bài của bạn đã được lưu lên Google Drive và đăng lên bảng!</div>`
          }
        </div>
      `);
    }

    if (session.isSending) {
      htmlParts.push(`
        <div class="ai-msg ai-msg-bot">
          <div class="ai-msg-avatar" aria-hidden="true"><img src="./assets/ai-assistant.png" alt="" /></div>
          <div class="ai-msg-content">
            <div class="ai-msg-bubble ai-typing-bubble">
              <span class="ai-typing-dot"></span>
              <span class="ai-typing-dot"></span>
              <span class="ai-typing-dot"></span>
              <span class="ai-typing-label">Trợ lý đang suy nghĩ...</span>
            </div>
          </div>
        </div>
      `);
    }

    dom.messages.innerHTML = htmlParts.join("");
    scrollToBottom();
  }

  function handleSelectComposerFile(file) {
    if (!file) return;
    try {
      const category = validateAttachmentFile(file);
      const session = getSession();
      session.composerFile = file;
      session.composerFileCategory = category;
      renderComposerFile();
      dom.input?.focus();
    } catch (err) {
      if (dom.fileInput) dom.fileInput.value = "";
      showToast(err.message, "error");
    }
  }

  function clearComposerFile() {
    const session = getSession();
    session.composerFile = null;
    session.composerFileCategory = "";
    if (dom.fileInput) dom.fileInput.value = "";
    renderComposerFile();
  }

  function syncDraftFieldsFromDom() {
    const session = getSession();
    if (!session.pendingSubmission) return;
    const titleEl = document.getElementById("aiPreviewTitle");
    const contentEl = document.getElementById("aiPreviewContent");
    const sectionEl = document.getElementById("aiPreviewSection");
    const authorEl = document.getElementById("aiPreviewAuthor");
    if (titleEl) session.pendingSubmission.draft.title = titleEl.value;
    if (contentEl) session.pendingSubmission.draft.content = contentEl.value;
    if (sectionEl) session.pendingSubmission.draft.sectionId = sectionEl.value;
    if (authorEl) session.pendingSubmission.draft.authorName = authorEl.value;
  }

  /**
   * Xử lý khi học sinh bấm chọn nhanh nhóm/cột từ chip gợi ý của trợ lý AI.
   */
  function handlePickGroupChip(sectionId, sectionTitle) {
    const session = getSession();
    if (!session.pendingSubmission || session.isSending) return;

    const isTeacher = Boolean(isAdminUser());
    const draft = session.pendingSubmission.draft;
    draft.sectionId = sectionId;
    draft.groupName = sectionTitle;
    draft.authorName = draft.authorName || sectionTitle;
    if (!isTeacher) {
      draft.title = ensureGroupInTitle(
        draft.title || stripExtension(session.pendingSubmission.file.name),
        sectionTitle
      );
    }
    session.pendingSubmission.status = "ready";

    session.messages.push({
      id: `u_${Date.now()}`,
      role: "user",
      text: isTeacher ? `Đăng vào cột ${sectionTitle}.` : `Em thuộc ${sectionTitle} ạ.`
    });
    session.messages.push({
      id: `a_${Date.now() + 1}`,
      role: "assistant",
      text: isTeacher
        ? `Dạ vâng Thầy! Em đã chọn sẵn cột **${sectionTitle}** và tạo bản xem trước bên dưới. Thầy kiểm tra lại rồi bấm **"Xác nhận nộp bài"** để đăng lên bảng nhé!`
        : `Tuyệt vời! Tôi đã chọn sẵn cột **${sectionTitle}** và tạo bản xem trước bài nộp bên dưới. Bạn kiểm tra lại tiêu đề, mô tả rồi bấm **"Xác nhận nộp bài"** nhé!`
    });

    renderMessages();
  }

  /**
   * Xử lý gửi tin nhắn (kèm hoặc không kèm tệp) tới Trợ lý AI Gemini.
   */
  async function handleSendMessage(e) {
    e.preventDefault();
    const session = getSession();
    if (session.isSending) return;

    const isTeacher = Boolean(isAdminUser());
    const text = (dom.input?.value || "").trim();
    const attachedFile = session.composerFile;
    const attachedCategory = session.composerFileCategory;

    if (!text && !attachedFile) return;

    // Nếu người dùng vừa gửi tệp mới -> cập nhật pendingSubmission
    if (attachedFile) {
      revokeSessionPreviewUrl(session);
      session.pendingSubmission = {
        file: attachedFile,
        category: attachedCategory,
        previewUrl: attachedCategory === "image" ? URL.createObjectURL(attachedFile) : "",
        draft: {
          title: stripExtension(attachedFile.name),
          content: text || "",
          sectionId: "",
          groupName: "",
          authorName: ""
        },
        status: "asking_group"
      };
      clearComposerFile();
    } else if (session.pendingSubmission && session.pendingSubmission.status === "ready") {
      syncDraftFieldsFromDom();
    }

    const userMsg = {
      id: `u_${Date.now()}`,
      role: "user",
      text: text || (attachedFile ? (isTeacher ? "Thầy gửi tệp này." : "Em gửi tệp này ạ.") : ""),
      fileInfo: attachedFile
        ? {
            name: attachedFile.name,
            category: attachedCategory,
            sizeText: formatFileSize(attachedFile.size)
          }
        : null
    };
    session.messages.push(userMsg);

    if (dom.input) {
      dom.input.value = "";
      autoResizeInput();
    }

    session.isSending = true;
    if (dom.btnSend) dom.btnSend.disabled = true;
    renderMessages();

    try {
      const ctx = getBoardContext();
      const requestBoardId = ctx.boardId || currentBoardId;
      const user = getCurrentUser();
      const userName = user
        ? (user.displayName || localStorage.getItem("dt_padlet_guest_name") || user.email || "")
        : (localStorage.getItem("dt_padlet_guest_name") || "");

      let aiAttachment = null;
      let pendingFileMeta = null;

      if (attachedFile) {
        const prepared = await prepareAttachmentForAi(attachedFile, attachedCategory);
        aiAttachment = prepared.attachment;
        pendingFileMeta = prepared.pendingFileMeta;
      } else if (session.pendingSubmission && session.pendingSubmission.status !== "submitted") {
        pendingFileMeta = {
          fileName: session.pendingSubmission.file.name,
          fileType: session.pendingSubmission.category,
          sizeText: formatFileSize(session.pendingSubmission.file.size),
          canInspectContent: false
        };
      }

      // Lịch sử hội thoại (không gồm tin vừa gửi vì được gửi ở trường `message`)
      const historyForApi = session.messages
        .slice(0, -1)
        .filter((m) => !m.isGreeting && m.text)
        .slice(-8)
        .map((m) => ({ role: m.role, text: m.text }));

      const otherBoardsList = Array.isArray(ctx.availableBoards)
        ? ctx.availableBoards
            .filter((b) => b.id && b.id !== requestBoardId)
            .slice(0, 20)
            .map((b) => `- id: "${b.id}" | Tiêu đề: "${b.title}"`)
            .join("\n")
        : "";

      const teacherModePrompt = isTeacher
        ? [
            `[CHẾ ĐỘ GIÁO VIÊN - THẦY LỘI ĐANG ĐĂNG NHẬP TRÊN BẢNG "${ctx.title || "DT Padlet"}"]: Người đang trò chuyện là chính Thầy Lội (Giáo viên / Chủ bảng), KHÔNG phải học sinh. Hãy xưng 'em' và gọi là 'Thầy' một cách lễ phép, ngắn gọn.`,
            `QUAN TRỌNG: Mọi thao tác ghi/sửa bình luận CHỈ áp dụng cho BẢNG HIỆN TẠI "${ctx.title || "DT Padlet"}". Tuyệt đối KHÔNG tự áp tiêu chí của bảng khác vào bảng hiện tại.`,
            "Hỗ trợ Thầy đọc kỹ nội dung bài làm và TỆP ĐÍNH KÈM (PPTX, DOCX, XLSX, PDF, ảnh, Google Docs/Slides) của từng nhóm trên bảng, nhận xét đúng trọng tâm theo chuẩn sản phẩm học tập: LUÔN nêu rõ 2 mặt (1. Điểm nhóm làm được cụ thể + 2. Khía cạnh cần bổ sung/hoàn thiện cho lần sau), KHÔNG nói chung chung và KHÔNG chỉ khen suông.",
            otherBoardsList
              ? `Danh sách CÁC BẢNG KHÁC của Thầy (CHỈ đọc khi Thầy hỏi rõ về bảng khác hoặc yêu cầu tổng hợp nhiều bảng):\n${otherBoardsList}`
              : "",
            !session.pendingSubmission
              ? [
                  "QUYỀN THỰC THI TRỰC TIẾP KHI THẦY RA LỆNH:",
                  "A. Nếu Thầy yêu cầu ĐỌC KỸ NỘI DUNG BÀI LÀM / TỆP ĐÍNH KÈM / BÁO CÁO CỦA TỪNG NHÓM trên bảng hiện tại và ĐĂNG NHẬN XÉT NỘI DUNG RIÊNG CHO TỪNG NHÓM (ví dụ: 'Kèm nhận xét nội dung báo cáo của các nhóm', 'Đọc bài làm và file các nhóm rồi nhận xét chi tiết lên bảng', 'Nhận xét đạt kèm nhận xét nội dung từng nhóm'):",
                  "- BẮT BUỘC dùng hành động đọc & nhận xét sâu từng nhóm:",
                  '  + `submission.ready`: true',
                  '  + `submission.title`: chính xác "ACTION_BULK_CONTENT_REVIEW"',
                  '  + `submission.sectionId`: ""',
                  '  + `submission.groupName`: "pass" (nếu Thầy nói rõ đánh giá đạt cho các nhóm kèm nhận xét nội dung) hoặc "auto" (để AI tự chấm Đạt/Cần bổ sung theo nội dung từng nhóm).',
                  '  + `submission.content`: yêu cầu trọng tâm ngắn gọn của Thầy (hoặc chuỗi rỗng).',
                  "B. Nếu Thầy chỉ muốn ĐỔI NHÃN NHANH & NHẮN 1 CÂU CHUNG cho TẤT CẢ CÁC NHÓM mà KHÔNG cần nhận xét chi tiết nội dung từng nhóm (ví dụ: 'Nhận xét đạt tất cả các nhóm', 'Đổi hết các bài đang cần bổ sung sang đạt'):",
                  '  + `submission.ready`: true',
                  '  + `submission.title`: chính xác "ACTION_BULK_PASS_ALL" hoặc "ACTION_BULK_WARN_ALL".',
                  '  + `submission.sectionId`: ""',
                  '  + `submission.groupName`: "warn_only" hoặc "all_groups".',
                  '  + `submission.content`: mẫu bình luận tiếng Việt cân bằng (nêu điểm làm được + gợi ý cải thiện lần sau, <= 320 ký tự).',
                  "C. Nếu Thầy yêu cầu NHẮN VÀO BÌNH LUẬN hoặc SỬA LẠI ĐÁNH GIÁ AI cho MỘT NHÓM / MỘT THẺ CỤ THỂ trên bảng hiện tại:",
                  '  + `submission.ready`: true',
                  '  + `submission.title`: chính xác "ACTION_COMMENT_WARN", "ACTION_COMMENT_PASS", hoặc "ACTION_COMMENT_ONLY".',
                  '  + `submission.sectionId`: id chính xác của cột/nhóm mục tiêu trên bảng hiện tại.',
                  '  + `submission.groupName`: tên cột/nhóm hoặc tác giả mục tiêu (ghi rõ thẻ 1/thẻ 2 nếu Thầy nêu).',
                  '  + `submission.content`: bình luận tiếng Việt sát nội dung bài/tệp của nhóm, nêu rõ điểm làm được + điểm cần bổ sung/hoàn thiện lần sau (<= 440 ký tự).',
                  "D. Nếu Thầy yêu cầu QUÉT / ĐỌC LẠI CÁC BÌNH LUẬN CŨ CỦA HỌC SINH TRÊN BẢNG VÀ XÓA CÁC BÌNH LUẬN KHÔNG LỊCH SỰ / CHƯA CHUẨN MỰC / NGOÀI LUỒNG:",
                  '- Đặt `submission`: { "ready": true, "title": "ACTION_SCAN_DELETE_COMMENTS", "content": "", "sectionId": "", "groupName": "" }.',
                  otherBoardsList
                    ? [
                        "E. Nếu Thầy hỏi hoặc yêu cầu em ĐỌC NỘI DUNG CỦA MỘT BẢNG KHÁC hoặc ĐỌC / SO SÁNH NHIỀU BẢNG (trong danh sách CÁC BẢNG KHÁC ở trên) để nhận xét bài làm các nhóm:",
                        '- Đặt `submission`: { "ready": true, "title": "ACTION_READ_OTHER_BOARDS", "sectionId": "", "groupName": "<id bảng cần đọc, ngăn cách bằng dấu phẩy hoặc ALL để đọc các bảng gần nhất>", "content": "<tên bảng Thầy nêu>" }.'
                      ].join("\n")
                    : "",
                  "- Nếu Thầy chỉ hỏi nhận xét/tổng hợp nội dung trên BẢNG HIỆN TẠI ngay trong khung chat (không yêu cầu đăng bình luận lên thẻ), hãy đọc kỹ [DỮ LIỆU THỰC TẾ CÁC BÀI ĐĂNG] và nội dung tệp đính kèm, trả lời đủ 2 vế (làm được + cần bổ sung/hoàn thiện) trong `reply` và để `submission`: null."
                ]
                  .filter(Boolean)
                  .join("\n")
              : ""
          ]
            .filter(Boolean)
            .join("\n")
        : "";
      const liveBoardPostsPrompt = buildBoardPostsSummary(
        ctx.sections || [],
        ctx.posts || [],
        ctx.title || ""
      );
      const effectiveAiPrompt = [teacherModePrompt, liveBoardPostsPrompt, ctx.aiPrompt || ""]
        .filter(Boolean)
        .join("\n\n");

      // Tự động gửi kèm tệp Drive của nhóm/bài liên quan khi Thầy hỏi trực tiếp về bài/file trên bảng trong khung chat
      let chatDriveFiles = [];
      if (isTeacher && !session.pendingSubmission && !attachedFile && Array.isArray(ctx.posts) && ctx.posts.length > 0) {
        const mentionedSec = matchSectionByText(text, ctx.sections || []);
        const asksAboutFileOrContent = /(file|tep|pptx|docx|xlsx|pdf|slide|anh|hinh|doc|nhan xet|noi dung|san pham|bai lam|bao cao)/i.test(
          normalizeVi(text)
        );
        if (mentionedSec) {
          const secPosts = ctx.posts.filter((p) => p.sectionId === mentionedSec.id && !p.authorIsAdmin);
          chatDriveFiles = collectDriveFilesFromPosts(secPosts, 4);
        } else if (asksAboutFileOrContent) {
          const studentPostsWithFiles = ctx.posts.filter((p) => !p.authorIsAdmin && (p.fileUrl || p.linkUrl));
          if (studentPostsWithFiles.length > 0 && studentPostsWithFiles.length <= 6) {
            chatDriveFiles = collectDriveFilesFromPosts(studentPostsWithFiles, 4);
          }
        }
      }

      const aiData = await requestAiChat({
        message: text,
        messages: historyForApi,
        boardContext: {
          title: ctx.title || "DT Padlet",
          description: ctx.description || "",
          aiPrompt: effectiveAiPrompt,
          isAdmin: isTeacher,
          userName,
          sections: ctx.sections || []
        },
        attachment: aiAttachment,
        pendingFileMeta,
        driveFiles: chatDriveFiles
      });

      const boardSwitchedDuringRequest = currentBoardId !== requestBoardId;
      let showGroupPicker = false;
      let replyText = aiData.reply || (isTeacher ? "Dạ em đã nhận được yêu cầu của Thầy ạ." : "Tôi đã nhận được thông tin của bạn.");

      let rawActionTitle = String(aiData.submission?.title || "").trim().toUpperCase();

      // Bảo vệ chống sửa nhầm 1 nhóm hoặc nhắn câu chung chung khi Thầy muốn nhận xét nội dung bài làm các nhóm
      const normUserText = normalizeVi(text);
      const hasSpecificSingleGroup = /\b(?:nhom|to)\s*\d+\b/i.test(normUserText);
      const asksForAllGroups =
        /(tat ca|toan bo|toan bang|het cac nhom|cac nhom|tung nhom|moi nhom|ca lop)/i.test(normUserText) &&
        !hasSpecificSingleGroup;
      const asksForContentReview =
        /(noi dung|bao cao|bai lam|hoat dong|chi tiet|kem nhan xet)/i.test(normUserText) &&
        !hasSpecificSingleGroup;

      if (asksForContentReview && ["ACTION_BULK_PASS_ALL", "ACTION_BULK_WARN_ALL", "ACTION_COMMENT_PASS", "ACTION_COMMENT_WARN"].includes(rawActionTitle)) {
        rawActionTitle = "ACTION_BULK_CONTENT_REVIEW";
      } else if (asksForAllGroups && rawActionTitle === "ACTION_COMMENT_PASS") {
        rawActionTitle = "ACTION_BULK_PASS_ALL";
      } else if (asksForAllGroups && rawActionTitle === "ACTION_COMMENT_WARN") {
        rawActionTitle = "ACTION_BULK_WARN_ALL";
      }

      if (
        boardSwitchedDuringRequest &&
        [
          "ACTION_SCAN_DELETE_COMMENTS",
          "ACTION_BULK_CONTENT_REVIEW",
          "ACTION_BULK_PASS_ALL",
          "ACTION_BULK_WARN_ALL",
          "ACTION_COMMENT_WARN",
          "ACTION_COMMENT_PASS",
          "ACTION_COMMENT_ONLY"
        ].includes(rawActionTitle)
      ) {
        replyText = "⚠️ Thầy vừa chuyển sang bảng khác khi yêu cầu đang xử lý nên em đã dừng thao tác để tránh sửa nhầm bảng. Thầy vui lòng gửi lại yêu cầu ngay trên bảng cần sửa ạ!";
      } else if (
        isTeacher &&
        !session.pendingSubmission &&
        rawActionTitle === "ACTION_READ_OTHER_BOARDS" &&
        typeof onTeacherReadOtherBoards === "function"
      ) {
        try {
          const allBoards = Array.isArray(ctx.availableBoards) ? ctx.availableBoards : [];
          const rawHint = `${aiData.submission?.groupName || ""} ${aiData.submission?.content || ""} ${text || ""}`.trim();
          const rawGroupSpec = String(aiData.submission?.groupName || "").trim();
          let requestedIds = [];

          if (rawGroupSpec && rawGroupSpec.toUpperCase() !== "ALL") {
            const parts = rawGroupSpec.split(",").map((s) => s.trim()).filter(Boolean);
            for (const part of parts) {
              const exact = allBoards.find((b) => b.id === part);
              if (exact) requestedIds.push(exact.id);
            }
          }

          // Nếu chưa khớp theo id trực tiếp (hoặc AI trả tên bảng), đối chiếu theo tiêu đề bảng
          if (requestedIds.length === 0 && rawGroupSpec.toUpperCase() !== "ALL" && allBoards.length > 0) {
            const normHint = normalizeVi(rawHint);
            const matchedBoards = allBoards.filter((b) => {
              if (!b.id || !b.title) return false;
              const normTitle = normalizeVi(b.title);
              if (!normTitle) return false;
              if (normHint.includes(normTitle)) return true;
              const significantTokens = normTitle.split(" ").filter((t) => t.length >= 3);
              const hitCount = significantTokens.filter((t) => normHint.includes(t)).length;
              return significantTokens.length > 0 && hitCount >= Math.min(2, significantTokens.length);
            });
            requestedIds = matchedBoards.map((b) => b.id);
          }

          const snapshots = await onTeacherReadOtherBoards({ boardIds: requestedIds });
          if (!Array.isArray(snapshots) || snapshots.length === 0) {
            replyText = "Dạ thưa Thầy, em chưa tìm thấy bảng nào khác có bài đăng của học sinh để đọc ạ.";
          } else {
            const perBoardBudget = snapshots.length === 1 ? 26000 : Math.floor(28000 / snapshots.length);
            const perPostBudget = snapshots.length === 1 ? 750 : 380;
            const boardsDigest = snapshots
              .map((snap) =>
                buildBoardPostsSummary(snap.sections || [], snap.posts || [], snap.title || snap.boardId, {
                  heading: `[BẢNG "${snap.title || snap.boardId}" — ${snap.posts?.length || 0} bài đăng]:`,
                  maxChars: perBoardBudget,
                  perPostChars: perPostBudget
                })
              )
              .join("\n\n");

            const followUp = await requestAiChat({
              message: text,
              messages: historyForApi,
              boardContext: {
                title: ctx.title || "DT Padlet",
                description: ctx.description || "",
                aiPrompt: [
                  "[CHẾ ĐỘ GIÁO VIÊN - TỔNG HỢP & NHẬN XÉT NỘI DUNG BÀI LÀM TỪ CÁC BẢNG]:",
                  "Hãy xưng 'em', gọi 'Thầy'. Đọc thật kỹ nội dung thực tế các bảng dưới đây và đưa ra nhận xét chi tiết, rõ ràng về nội dung bài làm của từng nhóm (nêu rõ tên bảng, từng nhóm làm được ý nào hay, phần nào cần bổ sung nếu có). Để `submission`: null.",
                  "",
                  boardsDigest
                ].join("\n"),
                isAdmin: true,
                userName,
                sections: []
              }
            });
            replyText = followUp.reply || replyText;
          }
        } catch (readErr) {
          replyText = `⚠️ Em chưa đọc được nội dung các bảng khác: ${readErr.message || "Lỗi không xác định."}`;
        }
      } else if (
        isTeacher &&
        !session.pendingSubmission &&
        rawActionTitle === "ACTION_BULK_CONTENT_REVIEW" &&
        typeof onTeacherBulkContentReview === "function"
      ) {
        const aiSub = aiData.submission || {};
        const groupHint = String(aiSub.groupName || "").trim().toLowerCase();
        const forceStatus =
          groupHint === "pass" || /\bdat\b/i.test(normUserText)
            ? "pass"
            : groupHint === "needs_revision"
            ? "needs_revision"
            : "";
        const extraInstruction = String(aiSub.content || text || "").trim().slice(0, 320);

        try {
          const report = await onTeacherBulkContentReview({
            boardId: requestBoardId,
            forceStatus,
            extraInstruction
          });

          if (!report || report.groupReports.length === 0) {
            replyText = `Dạ thưa Thầy, hiện trên bảng **"${ctx.title || "DT Padlet"}"** chưa có bài làm nào của các nhóm để đọc và nhận xét ạ.`;
          } else {
            const detailLines = report.groupReports
              .slice(0, 14)
              .map((g, idx) => {
                const badge = g.status === "pass" ? "✅ Đạt" : "⚠️ Cần bổ sung";
                return `${idx + 1}. **${g.groupTitle}** (${badge}): ${g.comment}`;
              })
              .join("\n");
            replyText =
              `📝 Dạ em đã đọc toàn bộ nội dung bài làm của **${report.groupReports.length} nhóm** trên bảng **"${ctx.title || "DT Padlet"}"** và đăng nhận xét riêng sát nội dung cho từng nhóm rồi ạ:\n\n` +
              detailLines +
              (report.groupReports.length > 14 ? `\n... và ${report.groupReports.length - 14} nhóm khác.` : "");
          }
        } catch (contentErr) {
          replyText = `⚠️ Em chưa hoàn tất đọc và nhận xét nội dung các nhóm: ${contentErr.message || "Lỗi không xác định."}`;
        }
      } else if (
        isTeacher &&
        !session.pendingSubmission &&
        rawActionTitle === "ACTION_SCAN_DELETE_COMMENTS" &&
        typeof onTeacherScanDeleteComments === "function"
      ) {
        try {
          const report = await onTeacherScanDeleteComments({ boardId: requestBoardId });
          if (!report || report.totalScanned === 0) {
            replyText = "Dạ thưa Thầy, hiện trên bảng chưa có bình luận nào của học sinh cần quét ạ.";
          } else if (report.deletedItems.length === 0) {
            replyText = `✅ Dạ em đã đọc lại toàn bộ **${report.totalScanned} bình luận cũ** của học sinh trên bảng — tất cả đều lịch sự và đúng trọng tâm, không có bình luận nào bị xóa ạ!`;
          } else {
            const listText = report.deletedItems
              .slice(0, 12)
              .map((d, i) => `${i + 1}. **${d.authorName}** (bài "${d.postTitle}"): "${d.text}" → ${d.reason}`)
              .join("\n");
            replyText =
              `🧹 Dạ em đã đọc lại **${report.totalScanned} bình luận cũ** của học sinh và **tự động xóa ${report.deletedItems.length} bình luận chưa chuẩn mực / ngoài luồng** rồi ạ:\n\n` +
              listText +
              (report.deletedItems.length > 12 ? `\n... và ${report.deletedItems.length - 12} bình luận khác.` : "");
          }
        } catch (scanErr) {
          replyText = `⚠️ Em chưa hoàn tất quét bình luận cũ: ${scanErr.message || "Lỗi không xác định."}`;
        }
      } else if (
        isTeacher &&
        !session.pendingSubmission &&
        ["ACTION_BULK_PASS_ALL", "ACTION_BULK_WARN_ALL"].includes(rawActionTitle) &&
        typeof onTeacherBulkBoardAction === "function"
      ) {
        const aiSub = aiData.submission || {};
        const actionStatus = rawActionTitle === "ACTION_BULK_WARN_ALL" ? "needs_revision" : "pass";
        const defaultComment =
          actionStatus === "pass"
            ? `Bài làm của nhóm đã đầy đủ nội dung theo yêu cầu của bảng "${ctx.title || "DT Padlet"}". Các bạn làm rất tốt, tiếp tục phát huy nhé!`
            : `Nhóm vui lòng kiểm tra lại và bổ sung đầy đủ nội dung theo yêu cầu của bảng "${ctx.title || "DT Padlet"}" nhé!`;
        const commentText = (sanitizePostedReviewComment(aiSub.content || "") || defaultComment).slice(0, 480);
        const requestedScope =
          String(aiSub.groupName || "").trim().toLowerCase() === "warn_only" ||
          /can bo sung|chua dat/i.test(normUserText)
            ? "warn_only"
            : "all_groups";

        try {
          const report = await onTeacherBulkBoardAction({
            boardId: requestBoardId,
            status: actionStatus,
            commentText,
            scope: requestedScope
          });

          if (!report || report.updatedCount === 0) {
            replyText = `Dạ thưa Thầy, hiện trên bảng **"${ctx.title || "DT Padlet"}"** không có thẻ học sinh nào cần cập nhật thêm ạ.`;
          } else {
            const statusLabel = actionStatus === "pass" ? "🤖 AI: Đạt" : "⚠️ AI: Cần bổ sung";
            const groupSummary =
              Array.isArray(report.updatedGroups) && report.updatedGroups.length > 0
                ? `\n• **Các nhóm/cột đã cập nhật:** ${report.updatedGroups.join(", ")}`
                : "";
            replyText =
              `✅ Dạ em đã cập nhật hàng loạt **${report.updatedCount} thẻ** ngay trên bảng **"${ctx.title || "DT Padlet"}"** rồi ạ!\n` +
              `• **Đánh giá mới:** ${statusLabel} *(đã thay thế toàn bộ bình luận AI cũ)*${groupSummary}\n` +
              `• **Nội dung đã nhắn:** "${commentText}"`;
          }
        } catch (bulkErr) {
          replyText = `⚠️ Em chưa cập nhật hàng loạt được: ${bulkErr.message || "Lỗi không xác định."}`;
        }
      } else if (
        isTeacher &&
        !session.pendingSubmission &&
        typeof onTeacherBoardAction === "function" &&
        ["ACTION_COMMENT_WARN", "ACTION_COMMENT_PASS", "ACTION_COMMENT_ONLY"].includes(rawActionTitle)
      ) {
        const aiSub = aiData.submission || {};
        const commentText = sanitizePostedReviewComment(aiSub.content || "").slice(0, 480);
        const targetInfo = findTargetPostForTeacherAction(ctx, aiSub, text);

        if (targetInfo && commentText) {
          try {
            const actionStatus =
              rawActionTitle === "ACTION_COMMENT_WARN"
                ? "needs_revision"
                : rawActionTitle === "ACTION_COMMENT_PASS"
                ? "pass"
                : null;

            await onTeacherBoardAction({
              boardId: requestBoardId,
              post: targetInfo.post,
              status: actionStatus,
              commentText
            });

            const statusLabel =
              actionStatus === "needs_revision"
                ? "⚠️ AI: Cần bổ sung"
                : actionStatus === "pass"
                ? "🤖 AI: Đạt"
                : "Giữ nguyên trạng thái";
            const colLabel = targetInfo.sectionTitle ? `[${targetInfo.sectionTitle}] ` : "";
            replyText =
              `✅ Dạ em đã cập nhật trực tiếp lên thẻ **${colLabel}"${targetInfo.post.title || "(Không tiêu đề)"}"** (${targetInfo.post.authorName || "HS"}) trên bảng **"${ctx.title || "DT Padlet"}"** rồi ạ!\n` +
              `• **Đánh giá:** ${statusLabel} *(đã thay thế bình luận AI cũ nếu có)*\n` +
              `• **Nội dung đã nhắn:** "${commentText}"`;
          } catch (actErr) {
            replyText = `⚠️ Em chưa ghi được bình luận lên thẻ của nhóm: ${actErr.message || "Lỗi không xác định."}`;
          }
        } else if (!targetInfo) {
          replyText = `${replyText}\n\n⚠️ *(Em chưa tìm thấy thẻ bài đăng nào trong cột/nhóm Thầy vừa nêu trên bảng hiện tại để gắn bình luận ạ!)*`;
        }
      }

      if (session.pendingSubmission && session.pendingSubmission.status !== "submitted") {
        const sections = Array.isArray(ctx.sections) ? ctx.sections : [];
        const sub = session.pendingSubmission;
        const aiSub = aiData.submission || {};

        // Cập nhật tiêu đề & mô tả từ AI gợi ý
        if (aiSub.title) sub.draft.title = aiSub.title;
        if (aiSub.content) sub.draft.content = aiSub.content;

        // Xác định nhóm/cột từ AI hoặc đối chiếu trực tiếp từ tin nhắn / tên tài khoản
        let matchedSec = null;
        if (aiSub.sectionId) {
          matchedSec = sections.find((s) => s.id === aiSub.sectionId) || null;
        }
        if (!matchedSec && aiData.detectedGroup) {
          matchedSec = matchSectionByText(aiData.detectedGroup, sections);
        }
        if (!matchedSec && text) {
          matchedSec = matchSectionByText(text, sections);
        }
        if (!matchedSec && !aiData.needsGroup && !isTeacher && userName) {
          matchedSec = matchSectionByText(userName, sections);
        }

        if (matchedSec) {
          sub.draft.sectionId = matchedSec.id;
          sub.draft.groupName = aiSub.groupName || aiData.detectedGroup || matchedSec.title;
        } else if (!isTeacher && (aiSub.groupName || aiData.detectedGroup)) {
          sub.draft.groupName = aiSub.groupName || aiData.detectedGroup;
        }

        if (!isTeacher && sub.draft.groupName) {
          sub.draft.title = ensureGroupInTitle(
            sub.draft.title || stripExtension(sub.file.name),
            sub.draft.groupName
          );
          if (!sub.draft.authorName) {
            sub.draft.authorName = sub.draft.groupName;
          }
        }

        // Với Thầy Lội: chỉ hỏi cột nếu bảng có chia cột mà chưa chọn; với học sinh: bắt buộc hỏi nhóm
        const missingGroup = isTeacher
          ? sections.length > 0 && !sub.draft.sectionId
          : Boolean(aiData.needsGroup && !matchedSec && !sub.draft.groupName) ||
            (sections.length > 0 && !sub.draft.sectionId);

        if (missingGroup) {
          sub.status = "asking_group";
          showGroupPicker = sections.length > 0;
        } else {
          sub.status = "ready";
        }
      }

      if (
        session.pendingSubmission &&
        session.pendingSubmission.status === "asking_group" &&
        !/(nhóm|tổ|cột)/i.test(replyText)
      ) {
        replyText += isTeacher
          ? "\n\nThầy muốn em đăng tệp này vào **cột nào** trên bảng ạ?"
          : "\n\nBạn cho tôi biết mình thuộc **nhóm nào** để tôi tạo bản xem trước và đăng đúng nhóm nhé?";
      }

      session.messages.push({
        id: `a_${Date.now()}`,
        role: "assistant",
        text: replyText,
        showGroupPicker
      });
    } catch (err) {
      session.messages.push({
        id: `err_${Date.now()}`,
        role: "assistant",
        text: `⚠️ ${err.message || "Đã xảy ra lỗi khi liên hệ Trợ lý AI."}`
      });
    } finally {
      session.isSending = false;
      if (dom.btnSend) dom.btnSend.disabled = false;
      renderMessages();
    }
  }

  /**
   * Xác nhận tải tệp lên Google Drive và đăng bài lên bảng DT Padlet.
   */
  async function handleConfirmSubmission() {
    const session = getSession();
    const sub = session.pendingSubmission;
    if (!sub || sub.status === "submitting" || sub.status === "submitted") return;

    if (isBoardLocked()) {
      showToast("Bảng này đang bị khóa, không thể nộp bài mới.", "warning");
      return;
    }

    syncDraftFieldsFromDom();

    const ctx = getBoardContext();
    const sections = Array.isArray(ctx.sections) ? ctx.sections : [];
    const title = String(sub.draft.title || "").trim();
    const content = String(sub.draft.content || "").trim();
    const sectionId = sections.length > 0 ? String(sub.draft.sectionId || "").trim() : "";

    if (sections.length > 0 && !sectionId) {
      showToast("Vui lòng chọn đúng cột / nhóm trước khi nộp bài nhé!", "warning");
      document.getElementById("aiPreviewSection")?.focus();
      return;
    }

    if (!title) {
      showToast("Vui lòng nhập tiêu đề bài đăng.", "warning");
      document.getElementById("aiPreviewTitle")?.focus();
      return;
    }

    let activeUser = getCurrentUser();
    if (!activeUser) {
      const authorName = String(sub.draft.authorName || sub.draft.groupName || "").trim();
      if (!authorName) {
        showToast("Vui lòng nhập Tên học sinh hoặc Tên nhóm để đăng bài.", "warning");
        document.getElementById("aiPreviewAuthor")?.focus();
        return;
      }
      try {
        sub.status = "submitting";
        renderMessages();
        activeUser = await ensureGuestLogin(authorName);
      } catch (err) {
        sub.status = "ready";
        renderMessages();
        showToast(err.message || "Không thể đăng nhập nhanh.", "error");
        return;
      }
    }

    sub.status = "submitting";
    renderMessages();

    try {
      const uploaded = await uploadFileToDrive(sub.file);
      const isTeacher = Boolean(isAdminUser());
      const needsApproval = Boolean(ctx.requireApproval && !isTeacher);

      await publishPost(
        {
          title,
          content,
          sectionId,
          cardColor: "#ffffff",
          fileUrl: uploaded.fileUrl,
          fileName: uploaded.fileName,
          fileType: uploaded.fileType,
          linkUrl: "",
          approvalStatus: needsApproval ? "pending" : "approved",
          postType: "normal",
          poll: null
        },
        activeUser
      );

      const chosenSection = sections.find((s) => s.id === sectionId);
      const secNote = chosenSection ? ` vào cột **${chosenSection.title}**` : "";
      const approvalNote = needsApproval
        ? "\n⏳ Bài của bạn đang ở trạng thái **Chờ Giáo viên duyệt**."
        : "";

      revokeSessionPreviewUrl(session);
      session.pendingSubmission = null;

      session.messages.push({
        id: `done_${Date.now()}`,
        role: "assistant",
        text: isTeacher
          ? `🎉 Dạ em đã tải tệp **${uploaded.fileName}** lên Google Drive và đăng **"${title}"**${secNote} thành công!\nThầy cần em làm gì thêm nữa không ạ?`
          : `🎉 Đã tải tệp **${uploaded.fileName}** lên Google Drive và nộp bài **"${title}"**${secNote} thành công!${approvalNote}\nBạn cần tôi hỗ trợ thêm điều gì không?`
      });

      showToast(isTeacher ? "Đã đăng bài qua Trợ lý AI thành công!" : "Đã nộp bài qua Trợ lý AI thành công!", "success");
      renderMessages();
    } catch (err) {
      sub.status = "ready";
      renderMessages();
      showToast(err.message || "Không thể nộp bài. Vui lòng thử lại.", "error");
    }
  }

  function handleCancelSubmission() {
    const session = getSession();
    if (!session.pendingSubmission) return;
    revokeSessionPreviewUrl(session);
    session.pendingSubmission = null;
    session.messages.push({
      id: `cancel_${Date.now()}`,
      role: "assistant",
      text: isAdminUser()
        ? "Dạ em đã hủy bản xem trước tệp vừa rồi ạ. Thầy cần em hỗ trợ gì tiếp theo ạ?"
        : "Đã hủy bản xem trước tệp vừa rồi. Bạn có thể tiếp tục hỏi bài hoặc gửi tệp khác bất cứ lúc nào nhé!"
    });
    renderMessages();
  }

  // Gắn sự kiện DOM
  dom.toggleBtn?.addEventListener("click", () => {
    if (isOpen) closePanel();
    else openPanel();
  });

  dom.btnClose?.addEventListener("click", closePanel);
  dom.btnReset?.addEventListener("click", resetCurrentSession);

  dom.btnAttach?.addEventListener("click", () => dom.fileInput?.click());
  dom.fileInput?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) handleSelectComposerFile(file);
  });
  dom.composerFileRemove?.addEventListener("click", clearComposerFile);

  dom.form?.addEventListener("submit", handleSendMessage);

  dom.input?.addEventListener("input", autoResizeInput);
  dom.input?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      dom.form?.requestSubmit();
    }
  });

  // Hỗ trợ dán ảnh trực tiếp (Ctrl+V) vào khung chat
  dom.input?.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === "file") {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          handleSelectComposerFile(file);
          break;
        }
      }
    }
  });

  dom.messages?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ai-action]");
    if (!btn) return;
    const action = btn.dataset.aiAction;
    if (action === "pick-group") {
      handlePickGroupChip(btn.dataset.sectionId || "", btn.dataset.sectionTitle || "");
    } else if (action === "confirm-submission") {
      handleConfirmSubmission();
    } else if (action === "cancel-submission") {
      handleCancelSubmission();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen) {
      closePanel();
    }
  });

  return {
    syncVisibility,
    openPanel,
    closePanel
  };
}
