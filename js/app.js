import {
  DEFAULT_BOARD_ID,
  isFirebaseReady,
  isAdminEmail,
  isAdminUser,
  loginWithGoogle,
  logoutUser,
  subscribeAuth,
  subscribeBoardsList,
  createBoard,
  deleteBoard,
  subscribeBoardSettings,
  saveBoardSettings,
  subscribePosts,
  savePostsOrder,
  createPost,
  updatePost,
  deletePost,
  togglePostLike,
  subscribeComments,
  addComment,
  deleteComment
} from "./firebase.js?v=3";

import {
  validateAttachmentFile,
  uploadFileToDrive,
  formatFileSize
} from "./drive.js?v=3";

import { DEFAULT_BOARD_SETTINGS } from "./config.js?v=3";

/* ==========================================================================
   Trạng thái ứng dụng
   ========================================================================== */
const state = {
  user: null,
  isAdmin: false,
  isDemoMode: !isFirebaseReady(),
  currentBoardId: getBoardIdFromUrl(),
  boardExists: true,
  boardSettings: { ...DEFAULT_BOARD_SETTINGS, visibilityMode: "all" },
  boardsList: [],
  posts: [],
  commentsByPost: new Map(),
  commentUnsubscribers: new Map(),
  boardSettingsUnsub: null,
  postsUnsub: null,
  boardsListUnsub: null,
  searchQuery: "",
  selectedCardColor: "#ffffff",
  selectedBoardBg: "slate",
  selectedNewBoardBg: "slate",
  draggingPostId: null,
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
  btnManageBoards: document.getElementById("btnManageBoards"),
  btnShareBoard: document.getElementById("btnShareBoard"),
  btnBoardSettings: document.getElementById("btnBoardSettings"),
  btnLogin: document.getElementById("btnLogin"),
  userChip: document.getElementById("userChip"),
  userAvatar: document.getElementById("userAvatar"),
  userName: document.getElementById("userName"),
  btnLogout: document.getElementById("btnLogout"),
  privacyBanner: document.getElementById("privacyBanner"),
  privacyBannerText: document.getElementById("privacyBannerText"),
  searchInput: document.getElementById("searchInput"),
  dragHint: document.getElementById("dragHint"),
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
  // Modal Quản lý nhiều bảng
  boardsModal: document.getElementById("boardsModal"),
  btnOpenCreateBoard: document.getElementById("btnOpenCreateBoard"),
  createBoardForm: document.getElementById("createBoardForm"),
  newBoardTitleInput: document.getElementById("newBoardTitleInput"),
  newBoardDescInput: document.getElementById("newBoardDescInput"),
  newBoardBgPicker: document.getElementById("newBoardBgPicker"),
  btnCancelCreateBoard: document.getElementById("btnCancelCreateBoard"),
  btnCreateBoardSubmit: document.getElementById("btnCreateBoardSubmit"),
  boardsList: document.getElementById("boardsList"),
  // Modal Chia sẻ & QR
  shareModal: document.getElementById("shareModal"),
  shareBoardName: document.getElementById("shareBoardName"),
  shareQrImg: document.getElementById("shareQrImg"),
  shareLinkInput: document.getElementById("shareLinkInput"),
  btnCopyShareLink: document.getElementById("btnCopyShareLink"),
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
   Khởi chạy ứng dụng
   ========================================================================== */
function init() {
  bindEvents();

  if (state.isDemoMode) {
    el.loadingBoard.classList.add("hidden");
    applyBoardSettings({ ...DEFAULT_BOARD_SETTINGS, visibilityMode: "all" });
    renderPosts();
    return;
  }

  subscribeAuth((user) => {
    state.user = user;
    state.isAdmin = isAdminUser(user);
    updateAuthUI();
    updatePrivacyBanner();

    if (state.isAdmin && !state.boardsListUnsub) {
      state.boardsListUnsub = subscribeBoardsList(
        (boards) => {
          state.boardsList = boards;
          renderBoardsList();
        },
        (err) => console.error("Lỗi tải danh sách bảng:", err)
      );
    } else if (!state.isAdmin && state.boardsListUnsub) {
      state.boardsListUnsub();
      state.boardsListUnsub = null;
      state.boardsList = [];
    }

    renderPosts();
  });

  connectToBoard(state.currentBoardId);

  window.addEventListener("popstate", () => {
    const nextBoardId = getBoardIdFromUrl();
    if (nextBoardId !== state.currentBoardId) {
      connectToBoard(nextBoardId);
    }
  });
}

function getBoardIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const raw = (params.get("board") || "").trim();
  return raw || DEFAULT_BOARD_ID;
}

function buildBoardShareUrl(boardId) {
  const url = new URL(window.location.href);
  url.hash = "";
  if (!boardId || boardId === DEFAULT_BOARD_ID) {
    url.searchParams.delete("board");
  } else {
    url.searchParams.set("board", boardId);
  }
  return url.toString();
}

function switchBoard(boardId) {
  const targetId = boardId || DEFAULT_BOARD_ID;
  const nextUrl = buildBoardShareUrl(targetId);
  if (window.location.href !== nextUrl) {
    window.history.pushState({ boardId: targetId }, "", nextUrl);
  }
  connectToBoard(targetId);
  closeModal("boardsModal");
}

function connectToBoard(boardId) {
  if (state.boardSettingsUnsub) {
    state.boardSettingsUnsub();
    state.boardSettingsUnsub = null;
  }
  if (state.postsUnsub) {
    state.postsUnsub();
    state.postsUnsub = null;
  }
  for (const unsub of state.commentUnsubscribers.values()) {
    unsub();
  }
  state.commentUnsubscribers.clear();
  state.commentsByPost.clear();

  state.currentBoardId = boardId || DEFAULT_BOARD_ID;
  state.posts = [];
  state.searchQuery = "";
  el.searchInput.value = "";
  el.postsGrid.innerHTML = "";
  el.emptyBoard.classList.add("hidden");
  el.loadingBoard.classList.remove("hidden");

  state.boardSettingsUnsub = subscribeBoardSettings(
    state.currentBoardId,
    (settings, exists) => {
      state.boardExists = exists;
      applyBoardSettings(settings);
      updateAuthUI();
      updatePrivacyBanner();
      renderBoardsList();
      renderPosts();
    },
    (err) => showToast("Không thể tải cài đặt bảng: " + getFriendlyError(err), "error")
  );

  state.postsUnsub = subscribePosts(
    state.currentBoardId,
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
   Gắn sự kiện giao diện & kéo thả sắp xếp bài đăng
   ========================================================================== */
function bindEvents() {
  el.btnLogin.addEventListener("click", handleLogin);
  el.btnLogout.addEventListener("click", handleLogout);

  el.btnNewPostTop.addEventListener("click", () => openPostModal(null));
  el.fabAddPost.addEventListener("click", () => openPostModal(null));

  el.btnBoardSettings.addEventListener("click", openSettingsModal);
  el.btnManageBoards.addEventListener("click", openBoardsModal);
  el.btnShareBoard.addEventListener("click", () => openShareModal(state.currentBoardId, state.boardSettings.title));

  el.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value.trim().toLowerCase();
    renderPosts();
  });

  el.colorPicker.addEventListener("click", (e) => {
    const swatch = e.target.closest(".color-swatch");
    if (swatch) selectCardColor(swatch.dataset.color);
  });

  el.boardBgPicker.addEventListener("click", (e) => {
    const swatch = e.target.closest(".bg-swatch");
    if (swatch) selectBoardBg(swatch.dataset.bg);
  });

  el.newBoardBgPicker.addEventListener("click", (e) => {
    const swatch = e.target.closest(".bg-swatch");
    if (swatch) selectNewBoardBg(swatch.dataset.bg);
  });

  el.btnOpenCreateBoard.addEventListener("click", () => {
    el.createBoardForm.classList.remove("hidden");
    el.newBoardTitleInput.focus();
  });
  el.btnCancelCreateBoard.addEventListener("click", () => {
    el.createBoardForm.classList.add("hidden");
    el.createBoardForm.reset();
    selectNewBoardBg("slate");
  });
  el.createBoardForm.addEventListener("submit", handleCreateBoardSubmit);
  el.boardsList.addEventListener("click", handleBoardsListClick);

  el.btnCopyShareLink.addEventListener("click", handleCopyShareLink);

  el.postFileInput.addEventListener("change", handleFileSelect);
  el.btnRemoveFile.addEventListener("click", clearAttachmentSelection);

  el.postForm.addEventListener("submit", handlePostFormSubmit);
  el.settingsForm.addEventListener("submit", handleSettingsFormSubmit);

  document.addEventListener("click", (e) => {
    const closeTarget = e.target.closest("[data-close-modal]");
    if (closeTarget) {
      closeModal(closeTarget.dataset.closeModal);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeModal("lightboxModal");
      if (!state.isSubmitting) {
        closeModal("postModal");
        closeModal("settingsModal");
        closeModal("boardsModal");
        closeModal("shareModal");
      }
    }
  });

  el.postsGrid.addEventListener("click", handleGridClick);
  el.postsGrid.addEventListener("submit", handleGridSubmit);

  // Sự kiện kéo thả sắp xếp thứ tự thẻ bài đăng (chỉ Quản trị viên)
  el.postsGrid.addEventListener("dragstart", handleDragStart);
  el.postsGrid.addEventListener("dragover", handleDragOver);
  el.postsGrid.addEventListener("dragleave", handleDragLeave);
  el.postsGrid.addEventListener("drop", handleDrop);
  el.postsGrid.addEventListener("dragend", handleDragEnd);
}

/* ==========================================================================
   Logic kéo thả sắp xếp bài đăng (Quản trị viên)
   ========================================================================== */
function canDragReorder() {
  return state.isAdmin && !state.isDemoMode && !state.searchQuery;
}

function handleDragStart(e) {
  if (!canDragReorder()) {
    e.preventDefault();
    return;
  }
  const card = e.target.closest(".post-card");
  if (!card) return;

  // Không kích hoạt kéo khi người dùng đang thao tác trên ô nhập liệu hoặc nút bấm
  if (e.target.closest("input, textarea, button, a")) {
    e.preventDefault();
    return;
  }

  state.draggingPostId = card.dataset.postId;
  card.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", state.draggingPostId);
}

function handleDragOver(e) {
  if (!state.draggingPostId) return;
  const targetCard = e.target.closest(".post-card");
  if (!targetCard || targetCard.dataset.postId === state.draggingPostId) return;

  e.preventDefault();
  e.dataTransfer.dropEffect = "move";

  el.postsGrid.querySelectorAll(".post-card.drag-over").forEach((c) => {
    if (c !== targetCard) c.classList.remove("drag-over");
  });
  targetCard.classList.add("drag-over");
}

function handleDragLeave(e) {
  const targetCard = e.target.closest(".post-card");
  if (targetCard && !targetCard.contains(e.relatedTarget)) {
    targetCard.classList.remove("drag-over");
  }
}

async function handleDrop(e) {
  if (!state.draggingPostId) return;
  e.preventDefault();

  const targetCard = e.target.closest(".post-card");
  if (!targetCard) return;
  targetCard.classList.remove("drag-over");

  const draggedId = state.draggingPostId;
  const targetId = targetCard.dataset.postId;
  if (!draggedId || !targetId || draggedId === targetId) return;

  const fromIndex = state.posts.findIndex((p) => p.id === draggedId);
  const toIndex = state.posts.findIndex((p) => p.id === targetId);
  if (fromIndex === -1 || toIndex === -1) return;

  // Cập nhật ngay trên giao diện và đồng bộ lên Firestore
  const reordered = [...state.posts];
  const [moved] = reordered.splice(fromIndex, 1);
  reordered.splice(toIndex, 0, moved);
  state.posts = reordered.map((p, idx) => ({ ...p, order: idx }));
  renderPosts();

  try {
    await savePostsOrder(state.currentBoardId, state.posts.map((p) => p.id));
    showToast("Đã lưu thứ tự bài đăng!", "success");
  } catch (err) {
    showToast("Không thể lưu thứ tự bài đăng: " + getFriendlyError(err), "error");
  }
}

function handleDragEnd() {
  state.draggingPostId = null;
  el.postsGrid.querySelectorAll(".post-card.dragging, .post-card.drag-over").forEach((c) => {
    c.classList.remove("dragging", "drag-over");
  });
}

/* ==========================================================================
   Cập nhật giao diện xác thực, cài đặt bảng & chế độ riêng tư
   ========================================================================== */
function updateAuthUI() {
  const loggedIn = Boolean(state.user);
  const canPost = loggedIn && state.boardExists;

  el.btnLogin.classList.toggle("hidden", loggedIn);
  el.userChip.classList.toggle("hidden", !loggedIn);
  el.btnNewPostTop.classList.toggle("hidden", !canPost);
  el.fabAddPost.classList.toggle("hidden", !canPost);

  el.adminBadge.classList.toggle("hidden", !state.isAdmin);
  el.btnManageBoards.classList.toggle("hidden", !state.isAdmin);
  el.btnBoardSettings.classList.toggle("hidden", !(state.isAdmin && state.boardExists));
  el.dragHint.classList.toggle("hidden", !(state.isAdmin && state.posts.length > 1));

  if (loggedIn) {
    el.userName.textContent = state.user.displayName || state.user.email;
    el.userAvatar.src = state.user.photoURL || buildFallbackAvatar(state.user.displayName || "U");
    el.emptyBoardHint.textContent = state.boardExists
      ? "Nhấn nút 'Đăng bài mới' hoặc dấu '+' ở góc dưới để tạo bài viết đầu tiên."
      : "Bảng thảo luận này không tồn tại. Hãy kiểm tra lại đường dẫn hoặc mã QR.";
  } else {
    el.emptyBoardHint.textContent = "Hãy đăng nhập bằng tài khoản Google để bắt đầu chia sẻ bài viết đầu tiên.";
  }
}

function updatePrivacyBanner() {
  const isPrivate = state.boardSettings.visibilityMode === "private";
  el.privacyBanner.classList.toggle("hidden", !isPrivate);
  if (!isPrivate) return;

  if (state.isAdmin) {
    el.privacyBannerText.textContent =
      "🔒 Chế độ nộp bài riêng tư đang bật: Học sinh chỉ thấy bài do Thầy tạo và bài của chính mình (Thầy vẫn xem được đủ tất cả).";
  } else {
    el.privacyBannerText.textContent =
      "🔒 Chế độ nộp bài riêng tư: Bạn đang xem các bài do Giáo viên tạo sẵn và bài đăng của chính bạn.";
  }
}

function applyBoardSettings(settings) {
  state.boardSettings = { ...DEFAULT_BOARD_SETTINGS, visibilityMode: "all", ...settings };
  el.boardTitle.textContent = state.boardSettings.title;
  el.boardDescription.textContent = state.boardSettings.description;
  document.title = `${state.boardSettings.title} — Pablet Mini`;
  document.body.dataset.boardBg = state.boardSettings.background || "slate";
}

async function handleLogin() {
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
   Quản lý nhiều bảng (Boards Manager) & Chia sẻ Mã QR
   ========================================================================== */
function openBoardsModal() {
  if (!state.isAdmin) return;
  el.createBoardForm.classList.add("hidden");
  renderBoardsList();
  openModal("boardsModal");
}

function renderBoardsList() {
  if (!el.boardsList) return;

  const allBoards = [
    {
      id: DEFAULT_BOARD_ID,
      title: "Bảng chung (Mặc định)",
      description: "Bảng gốc ban đầu của Pablet Mini — lưu giữ các bài đăng mặc định.",
      visibilityMode: state.currentBoardId === DEFAULT_BOARD_ID ? state.boardSettings.visibilityMode : "all",
      isDefault: true
    },
    ...state.boardsList
  ];

  el.boardsList.innerHTML = allBoards
    .map((board) => {
      const isActive = board.id === state.currentBoardId;
      const isPrivate = board.visibilityMode === "private";
      return `
        <div class="board-item ${isActive ? "active" : ""}">
          <div class="board-item-info">
            <div class="board-item-title-row">
              <span class="board-item-title">${escapeHtml(board.title || "Bảng chưa đặt tên")}</span>
              ${isActive ? `<span class="board-item-badge">Đang mở</span>` : ""}
              ${isPrivate ? `<span class="board-item-badge" style="background:#fef3c7;color:#92400e;">🔒 Riêng tư</span>` : ""}
            </div>
            <p class="board-item-desc">${escapeHtml(board.description || "Chưa có mô tả")}</p>
          </div>
          <div class="board-item-actions">
            ${!isActive ? `<button class="btn btn-primary btn-sm" type="button" data-board-action="open" data-board-id="${escapeAttr(board.id)}">Mở</button>` : ""}
            <button class="btn btn-ghost btn-sm" type="button" data-board-action="share" data-board-id="${escapeAttr(board.id)}" data-board-title="${escapeAttr(board.title || "")}">QR</button>
            ${!board.isDefault ? `<button class="btn btn-danger-ghost btn-sm" type="button" data-board-action="delete" data-board-id="${escapeAttr(board.id)}" data-board-title="${escapeAttr(board.title || "")}">Xóa</button>` : ""}
          </div>
        </div>
      `;
    })
    .join("");
}

function selectNewBoardBg(bgKey) {
  state.selectedNewBoardBg = bgKey;
  el.newBoardBgPicker.querySelectorAll(".bg-swatch").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.bg === bgKey);
  });
}

async function handleCreateBoardSubmit(e) {
  e.preventDefault();
  if (!state.isAdmin || !state.user) return;

  const title = el.newBoardTitleInput.value.trim();
  const description = el.newBoardDescInput.value.trim();
  const visibilityInput = el.createBoardForm.querySelector('input[name="newBoardVisibility"]:checked');
  const visibilityMode = visibilityInput ? visibilityInput.value : "all";

  if (!title) {
    showToast("Vui lòng nhập tên bảng thảo luận.", "warning");
    return;
  }

  const spinner = el.btnCreateBoardSubmit.querySelector(".btn-spinner");
  try {
    el.btnCreateBoardSubmit.disabled = true;
    spinner.classList.remove("hidden");

    const newBoardId = await createBoard(
      { title, description, background: state.selectedNewBoardBg, visibilityMode },
      state.user
    );

    el.createBoardForm.reset();
    el.createBoardForm.classList.add("hidden");
    selectNewBoardBg("slate");
    showToast(`Đã tạo bảng "${title}"!`, "success");
    switchBoard(newBoardId);
  } catch (err) {
    showToast("Không thể tạo bảng mới: " + getFriendlyError(err), "error");
  } finally {
    el.btnCreateBoardSubmit.disabled = false;
    spinner.classList.add("hidden");
  }
}

async function handleBoardsListClick(e) {
  const btn = e.target.closest("button[data-board-action]");
  if (!btn) return;

  const action = btn.dataset.boardAction;
  const boardId = btn.dataset.boardId;
  const boardTitle = btn.dataset.boardTitle || "";

  if (action === "open") {
    switchBoard(boardId);
    return;
  }

  if (action === "share") {
    openShareModal(boardId, boardTitle || state.boardSettings.title);
    return;
  }

  if (action === "delete") {
    const ok = window.confirm(`Bạn có chắc muốn xóa bảng "${boardTitle}" và toàn bộ bài đăng bên trong?`);
    if (!ok) return;
    try {
      btn.disabled = true;
      await deleteBoard(boardId);
      showToast(`Đã xóa bảng "${boardTitle}".`, "success");
      if (state.currentBoardId === boardId) {
        switchBoard(DEFAULT_BOARD_ID);
      }
    } catch (err) {
      showToast("Không thể xóa bảng: " + getFriendlyError(err), "error");
      btn.disabled = false;
    }
  }
}

function openShareModal(boardId, title) {
  const shareUrl = buildBoardShareUrl(boardId);
  el.shareBoardName.textContent = title || "Pablet Mini";
  el.shareLinkInput.value = shareUrl;

  const primaryQr = `https://api.qrserver.com/v1/create-qr-code/?size=360x360&ecc=M&margin=12&data=${encodeURIComponent(shareUrl)}`;
  const fallbackQr = `https://quickchart.io/qr?size=360&text=${encodeURIComponent(shareUrl)}`;
  el.shareQrImg.onerror = () => {
    if (el.shareQrImg.src !== fallbackQr) {
      el.shareQrImg.src = fallbackQr;
    }
  };
  el.shareQrImg.src = primaryQr;
  openModal("shareModal");
}

async function handleCopyShareLink() {
  const url = el.shareLinkInput.value;
  try {
    await navigator.clipboard.writeText(url);
    showToast("Đã sao chép đường dẫn bảng! Bạn có thể dán gửi cho học sinh.", "success");
  } catch {
    el.shareLinkInput.select();
    document.execCommand("copy");
    showToast("Đã sao chép đường dẫn bảng!", "success");
  }
}

/* ==========================================================================
   Đồng bộ bình luận & Lọc hiển thị bài đăng (công khai / riêng tư)
   ========================================================================== */
function syncCommentListeners(posts) {
  const activeIds = new Set(posts.map((p) => p.id));

  for (const [postId, unsub] of state.commentUnsubscribers.entries()) {
    if (!activeIds.has(postId)) {
      unsub();
      state.commentUnsubscribers.delete(postId);
      state.commentsByPost.delete(postId);
    }
  }

  for (const post of posts) {
    if (!state.commentUnsubscribers.has(post.id)) {
      const unsub = subscribeComments(
        state.currentBoardId,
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

/**
 * Kiểm tra một bài đăng có được phép hiển thị với người xem hiện tại hay không.
 * - Quản trị viên luôn thấy mọi bài đăng.
 * - Chế độ "all": Mọi người thấy tất cả bài đăng.
 * - Chế độ "private": Học sinh chỉ thấy bài của Giáo viên tạo sẵn và bài của chính mình.
 */
function isPostVisibleToCurrentUser(post) {
  if (state.isAdmin) return true;
  if (state.boardSettings.visibilityMode !== "private") return true;

  // Bài của chính người dùng đang đăng nhập
  if (state.user && post.authorUid === state.user.uid) return true;

  // Bài của Giáo viên / Quản trị viên tạo sẵn
  if (post.authorIsAdmin === true) return true;
  if (isAdminEmail(post.authorEmail)) return true;
  if (state.boardSettings.ownerUid && post.authorUid === state.boardSettings.ownerUid) return true;
  if (state.boardSettings.createdBy && post.authorUid === state.boardSettings.createdBy) return true;

  return false;
}

function renderPosts() {
  const keyword = state.searchQuery;
  const visiblePosts = state.posts.filter((post) => {
    if (!isPostVisibleToCurrentUser(post)) return false;
    if (!keyword) return true;
    const haystack = `${post.title || ""} ${post.content || ""} ${post.authorName || ""}`.toLowerCase();
    return haystack.includes(keyword);
  });

  el.postCount.textContent = `${visiblePosts.length} bài đăng`;
  el.dragHint.classList.toggle("hidden", !(canDragReorder() && visiblePosts.length > 1));

  if (visiblePosts.length === 0) {
    el.postsGrid.innerHTML = "";
    el.emptyBoard.classList.remove("hidden");
    return;
  }

  el.emptyBoard.classList.add("hidden");
  el.postsGrid.innerHTML = visiblePosts.map((post) => renderPostCardHTML(post)).join("");
}

function renderPostCardHTML(post) {
  const likedBy = Array.isArray(post.likedBy) ? post.likedBy : [];
  const isLiked = Boolean(state.user && likedBy.includes(state.user.uid));
  const isAuthor = Boolean(state.user && post.authorUid === state.user.uid);
  const canEdit = !state.isDemoMode && isAuthor;
  const canDelete = !state.isDemoMode && (isAuthor || state.isAdmin);
  const draggable = canDragReorder();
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
    : `<p class="comment-login-hint">Đăng nhập Google để thả tim và bình luận.</p>`;

  return `
    <article
      class="post-card ${draggable ? "is-draggable" : ""}"
      data-post-id="${escapeAttr(post.id)}"
      ${draggable ? 'draggable="true"' : ""}
      style="background-color: ${cardBg};"
    >
      <div class="post-card-header">
        <div class="post-author">
          ${draggable ? `<span class="drag-handle" title="Kéo thả để đổi vị trí bài đăng" aria-hidden="true">⋮⋮</span>` : ""}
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

function updateCardCommentsDOM(postId) {
  const comments = state.commentsByPost.get(postId) || [];
  const listEl = el.postsGrid.querySelector(`[data-comments-list="${CSS.escape(postId)}"]`);
  const countEl = el.postsGrid.querySelector(`[data-comment-count="${CSS.escape(postId)}"]`);
  if (listEl) listEl.innerHTML = renderCommentsListHTML(postId, comments);
  if (countEl) countEl.textContent = String(comments.length);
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
    if (!state.user) {
      showToast("Vui lòng đăng nhập Google để thả tim bài viết.", "warning");
      return;
    }
    const post = state.posts.find((p) => p.id === postId);
    if (!post) return;
    const isLiked = Array.isArray(post.likedBy) && post.likedBy.includes(state.user.uid);
    try {
      await togglePostLike(state.currentBoardId, postId, state.user.uid, isLiked);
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
      await deletePost(state.currentBoardId, postId);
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
      await deleteComment(state.currentBoardId, postId, commentId);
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
    await addComment(state.currentBoardId, postId, text, state.user);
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
      await updatePost(state.currentBoardId, editingId, payload);
      showToast("Đã cập nhật bài đăng!", "success");
    } else {
      await createPost(state.currentBoardId, payload, state.user);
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
   Hộp thoại Cài đặt bảng hiện tại (Quản trị viên)
   ========================================================================== */
function openSettingsModal() {
  if (!state.isAdmin) return;
  el.boardTitleInput.value = state.boardSettings.title || "";
  el.boardDescInput.value = state.boardSettings.description || "";
  selectBoardBg(state.boardSettings.background || "slate");

  const mode = state.boardSettings.visibilityMode === "private" ? "private" : "all";
  const radio = el.settingsForm.querySelector(`input[name="boardVisibility"][value="${mode}"]`);
  if (radio) radio.checked = true;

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
  const visibilityInput = el.settingsForm.querySelector('input[name="boardVisibility"]:checked');
  const visibilityMode = visibilityInput ? visibilityInput.value : "all";

  if (!title) {
    showToast("Tiêu đề bảng không được để trống.", "warning");
    return;
  }

  const spinner = el.btnSaveSettings.querySelector(".btn-spinner");
  try {
    el.btnSaveSettings.disabled = true;
    spinner.classList.remove("hidden");
    await saveBoardSettings(
      state.currentBoardId,
      {
        title,
        description,
        background: state.selectedBoardBg,
        visibilityMode
      },
      state.user
    );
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
    return "Bạn không có quyền thực hiện thao tác này.";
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
