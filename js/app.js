import {
  isFirebaseReady,
  isAdminUser,
  loginWithGoogle,
  logoutUser,
  subscribeAuth,
  subscribeBoardSettings,
  saveBoardSettings,
  subscribePosts,
  createPost,
  updatePost,
  deletePost,
  togglePostLike,
  subscribeComments,
  addComment,
  deleteComment
} from "./firebase.js";

import {
  validateAttachmentFile,
  uploadFileToDrive,
  formatFileSize
} from "./drive.js";

import { DEFAULT_BOARD_SETTINGS } from "./config.js";

/* ==========================================================================
   Trạng thái ứng dụng
   ========================================================================== */
const state = {
  user: null,
  isAdmin: false,
  isDemoMode: !isFirebaseReady(),
  boardSettings: { ...DEFAULT_BOARD_SETTINGS },
  posts: [],
  commentsByPost: new Map(),
  commentUnsubscribers: new Map(),
  searchQuery: "",
  selectedCardColor: "#ffffff",
  selectedBoardBg: "slate",
  // Trạng thái tệp trong hộp thoại tạo/sửa bài
  pendingFile: null,
  existingAttachment: {
    fileUrl: "",
    fileName: "",
    fileType: "none"
  },
  isSubmitting: false
};

/* ==========================================================================
   Tham chiếu phần tử DOM
   ========================================================================== */
const el = {
  boardTitle: document.getElementById("boardTitle"),
  boardDescription: document.getElementById("boardDescription"),
  adminBadge: document.getElementById("adminBadge"),
  btnBoardSettings: document.getElementById("btnBoardSettings"),
  btnLogin: document.getElementById("btnLogin"),
  userChip: document.getElementById("userChip"),
  userAvatar: document.getElementById("userAvatar"),
  userName: document.getElementById("userName"),
  btnLogout: document.getElementById("btnLogout"),
  demoBanner: document.getElementById("demoBanner"),
  searchInput: document.getElementById("searchInput"),
  postCount: document.getElementById("postCount"),
  btnNewPostTop: document.getElementById("btnNewPostTop"),
  fabAddPost: document.getElementById("fabAddPost"),
  loadingBoard: document.getElementById("loadingBoard"),
  emptyBoard: document.getElementById("emptyBoard"),
  emptyBoardHint: document.getElementById("emptyBoardHint"),
  postsGrid: document.getElementById("postsGrid"),
  // Modal bài đăng
  postModal: document.getElementById("postModal"),
  postModalTitle: document.getElementById("postModalTitle"),
  postForm: document.getElementById("postForm"),
  postIdInput: document.getElementById("postIdInput"),
  postTitleInput: document.getElementById("postTitleInput"),
  postContentInput: document.getElementById("postContentInput"),
  colorPicker: document.getElementById("colorPicker"),
  postFileInput: document.getElementById("postFileInput"),
  filePreviewBox: document.getElementById("filePreviewBox"),
  filePreviewImg: document.getElementById("filePreviewImg"),
  filePreviewName: document.getElementById("filePreviewName"),
  filePreviewInfo: document.getElementById("filePreviewInfo"),
  btnRemoveFile: document.getElementById("btnRemoveFile"),
  btnSubmitPost: document.getElementById("btnSubmitPost"),
  btnSubmitPostText: document.getElementById("btnSubmitPostText"),
  // Modal cài đặt bảng
  settingsModal: document.getElementById("settingsModal"),
  settingsForm: document.getElementById("settingsForm"),
  boardTitleInput: document.getElementById("boardTitleInput"),
  boardDescInput: document.getElementById("boardDescInput"),
  boardBgPicker: document.getElementById("boardBgPicker"),
  btnSaveSettings: document.getElementById("btnSaveSettings"),
  // Lightbox
  lightboxModal: document.getElementById("lightboxModal"),
  lightboxImg: document.getElementById("lightboxImg"),
  lightboxCaption: document.getElementById("lightboxCaption"),
  lightboxOriginalLink: document.getElementById("lightboxOriginalLink"),
  // Toast
  toastContainer: document.getElementById("toastContainer")
};

/* ==========================================================================
   Dữ liệu mẫu kiểm tra giao diện Masonry (khi chưa cấu hình Firebase)
   ========================================================================== */
function createSampleSvgImage(title, subtitle, bg1, bg2) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${bg1}"/>
          <stop offset="100%" stop-color="${bg2}"/>
        </linearGradient>
      </defs>
      <rect width="800" height="480" fill="url(#g)" rx="20"/>
      <circle cx="670" cy="110" r="85" fill="rgba(255,255,255,0.16)"/>
      <circle cx="130" cy="390" r="110" fill="rgba(255,255,255,0.12)"/>
      <text x="56" y="215" fill="#ffffff" font-family="sans-serif" font-size="38" font-weight="700">${title}</text>
      <text x="56" y="268" fill="rgba(255,255,255,0.9)" font-family="sans-serif" font-size="22">${subtitle}</text>
    </svg>
  `.trim();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const DEMO_POSTS = [
  {
    id: "demo-1",
    title: "Chào mừng đến với bảng tương tác Pablet Mini",
    content: "Đây là dữ liệu mẫu giúp bạn kiểm tra bố cục lưới xếp gạch (Masonry) trên máy tính và điện thoại.\n\nSau khi điền khóa Firebase và Google Apps Script vào tệp js/config.js, mọi bài đăng sẽ đồng bộ theo thời gian thực!",
    cardColor: "#dbeafe",
    fileUrl: createSampleSvgImage("Pablet Mini Realtime", "Chia sẻ bài viết, ảnh và tài liệu tức thì", "#2563eb", "#0ea5e9"),
    fileName: "gioi-thieu-pablet-mini.png",
    fileType: "image",
    authorUid: "demo-admin",
    authorName: "Quản trị viên Pablet Mini",
    authorPhoto: "",
    likedBy: ["u1", "u2", "u3"],
    createdAt: { toDate: () => new Date(Date.now() - 1000 * 60 * 15) }
  },
  {
    id: "demo-2",
    title: "Phiếu bài tập tuần 12 (Tài liệu mẫu)",
    content: "Các bạn tải phiếu bài tập PDF bên dưới, hoàn thành và chụp ảnh bài làm đăng trực tiếp lên bảng nhé.",
    cardColor: "#fef9c3",
    fileUrl: "https://drive.google.com/",
    fileName: "Phieu_Bai_Tap_Tuan_12.pdf",
    fileType: "document",
    authorUid: "demo-teacher",
    authorName: "Cô Minh Anh",
    authorPhoto: "",
    likedBy: ["u1", "u2"],
    createdAt: { toDate: () => new Date(Date.now() - 1000 * 60 * 50) }
  },
  {
    id: "demo-3",
    title: "Ghi chú nhanh về tính năng nén ảnh",
    content: "Ảnh chụp từ điện thoại dung lượng lớn sẽ tự động được nén xuống chiều rộng tối đa 1600px (chất lượng 0.8) ngay trên trình duyệt trước khi gửi lên Google Drive.",
    cardColor: "#dcfce7",
    fileUrl: "",
    fileName: "",
    fileType: "none",
    authorUid: "demo-student-1",
    authorName: "Nguyễn Hoàng Nam",
    authorPhoto: "",
    likedBy: ["u1"],
    createdAt: { toDate: () => new Date(Date.now() - 1000 * 60 * 120) }
  },
  {
    id: "demo-4",
    title: "Sơ đồ thí nghiệm thực hành nhóm 2",
    content: "Nhóm 2 gửi hình minh họa bố trí thí nghiệm. Bấm vào ảnh để xem chế độ phóng to (Lightbox).",
    cardColor: "#fce7f3",
    fileUrl: createSampleSvgImage("Thí nghiệm Nhóm 2", "Bấm vào ảnh để mở chế độ Lightbox", "#db2777", "#f97316"),
    fileName: "so-do-thi-nghiem.jpg",
    fileType: "image",
    authorUid: "demo-student-2",
    authorName: "Trần Thảo Vy",
    authorPhoto: "",
    likedBy: ["u1", "u2", "u3", "u4"],
    createdAt: { toDate: () => new Date(Date.now() - 1000 * 60 * 240) }
  },
  {
    id: "demo-5",
    title: "Gợi ý màu nền thẻ pastel",
    content: "Pablet Mini hỗ trợ 6 gam màu pastel dịu mắt giúp phân loại nhóm bài viết, ý tưởng thảo luận hoặc sản phẩm học sinh dễ dàng.",
    cardColor: "#ede9fe",
    fileUrl: "",
    fileName: "",
    fileType: "none",
    authorUid: "demo-student-3",
    authorName: "Lê Quốc Bảo",
    authorPhoto: "",
    likedBy: [],
    createdAt: { toDate: () => new Date(Date.now() - 1000 * 60 * 360) }
  }
];

/* ==========================================================================
   Khởi chạy ứng dụng
   ========================================================================== */
function init() {
  bindEvents();

  if (state.isDemoMode) {
    el.demoBanner.classList.remove("hidden");
    el.loadingBoard.classList.add("hidden");
    applyBoardSettings(DEFAULT_BOARD_SETTINGS);
    state.posts = DEMO_POSTS;
    state.commentsByPost.set("demo-1", [
      {
        id: "c1",
        authorUid: "demo-student-1",
        authorName: "Nguyễn Hoàng Nam",
        text: "Giao diện rất gọn và dễ nhìn trên điện thoại!"
      }
    ]);
    renderPosts();
    return;
  }

  // Lắng nghe trạng thái đăng nhập
  subscribeAuth((user) => {
    state.user = user;
    state.isAdmin = isAdminUser(user);
    updateAuthUI();
    renderPosts();
  });

  // Lắng nghe cấu hình bảng theo thời gian thực
  subscribeBoardSettings(
    (settings) => applyBoardSettings(settings),
    (err) => showToast("Không thể tải cài đặt bảng: " + getFriendlyError(err), "error")
  );

  // Lắng nghe danh sách bài đăng theo thời gian thực
  subscribePosts(
    (posts) => {
      el.loadingBoard.classList.add("hidden");
      state.posts = posts;
      syncCommentListeners(posts);
      renderPosts();
    },
    (err) => {
      el.loadingBoard.classList.add("hidden");
      showToast("Không thể tải danh sách bài đăng: " + getFriendlyError(err), "error");
    }
  );
}

/* ==========================================================================
   Gắn sự kiện giao diện
   ========================================================================== */
function bindEvents() {
  // Đăng nhập / Đăng xuất
  el.btnLogin.addEventListener("click", handleLogin);
  el.btnLogout.addEventListener("click", handleLogout);

  // Mở hộp thoại đăng bài mới
  el.btnNewPostTop.addEventListener("click", () => openPostModal(null));
  el.fabAddPost.addEventListener("click", () => openPostModal(null));

  // Mở hộp thoại cài đặt bảng
  el.btnBoardSettings.addEventListener("click", openSettingsModal);

  // Tìm kiếm tức thì
  el.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value.trim().toLowerCase();
    renderPosts();
  });

  // Chọn màu nền thẻ
  el.colorPicker.addEventListener("click", (e) => {
    const swatch = e.target.closest(".color-swatch");
    if (!swatch) return;
    selectCardColor(swatch.dataset.color);
  });

  // Chọn màu nền bảng
  el.boardBgPicker.addEventListener("click", (e) => {
    const swatch = e.target.closest(".bg-swatch");
    if (!swatch) return;
    selectBoardBg(swatch.dataset.bg);
  });

  // Chọn và gỡ tệp đính kèm
  el.postFileInput.addEventListener("change", handleFileSelect);
  el.btnRemoveFile.addEventListener("click", clearAttachmentSelection);

  // Gửi biểu mẫu bài đăng & cài đặt bảng
  el.postForm.addEventListener("submit", handlePostFormSubmit);
  el.settingsForm.addEventListener("submit", handleSettingsFormSubmit);

  // Đóng hộp thoại bằng nút đóng hoặc bấm nền mờ
  document.addEventListener("click", (e) => {
    const closeTarget = e.target.closest("[data-close-modal]");
    if (closeTarget) {
      closeModal(closeTarget.dataset.closeModal);
    }
  });

  // Đóng hộp thoại bằng phím Escape
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeModal("lightboxModal");
      if (!state.isSubmitting) {
        closeModal("postModal");
        closeModal("settingsModal");
      }
    }
  });

  // Ủy quyền sự kiện trên lưới bài đăng (sửa, xóa, thả tim, xem ảnh, gửi/xóa bình luận)
  el.postsGrid.addEventListener("click", handleGridClick);
  el.postsGrid.addEventListener("submit", handleGridSubmit);
}

/* ==========================================================================
   Cập nhật giao diện xác thực & cài đặt bảng
   ========================================================================== */
function updateAuthUI() {
  const loggedIn = Boolean(state.user);

  el.btnLogin.classList.toggle("hidden", loggedIn);
  el.userChip.classList.toggle("hidden", !loggedIn);
  el.btnNewPostTop.classList.toggle("hidden", !loggedIn);
  el.fabAddPost.classList.toggle("hidden", !loggedIn);

  el.adminBadge.classList.toggle("hidden", !state.isAdmin);
  el.btnBoardSettings.classList.toggle("hidden", !state.isAdmin);

  if (loggedIn) {
    el.userName.textContent = state.user.displayName || state.user.email;
    el.userAvatar.src = state.user.photoURL || buildFallbackAvatar(state.user.displayName || "U");
    el.emptyBoardHint.textContent = "Nhấn nút 'Đăng bài mới' hoặc dấu '+' ở góc dưới để tạo bài viết đầu tiên.";
  } else {
    el.emptyBoardHint.textContent = "Hãy đăng nhập bằng tài khoản Google để bắt đầu chia sẻ bài viết đầu tiên.";
  }
}

function applyBoardSettings(settings) {
  state.boardSettings = { ...DEFAULT_BOARD_SETTINGS, ...settings };
  el.boardTitle.textContent = state.boardSettings.title;
  el.boardDescription.textContent = state.boardSettings.description;
  document.title = `${state.boardSettings.title} — Pablet Mini`;
  document.body.dataset.boardBg = state.boardSettings.background || "slate";
}

async function handleLogin() {
  if (state.isDemoMode) {
    showToast("Vui lòng điền cấu hình Firebase vào js/config.js để kích hoạt đăng nhập Google.", "warning");
    return;
  }

  try {
    el.btnLogin.disabled = true;
    await loginWithGoogle();
    showToast("Đăng nhập thành công!", "success");
  } catch (err) {
    if (err.code !== "auth/popup-closed-by-user") {
      showToast("Đăng nhập thất bại: " + getFriendlyError(err), "error");
    }
  } finally {
    el.btnLogin.disabled = false;
  }
}

async function handleLogout() {
  try {
    await logoutUser();
    showToast("Bạn đã đăng xuất.", "info");
  } catch (err) {
    showToast("Không thể đăng xuất: " + getFriendlyError(err), "error");
  }
}

/* ==========================================================================
   Đồng bộ bình luận theo thời gian thực cho từng bài đăng
   ========================================================================== */
function syncCommentListeners(posts) {
  const activeIds = new Set(posts.map((p) => p.id));

  // Hủy lắng nghe các bài đăng đã bị xóa
  for (const [postId, unsub] of state.commentUnsubscribers.entries()) {
    if (!activeIds.has(postId)) {
      unsub();
      state.commentUnsubscribers.delete(postId);
      state.commentsByPost.delete(postId);
    }
  }

  // Đăng ký lắng nghe bình luận cho bài đăng mới
  for (const post of posts) {
    if (!state.commentUnsubscribers.has(post.id)) {
      const unsub = subscribeComments(
        post.id,
        (comments) => {
          state.commentsByPost.set(post.id, comments);
          updateCardCommentsDOM(post.id);
        },
        (err) => console.error("Lỗi tải bình luận:", err)
      );
      state.commentUnsubscribers.set(post.id, unsub);
    }
  }
}

/* ==========================================================================
   Hiển thị lưới bài đăng Masonry
   ========================================================================== */
function renderPosts() {
  const keyword = state.searchQuery;
  const filtered = state.posts.filter((post) => {
    if (!keyword) return true;
    const haystack = `${post.title || ""} ${post.content || ""} ${post.authorName || ""}`.toLowerCase();
    return haystack.includes(keyword);
  });

  el.postCount.textContent = `${filtered.length} bài đăng`;

  if (filtered.length === 0) {
    el.postsGrid.innerHTML = "";
    el.emptyBoard.classList.remove("hidden");
    return;
  }

  el.emptyBoard.classList.add("hidden");
  el.postsGrid.innerHTML = filtered.map((post) => renderPostCardHTML(post)).join("");
}

function renderPostCardHTML(post) {
  const likedBy = Array.isArray(post.likedBy) ? post.likedBy : [];
  const isLiked = Boolean(state.user && likedBy.includes(state.user.uid));
  const isAuthor = Boolean(state.user && post.authorUid === state.user.uid);
  const canEdit = !state.isDemoMode && isAuthor;
  const canDelete = !state.isDemoMode && (isAuthor || state.isAdmin);
  const comments = state.commentsByPost.get(post.id) || [];
  const avatarSrc = post.authorPhoto || buildFallbackAvatar(post.authorName || "?");
  const cardBg = isValidHexColor(post.cardColor) ? post.cardColor : "#ffffff";

  let attachmentHTML = "";
  if (post.fileType === "image" && post.fileUrl) {
    attachmentHTML = `
      <div class="post-media" data-action="lightbox" data-url="${escapeAttr(post.fileUrl)}" data-caption="${escapeAttr(post.title || post.fileName || "Ảnh đính kèm")}">
        <img src="${escapeAttr(post.fileUrl)}" alt="${escapeAttr(post.title || "Ảnh đính kèm")}" loading="lazy" />
      </div>
    `;
  } else if (post.fileType === "document" && post.fileUrl) {
    const isPdf = (post.fileName || "").toLowerCase().endsWith(".pdf");
    attachmentHTML = `
      <a class="post-doc-link" href="${escapeAttr(post.fileUrl)}" target="_blank" rel="noopener noreferrer" title="Mở tài liệu trên Google Drive">
        <span class="post-doc-badge ${isPdf ? "pdf" : ""}">${isPdf ? "PDF" : "DOCX"}</span>
        <span class="post-doc-name">${escapeHtml(post.fileName || "Tài liệu đính kèm")}</span>
      </a>
    `;
  }

  const actionsHTML = (canEdit || canDelete)
    ? `
      <div class="post-card-actions">
        ${canEdit ? `
          <button class="post-action-btn" type="button" data-action="edit" data-id="${escapeAttr(post.id)}" title="Sửa bài đăng" aria-label="Sửa bài đăng">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
            </svg>
          </button>` : ""}
        ${canDelete ? `
          <button class="post-action-btn delete" type="button" data-action="delete" data-id="${escapeAttr(post.id)}" title="Xóa bài đăng" aria-label="Xóa bài đăng">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
              <path d="M10 11v6"></path>
              <path d="M14 11v6"></path>
            </svg>
          </button>` : ""}
      </div>
    `
    : "";

  const commentFormHTML = state.user && !state.isDemoMode
    ? `
      <form class="comment-form" data-post-id="${escapeAttr(post.id)}">
        <input class="comment-input" type="text" name="commentText" maxlength="500" placeholder="Viết bình luận..." required autocomplete="off" />
        <button class="comment-submit" type="submit">Gửi</button>
      </form>
    `
    : `<p class="comment-login-hint">${state.isDemoMode ? "Cấu hình Firebase để bật bình luận thời gian thực." : "Đăng nhập Google để thả tim và bình luận."}</p>`;

  return `
    <article class="post-card" data-post-id="${escapeAttr(post.id)}" style="background-color: ${cardBg};">
      <div class="post-card-header">
        <div class="post-author">
          <img class="post-author-avatar" src="${escapeAttr(avatarSrc)}" alt="${escapeAttr(post.authorName || "Thành viên")}" referrerpolicy="no-referrer" />
          <div class="post-author-info">
            <span class="post-author-name">${escapeHtml(post.authorName || "Thành viên")}</span>
            <span class="post-time">${formatRelativeTime(post.createdAt)}</span>
          </div>
        </div>
        ${actionsHTML}
      </div>

      <div class="post-card-body">
        <h3 class="post-title">${escapeHtml(post.title || "")}</h3>
        ${post.content ? `<p class="post-content">${escapeHtml(post.content)}</p>` : ""}
        ${attachmentHTML}
      </div>

      <div class="post-card-footer">
        <button class="react-btn ${isLiked ? "liked" : ""}" type="button" data-action="like" data-id="${escapeAttr(post.id)}">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
          </svg>
          <span>${likedBy.length}</span>
        </button>

        <span class="react-btn" style="cursor:default;">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
          <span class="comment-count" data-comment-count="${escapeAttr(post.id)}">${comments.length}</span>
        </span>
      </div>

      <div class="comments-section">
        <div class="comments-list" data-comments-list="${escapeAttr(post.id)}">
          ${renderCommentsListHTML(post.id, comments)}
        </div>
        ${commentFormHTML}
      </div>
    </article>
  `;
}

function renderCommentsListHTML(postId, comments) {
  return comments
    .map((c) => {
      const canDeleteComment = !state.isDemoMode && Boolean(
        state.user && (c.authorUid === state.user.uid || state.isAdmin)
      );
      return `
        <div class="comment-item">
          <div class="comment-body">
            <span class="comment-author">${escapeHtml(c.authorName || "Thành viên")}:</span>
            <span class="comment-text">${escapeHtml(c.text || "")}</span>
          </div>
          ${canDeleteComment ? `
            <button
              class="comment-delete-btn"
              type="button"
              data-action="delete-comment"
              data-post-id="${escapeAttr(postId)}"
              data-comment-id="${escapeAttr(c.id)}"
              title="Xóa bình luận"
              aria-label="Xóa bình luận"
            >✕</button>
          ` : ""}
        </div>
      `;
    })
    .join("");
}

/**
 * Cập nhật riêng vùng bình luận của một thẻ để tránh vẽ lại toàn bộ lưới khi có bình luận mới.
 */
function updateCardCommentsDOM(postId) {
  const comments = state.commentsByPost.get(postId) || [];
  const listEl = el.postsGrid.querySelector(`[data-comments-list="${CSS.escape(postId)}"]`);
  const countEl = el.postsGrid.querySelector(`[data-comment-count="${CSS.escape(postId)}"]`);
  if (listEl) {
    listEl.innerHTML = renderCommentsListHTML(postId, comments);
  }
  if (countEl) {
    countEl.textContent = String(comments.length);
  }
}

/* ==========================================================================
   Xử lý tương tác trên từng thẻ bài đăng
   ========================================================================== */
async function handleGridClick(e) {
  const mediaTrigger = e.target.closest('[data-action="lightbox"]');
  if (mediaTrigger) {
    openLightbox(mediaTrigger.dataset.url, mediaTrigger.dataset.caption);
    return;
  }

  const actionBtn = e.target.closest("button[data-action]");
  if (!actionBtn) return;

  const action = actionBtn.dataset.action;
  const postId = actionBtn.dataset.id || actionBtn.dataset.postId;

  if (action === "like") {
    if (state.isDemoMode) {
      showToast("Hãy cấu hình Firebase trong js/config.js để thả tim và lưu thời gian thực.", "warning");
      return;
    }
    if (!state.user) {
      showToast("Vui lòng đăng nhập Google để thả tim bài viết.", "warning");
      return;
    }
    const post = state.posts.find((p) => p.id === postId);
    if (!post) return;
    const isLiked = Array.isArray(post.likedBy) && post.likedBy.includes(state.user.uid);
    try {
      await togglePostLike(postId, state.user.uid, isLiked);
    } catch (err) {
      showToast("Không thể cập nhật lượt thích: " + getFriendlyError(err), "error");
    }
    return;
  }

  if (action === "edit") {
    const post = state.posts.find((p) => p.id === postId);
    if (post) openPostModal(post);
    return;
  }

  if (action === "delete") {
    const confirmed = window.confirm("Bạn có chắc muốn xóa bài đăng này? Hành động không thể hoàn tác.");
    if (!confirmed) return;
    try {
      await deletePost(postId);
      showToast("Đã xóa bài đăng.", "success");
    } catch (err) {
      showToast("Không thể xóa bài đăng: " + getFriendlyError(err), "error");
    }
    return;
  }

  if (action === "delete-comment") {
    const commentId = actionBtn.dataset.commentId;
    if (!commentId) return;
    try {
      await deleteComment(postId, commentId);
      showToast("Đã xóa bình luận.", "info");
    } catch (err) {
      showToast("Không thể xóa bình luận: " + getFriendlyError(err), "error");
    }
  }
}

async function handleGridSubmit(e) {
  const form = e.target.closest(".comment-form");
  if (!form) return;
  e.preventDefault();

  if (!state.user) {
    showToast("Vui lòng đăng nhập Google để bình luận.", "warning");
    return;
  }

  const postId = form.dataset.postId;
  const input = form.querySelector(".comment-input");
  const submitBtn = form.querySelector(".comment-submit");
  const text = (input.value || "").trim();
  if (!text) return;

  try {
    submitBtn.disabled = true;
    await addComment(postId, text, state.user);
    input.value = "";
  } catch (err) {
    showToast("Không thể gửi bình luận: " + getFriendlyError(err), "error");
  } finally {
    submitBtn.disabled = false;
  }
}

/* ==========================================================================
   Hộp thoại Tạo / Sửa bài đăng & Tải tệp lên Google Drive
   ========================================================================== */
function openPostModal(post) {
  if (!state.user) {
    showToast("Vui lòng đăng nhập Google để đăng bài.", "warning");
    return;
  }

  el.postForm.reset();
  state.pendingFile = null;

  if (post) {
    el.postModalTitle.textContent = "Chỉnh sửa bài đăng";
    el.btnSubmitPostText.textContent = "Lưu thay đổi";
    el.postIdInput.value = post.id;
    el.postTitleInput.value = post.title || "";
    el.postContentInput.value = post.content || "";
    selectCardColor(post.cardColor || "#ffffff");

    state.existingAttachment = {
      fileUrl: post.fileUrl || "",
      fileName: post.fileName || "",
      fileType: post.fileType || "none"
    };

    if (post.fileType !== "none" && post.fileUrl) {
      showAttachmentPreview({
        name: post.fileName || "Tệp đã đính kèm",
        info: post.fileType === "image" ? "Ảnh hiện có trên Drive" : "Tài liệu hiện có trên Drive",
        imgSrc: post.fileType === "image" ? post.fileUrl : ""
      });
    } else {
      el.filePreviewBox.classList.add("hidden");
    }
  } else {
    el.postModalTitle.textContent = "Đăng bài mới";
    el.btnSubmitPostText.textContent = "Đăng bài";
    el.postIdInput.value = "";
    selectCardColor("#ffffff");
    state.existingAttachment = { fileUrl: "", fileName: "", fileType: "none" };
    el.filePreviewBox.classList.add("hidden");
  }

  openModal("postModal");
  el.postTitleInput.focus();
}

function selectCardColor(hex) {
  state.selectedCardColor = hex;
  el.colorPicker.querySelectorAll(".color-swatch").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.color === hex);
  });
}

function handleFileSelect(e) {
  const file = e.target.files?.[0];
  if (!file) return;

  try {
    const category = validateAttachmentFile(file);
    state.pendingFile = file;

    if (category === "image") {
      const objectUrl = URL.createObjectURL(file);
      showAttachmentPreview({
        name: file.name,
        info: `Ảnh • ${formatFileSize(file.size)} (sẽ tự động nén khi tải lên)`,
        imgSrc: objectUrl
      });
    } else {
      showAttachmentPreview({
        name: file.name,
        info: `Tài liệu • ${formatFileSize(file.size)}`,
        imgSrc: ""
      });
    }
  } catch (err) {
    el.postFileInput.value = "";
    state.pendingFile = null;
    showToast(err.message, "error");
  }
}

function showAttachmentPreview({ name, info, imgSrc }) {
  el.filePreviewName.textContent = name;
  el.filePreviewInfo.textContent = info;
  if (imgSrc) {
    el.filePreviewImg.src = imgSrc;
    el.filePreviewImg.classList.remove("hidden");
  } else {
    el.filePreviewImg.src = "";
    el.filePreviewImg.classList.add("hidden");
  }
  el.filePreviewBox.classList.remove("hidden");
}

function clearAttachmentSelection() {
  el.postFileInput.value = "";
  state.pendingFile = null;
  state.existingAttachment = { fileUrl: "", fileName: "", fileType: "none" };
  el.filePreviewImg.src = "";
  el.filePreviewImg.classList.add("hidden");
  el.filePreviewBox.classList.add("hidden");
}

async function handlePostFormSubmit(e) {
  e.preventDefault();
  if (state.isSubmitting) return;

  const title = el.postTitleInput.value.trim();
  const content = el.postContentInput.value.trim();
  const editingId = el.postIdInput.value.trim();

  if (!title) {
    showToast("Vui lòng nhập tiêu đề bài đăng.", "warning");
    el.postTitleInput.focus();
    return;
  }

  setPostSubmitting(true, state.pendingFile ? "Đang tải tệp lên Drive..." : "Đang lưu bài...");

  try {
    let attachment = { ...state.existingAttachment };

    // Nếu người dùng chọn tệp mới, nén ảnh (nếu là ảnh) và đẩy lên Google Drive
    if (state.pendingFile) {
      attachment = await uploadFileToDrive(state.pendingFile);
    }

    const payload = {
      title,
      content,
      cardColor: state.selectedCardColor,
      fileUrl: attachment.fileUrl,
      fileName: attachment.fileName,
      fileType: attachment.fileType
    };

    if (editingId) {
      await updatePost(editingId, payload);
      showToast("Đã cập nhật bài đăng!", "success");
    } else {
      await createPost(payload, state.user);
      showToast("Đã đăng bài lên bảng thành công!", "success");
    }

    closeModal("postModal");
  } catch (err) {
    showToast(getFriendlyError(err), "error");
  } finally {
    setPostSubmitting(false, editingId ? "Lưu thay đổi" : "Đăng bài");
  }
}

function setPostSubmitting(loading, labelText) {
  state.isSubmitting = loading;
  el.btnSubmitPost.disabled = loading;
  el.btnSubmitPostText.textContent = labelText;
  el.btnSubmitPost.querySelector(".btn-spinner").classList.toggle("hidden", !loading);
}

/* ==========================================================================
   Hộp thoại Cài đặt bảng (Quản trị viên)
   ========================================================================== */
function openSettingsModal() {
  if (!state.isAdmin) return;
  el.boardTitleInput.value = state.boardSettings.title || "";
  el.boardDescInput.value = state.boardSettings.description || "";
  selectBoardBg(state.boardSettings.background || "slate");
  openModal("settingsModal");
}

function selectBoardBg(bgKey) {
  state.selectedBoardBg = bgKey;
  el.boardBgPicker.querySelectorAll(".bg-swatch").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.bg === bgKey);
  });
}

async function handleSettingsFormSubmit(e) {
  e.preventDefault();
  if (!state.isAdmin) return;

  const title = el.boardTitleInput.value.trim();
  const description = el.boardDescInput.value.trim();
  if (!title) {
    showToast("Tiêu đề bảng không được để trống.", "warning");
    return;
  }

  const spinner = el.btnSaveSettings.querySelector(".btn-spinner");
  try {
    el.btnSaveSettings.disabled = true;
    spinner.classList.remove("hidden");
    await saveBoardSettings({
      title,
      description,
      background: state.selectedBoardBg
    });
    showToast("Đã lưu cài đặt bảng!", "success");
    closeModal("settingsModal");
  } catch (err) {
    showToast("Không thể lưu cài đặt bảng: " + getFriendlyError(err), "error");
  } finally {
    el.btnSaveSettings.disabled = false;
    spinner.classList.add("hidden");
  }
}

/* ==========================================================================
   Lightbox & Tiện ích chung
   ========================================================================== */
function openLightbox(url, caption) {
  el.lightboxImg.src = url;
  el.lightboxCaption.textContent = caption || "";
  el.lightboxOriginalLink.href = url;
  openModal("lightboxModal");
}

function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.remove("hidden");
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.add("hidden");
}

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  el.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.25s ease";
    setTimeout(() => toast.remove(), 260);
  }, 4200);
}

function formatRelativeTime(timestamp) {
  if (!timestamp || typeof timestamp.toDate !== "function") {
    return "Vừa xong";
  }
  const date = timestamp.toDate();
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return "Vừa xong";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

function buildFallbackAvatar(name) {
  const initial = (String(name || "U").trim()[0] || "U").toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#2563eb"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="28" font-weight="700">${initial}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function isValidHexColor(color) {
  return typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(str) {
  return escapeHtml(str);
}

function getFriendlyError(err) {
  if (!err) return "Đã xảy ra lỗi không xác định.";
  const code = err.code || "";
  if (code === "permission-denied") {
    return "Bạn không có quyền thực hiện thao tác này (kiểm tra lại Firestore Rules hoặc danh sách quản trị viên).";
  }
  if (code === "auth/unauthorized-domain") {
    return "Tên miền hiện tại chưa được cấp phép trong Firebase Authentication (Authorized domains).";
  }
  if (code === "auth/popup-blocked") {
    return "Trình duyệt đang chặn cửa sổ đăng nhập Google. Hãy cho phép popup và thử lại.";
  }
  if (code === "unavailable") {
    return "Mất kết nối mạng tới máy chủ Firebase. Vui lòng thử lại sau.";
  }
  return err.message || "Đã xảy ra lỗi. Vui lòng thử lại.";
}

init();
