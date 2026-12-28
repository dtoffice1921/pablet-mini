import {
  GAS_UPLOAD_URL,
  AI_ASSISTANT_CONFIG,
  isDriveUploadConfigured
} from "./config.js?v=24";
import {
  validateAttachmentFile,
  readFileAsBase64,
  uploadFileToDrive,
  formatFileSize
} from "./drive.js?v=24";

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

/**
 * Chuẩn bị dữ liệu đính kèm gửi lên Gemini qua Google Apps Script.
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
      attachment: compressed,
      pendingFileMeta: meta
    };
  }

  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (isPdf && file.size <= AI_ASSISTANT_CONFIG.maxInlinePdfBytes) {
    const encoded = await readFileAsBase64(file);
    meta.canInspectContent = true;
    return {
      attachment: {
        base64Data: encoded.base64Data,
        mimeType: "application/pdf"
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
 * Gửi yêu cầu trò chuyện tới cầu nối Google Apps Script -> Gemini API.
 */
async function requestAiChat({ message, messages, boardContext, attachment, pendingFileMeta }) {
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
        pendingFileMeta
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
function buildBoardPostsSummary(sections, posts, boardTitle = "") {
  const safeSections = Array.isArray(sections) ? sections : [];
  const safePosts = Array.isArray(posts) ? posts : [];
  const MAX_CHARS = 10000;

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
      const compactContent = String(p.content).replace(/\s+/g, " ").trim().slice(0, 200);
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
  const lines = [
    `[DỮ LIỆU THỰC TẾ CÁC BÀI ĐĂNG ĐANG MỞ TRÊN BẢNG HIỆN TẠI${boardLabel} — Tổng cộng: ${safePosts.length} bài đăng]:`,
    "(CHỈ dựa vào danh sách thực tế của BẢNG HIỆN TẠI dưới đây. Tuyệt đối KHÔNG lấy tiêu chí, tên bài hay yêu cầu của bảng khác áp vào bảng này.)"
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
        .map((p) => {
          const ext = p.fileName ? (String(p.fileName).split(".").pop() || "").toUpperCase() : "";
          const fileTag = p.fileName
            ? `tệp: ${p.fileName} (${p.fileType === "image" ? "Ảnh" : `Tài liệu ${ext}`})`
            : (p.content ? `nội dung chữ (${String(p.content).trim().length} ký tự)` : "không có tệp");
          return `- "${p.title || "(Không tiêu đề)"}" (${p.authorName || "HS"}, ${fileTag})`;
        })
        .join("\n")
    : "(Không có thẻ nào khác trong cột này)";

  const boardPattern = detectBoardProductPattern(allPosts);

  // Tìm các bài hướng dẫn của Giáo viên trên bảng để AI nắm thêm tiêu chí
  const teacherCards = allPosts
    .filter((p) => p.authorIsAdmin)
    .slice(0, 5)
    .map((p) => `- "${p.title}": ${String(p.content || "").slice(0, 220)}${p.fileName ? ` [Tệp: ${p.fileName}]` : ""}`)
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

  const formatSpecificRule = boardPattern.requiresDocFile
    ? "- TRÊN BẢNG NÀY ĐA SỐ NHÓM NỘP TỆP TÀI LIỆU: KHÔNG nhầm ảnh chụp nhóm trên thẻ 'Thành viên' thành tệp sản phẩm. Nếu cột nhóm CHƯA có thẻ nộp tệp tài liệu sản phẩm theo quy cách của bảng/hướng dẫn của Thầy -> đánh giá CẦN BỔ SUNG (NEEDS_REVISION)."
    : "- KHÔNG TỰ Ý ĐÒI HỎI TỆP PPTX/PDF/DOCX NẾU BẢNG NÀY KHÔNG YÊU CẦU: Nếu học sinh nộp bài dạng nội dung chữ, danh sách thành viên (khi cột nhóm đã có thêm các thẻ hoạt động khác) hoặc hình ảnh phù hợp với các thẻ hướng dẫn của Giáo viên trên BẢNG NÀY -> đánh giá ĐẠT (PASS). Chỉ yêu cầu bổ sung tệp cụ thể nếu Hướng dẫn riêng của Thầy hoặc thẻ hướng dẫn của Giáo viên trên BẢNG NÀY nêu rõ.";

  const reviewInstruction = [
    `[CHẾ ĐỘ KIỂM TRA & DUYỆT BÀI NỘP TỰ ĐỘNG CHO BẢNG "${boardContext.title || "DT Padlet"}"]:`,
    "Nhiệm vụ của bạn là kiểm tra bài đăng dưới đây của học sinh/nhóm, CHỈ đối chiếu với tiêu đề/mô tả của BẢNG HIỆN TẠI, các thẻ hướng dẫn của Giáo viên trên BẢNG NÀY và hướng dẫn riêng của Thầy Lội cho BẢNG NÀY.",
    teacherCards ? `Các thẻ hướng dẫn do Giáo viên đăng trên BẢNG NÀY:\n${teacherCards}` : "",
    boardPattern.summary ? `Bối cảnh nộp bài thực tế của lớp trên BẢNG NÀY:\n${boardPattern.summary}` : "",
    boardContext.aiPrompt ? `Tiêu chí / hướng dẫn riêng của Thầy Lội cho BẢNG NÀY (ƯU TIÊN TUYỆT ĐỐI):\n${boardContext.aiPrompt}` : "",
    "",
    "NGUYÊN TẮC ĐÁNH GIÁ CHÍNH XÁC THEO ĐÚNG BẢNG HIỆN TẠI:",
    formatSpecificRule,
    "- ĐẠT (PASS): Bài đăng có nội dung nghiêm túc, đúng chủ đề/hoạt động của BẢNG NÀY và đáp ứng yêu cầu trong hướng dẫn của Thầy (hoặc là thẻ danh sách thành viên đầy đủ trong cột nhóm đã có các thẻ bài làm/hoạt động khác).",
    "- CẦN BỔ SUNG (NEEDS_REVISION): Bài đăng trống rỗng/quá sơ sài, lạc đề hoàn toàn, thiếu rõ rệt yêu cầu trong hướng dẫn riêng của Thầy trên BẢNG NÀY, hoặc cột nhóm mới chỉ có duy nhất 1 thẻ danh sách thành viên mà chưa có bất kỳ thẻ bài làm/hoạt động/sản phẩm nào khác.",
    "- Câu nhận xét trong trường `reply` phải ngắn gọn (1–3 câu, TỐI ĐA 380 ký tự), lịch sự, khích lệ, xưng 'tôi' và nói thẳng với nhóm/học sinh. Nếu CẦN BỔ SUNG phải chỉ rõ thiếu phần nào và nhắc bấm nút ✏️ Sửa bài hoặc dấu + dưới tên nhóm để bổ sung.",
    "- QUAN TRỌNG: Đây là bình luận nhận xét trực tiếp dưới bài ĐÃ ĐĂNG trên bảng, KHÔNG phải khung chat xem trước — TUYỆT ĐỐI KHÔNG nhắc đến 'bản xem trước' hay bấm nút 'Xác nhận nộp bài'!",
    "",
    "BẮT BUỘC TRẢ VỀ ĐÚNG CẤU TRÚC JSON:",
    '- Đặt `needsGroup`: false.',
    '- Đặt `submission.ready`: true nếu ĐẠT, false nếu CẦN BỔ SUNG.',
    '- Đặt `submission.title`: chính xác chuỗi "PASS" nếu ĐẠT, hoặc "NEEDS_REVISION" nếu CẦN BỔ SUNG.',
    '- Đặt `submission.content`: lý do ngắn gọn 1 dòng (tối đa 120 ký tự).'
  ]
    .filter(Boolean)
    .join("\n");

  const fileExt = post.fileName ? (String(post.fileName).split(".").pop() || "").toUpperCase() : "";
  const targetPostText = [
    "Hãy kiểm tra bài nộp sau của học sinh:",
    `- Cột / Nhóm: ${sectionLabel}`,
    `- Vị trí thẻ: ${cardPositionLabel}`,
    `- Người đăng: ${post.authorName || "Học sinh"}`,
    `- Tiêu đề: ${post.title || "(Trống)"}`,
    `- Nội dung: ${post.content ? String(post.content).slice(0, 1200) : "(Không có nội dung chữ)"}`,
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
      sections
    },
    attachment: aiAttachment,
    pendingFileMeta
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

  const comment = String(aiData.reply || "").trim().slice(0, 480) ||
    (isPass
      ? "Bài nộp của nhóm đã đầy đủ yêu cầu. Làm tốt lắm!"
      : "Bài nộp có vẻ còn thiếu thông tin hoặc tệp sản phẩm. Các bạn bấm ✏️ Sửa bài để bổ sung nhé!");

  const shortNote = String(aiData.submission?.content || comment).trim().slice(0, 220);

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

      const teacherModePrompt = isTeacher
        ? [
            `[CHẾ ĐỘ GIÁO VIÊN - THẦY LỘI ĐANG ĐĂNG NHẬP TRÊN BẢNG "${ctx.title || "DT Padlet"}"]: Người đang trò chuyện là chính Thầy Lội (Giáo viên / Chủ bảng), KHÔNG phải học sinh. Hãy xưng 'em' và gọi là 'Thầy' một cách lễ phép, ngắn gọn.`,
            `QUAN TRỌNG: Mọi kiểm tra, nhận xét và thao tác CHỈ được áp dụng cho BẢNG HIỆN TẠI "${ctx.title || "DT Padlet"}". Tuyệt đối KHÔNG lấy nội dung, tên bài hay tiêu chí từ bảng khác.`,
            "Hỗ trợ Thầy kiểm tra tiến độ nộp bài trên bảng, soạn bài, tạo câu hỏi, nhận xét hoặc chuẩn bị đăng tài liệu/bài mẫu lên bảng (nếu bảng có nhiều cột và Thầy gửi tệp mà chưa chỉ định cột thì hỏi Thầy muốn đăng vào cột nào).",
            !session.pendingSubmission
              ? [
                  "QUYỀN THỰC THI TRỰC TIẾP TRÊN BẢNG HIỆN TẠI KHI THẦY RA LỆNH:",
                  "A. Nếu Thầy yêu cầu NHẮN BÌNH LUẬN hoặc SỬA ĐÁNH GIÁ AI cho TẤT CẢ CÁC NHÓM / TOÀN BỘ BẢNG (ví dụ: 'Nhận xét đạt tất cả các nhóm, sửa bình luận lại', 'Đổi hết các bài đang cần bổ sung sang đạt'):",
                  "- BẮT BUỘC dùng hành động hàng loạt (KHÔNG được sửa chỉ 1 nhóm đơn lẻ!):",
                  '  + `submission.ready`: true',
                  '  + `submission.title`: chính xác "ACTION_BULK_PASS_ALL" (đổi sang 🤖 Đạt và thay bình luận AI khen cho tất cả các nhóm trên bảng hiện tại) hoặc "ACTION_BULK_WARN_ALL" (đổi sang ⚠️ Cần bổ sung và thay bình luận AI nhắc cho tất cả các nhóm).',
                  '  + `submission.sectionId`: ""',
                  '  + `submission.groupName`: "warn_only" (nếu Thầy chỉ muốn sửa các thẻ đang bị Cần bổ sung), hoặc "all_groups" (nếu Thầy muốn cập nhật toàn bộ các nhóm trên bảng hiện tại).',
                  '  + `submission.content`: mẫu bình luận tiếng Việt lịch sự, khích lệ, đúng chủ đề của BẢNG HIỆN TẠI (<= 320 ký tự, xưng "tôi" với học sinh, KHÔNG nêu tên riêng 1 nhóm cụ thể vì sẽ dùng cho nhiều nhóm).',
                  "B. Nếu Thầy yêu cầu NHẮN VÀO BÌNH LUẬN hoặc SỬA LẠI ĐÁNH GIÁ AI cho MỘT NHÓM / MỘT THẺ CỤ THỂ trên bảng hiện tại:",
                  "- Hãy trả về hành động thực thi trong đối tượng `submission` (KHÔNG chỉ hứa miệng!):",
                  '  + `submission.ready`: true',
                  '  + `submission.title`: chính xác "ACTION_COMMENT_WARN" (đổi sang ⚠️ Cần bổ sung và thay bình luận AI), hoặc "ACTION_COMMENT_PASS" (đổi sang 🤖 Đạt và thay bình luận AI), hoặc "ACTION_COMMENT_ONLY" (chỉ nhắn bình luận AI mới mà không đổi nhãn).',
                  '  + `submission.sectionId`: id chính xác của cột/nhóm mục tiêu (lấy từ danh sách cột của bảng hiện tại ở trên).',
                  '  + `submission.groupName`: tên cột/nhóm hoặc tác giả mục tiêu (nếu Thầy chỉ đích danh thẻ thứ 1 hay thẻ thứ 2 thì ghi rõ ví dụ "Nhóm 8 | thẻ 1" hoặc "Nhóm 6 | thẻ 2").',
                  '  + `submission.content`: nội dung bình luận tiếng Việt lịch sự, rõ ràng, ngắn gọn (<= 380 ký tự) sẽ được tự động đăng ngay dưới thẻ bài của nhóm (xưng "tôi" với học sinh, nhắc cụ thể điều Thầy dặn).',
                  "C. Nếu Thầy yêu cầu QUÉT / ĐỌC LẠI CÁC BÌNH LUẬN CŨ CỦA HỌC SINH TRÊN BẢNG VÀ XÓA CÁC BÌNH LUẬN KHÔNG LỊCH SỰ / CHƯA CHUẨN MỰC / NGOÀI LUỒNG:",
                  '- Đặt `submission`: { "ready": true, "title": "ACTION_SCAN_DELETE_COMMENTS", "content": "", "sectionId": "", "groupName": "" }.',
                  "- Nếu Thầy chỉ hỏi thông tin bình thường (không ra lệnh nhắn/sửa/xóa bình luận) thì để `submission`: null."
                ].join("\n")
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
        pendingFileMeta
      });

      const boardSwitchedDuringRequest = currentBoardId !== requestBoardId;
      let showGroupPicker = false;
      let replyText = aiData.reply || (isTeacher ? "Dạ em đã nhận được yêu cầu của Thầy ạ." : "Tôi đã nhận được thông tin của bạn.");

      let rawActionTitle = String(aiData.submission?.title || "").trim().toUpperCase();

      // Bảo vệ chống sửa nhầm 1 nhóm khi Thầy rõ ràng yêu cầu "tất cả các nhóm / toàn bảng"
      const normUserText = normalizeVi(text);
      const asksForAllGroups =
        /(tat ca|toan bo|toan bang|het cac nhom|moi nhom|ca lop|cac nhom deu)/i.test(normUserText) &&
        !/\b(?:nhom|to)\s*\d+\b/i.test(normUserText);
      if (asksForAllGroups && rawActionTitle === "ACTION_COMMENT_PASS") {
        rawActionTitle = "ACTION_BULK_PASS_ALL";
      } else if (asksForAllGroups && rawActionTitle === "ACTION_COMMENT_WARN") {
        rawActionTitle = "ACTION_BULK_WARN_ALL";
      }

      if (
        boardSwitchedDuringRequest &&
        [
          "ACTION_SCAN_DELETE_COMMENTS",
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
        const commentText = String(aiSub.content || defaultComment).trim().slice(0, 480);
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
        const commentText = String(aiSub.content || "").trim().slice(0, 480);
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
