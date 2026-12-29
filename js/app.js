import {
  DEFAULT_BOARD_ID,
  isFirebaseReady,
  isAdminEmail,
  isAdminUser,
  loginWithGoogle,
  loginAsGuest,
  checkRedirectLoginResult,
  logoutUser,
  subscribeAuth,
  subscribeBoardsList,
  createBoard,
  deleteBoard,
  subscribeBoardSettings,
  saveBoardSettings,
  subscribePosts,
  savePostsOrder,
  saveBoardSections,
  createPost,
  updatePost,
  approvePost,
  savePostAiReview,
  gradePost,
  updatePostPoll,
  deletePost,
  togglePostLike,
  subscribeComments,
  addComment,
  addAiComment,
  deleteComment,
  fetchBoardSnapshot
} from "./firebase.js?v=30";

import {
  validateAttachmentFile,
  uploadFileToDrive,
  formatFileSize
} from "./drive.js?v=30";

import { DEFAULT_BOARD_SETTINGS } from "./config.js?v=30";
import {
  createAiAssistantController,
  reviewPostWithAi,
  reviewGroupContentWithAi,
  moderateCommentWithAi
} from "./ai.js?v=30";

let aiAssistant = null;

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
  selectedSectionColor: "",
  selectedBoardBg: "slate",
  selectedNewBoardBg: "slate",
  postType: "normal",
  selectedSectionId: "",
  pollDraftOptions: [],
  draggingPostId: null,
  pendingFile: null,
  existingAttachment: {
    fileUrl: "",
    fileName: "",
    fileType: "none"
  },
  pendingGuestAction: null,
  isSubmitting: false,
  isBatchReviewing: false,
  stopBatchReviewRequested: false
};

/* ==========================================================================
   Tham chiếu phần tử DOM
   ========================================================================== */
const el = {
  boardTitle: document.getElementById("boardTitle"),
  boardDescription: document.getElementById("boardDescription"),
  adminBadge: document.getElementById("adminBadge"),
  btnManageBoards: document.getElementById("btnManageBoards"),
  btnStats: document.getElementById("btnStats"),
  btnShareBoard: document.getElementById("btnShareBoard"),
  btnBoardSettings: document.getElementById("btnBoardSettings"),
  btnGuestLogin: document.getElementById("btnGuestLogin"),
  btnLogin: document.getElementById("btnLogin"),
  userChip: document.getElementById("userChip"),
  userAvatar: document.getElementById("userAvatar"),
  userName: document.getElementById("userName"),
  btnLogout: document.getElementById("btnLogout"),
  privacyBanner: document.getElementById("privacyBanner"),
  privacyBannerText: document.getElementById("privacyBannerText"),
  searchInput: document.getElementById("searchInput"),
  dragHint: document.getElementById("dragHint"),
  btnAddSection: document.getElementById("btnAddSection"),
  btnAiBatchReview: document.getElementById("btnAiBatchReview"),
  btnPrintBoard: document.getElementById("btnPrintBoard"),
  postCount: document.getElementById("postCount"),
  btnNewPostTop: document.getElementById("btnNewPostTop"),
  fabAddPost: document.getElementById("fabAddPost"),
  loadingBoard: document.getElementById("loadingBoard"),
  emptyBoard: document.getElementById("emptyBoard"),
  emptyBoardHint: document.getElementById("emptyBoardHint"),
  postsGrid: document.getElementById("postsGrid"),
  // Modal bài đăng & câu hỏi
  postModal: document.getElementById("postModal"),
  postModalTitle: document.getElementById("postModalTitle"),
  postForm: document.getElementById("postForm"),
  postIdInput: document.getElementById("postIdInput"),
  postTypeGroup: document.getElementById("postTypeGroup"),
  postSectionGroup: document.getElementById("postSectionGroup"),
  postSectionSelect: document.getElementById("postSectionSelect"),
  postTitleLabel: document.getElementById("postTitleLabel"),
  postTitleInput: document.getElementById("postTitleInput"),
  postContentLabel: document.getElementById("postContentLabel"),
  postContentInput: document.getElementById("postContentInput"),
  postLinkInput: document.getElementById("postLinkInput"),
  pollBuilderBox: document.getElementById("pollBuilderBox"),
  pollOptionsContainer: document.getElementById("pollOptionsContainer"),
  btnAddPollOption: document.getElementById("btnAddPollOption"),
  pollAllowMultiple: document.getElementById("pollAllowMultiple"),
  colorPicker: document.getElementById("colorPicker"),
  postFileInput: document.getElementById("postFileInput"),
  filePreviewBox: document.getElementById("filePreviewBox"),
  filePreviewImg: document.getElementById("filePreviewImg"),
  filePreviewName: document.getElementById("filePreviewName"),
  filePreviewInfo: document.getElementById("filePreviewInfo"),
  btnRemoveFile: document.getElementById("btnRemoveFile"),
  btnSubmitPost: document.getElementById("btnSubmitPost"),
  btnSubmitPostText: document.getElementById("btnSubmitPostText"),
  // Modal Thống kê
  statsModal: document.getElementById("statsModal"),
  statTotalPosts: document.getElementById("statTotalPosts"),
  statTotalVotes: document.getElementById("statTotalVotes"),
  statTotalLikes: document.getElementById("statTotalLikes"),
  statTotalComments: document.getElementById("statTotalComments"),
  statsPollsSection: document.getElementById("statsPollsSection"),
  statsPollsList: document.getElementById("statsPollsList"),
  statsMembersBody: document.getElementById("statsMembersBody"),
  btnPrintFromStats: document.getElementById("btnPrintFromStats"),
  btnExportCsv: document.getElementById("btnExportCsv"),
  // Modal Quản lý nhiều bảng
  boardsModal: document.getElementById("boardsModal"),
  btnOpenCreateBoard: document.getElementById("btnOpenCreateBoard"),
  createBoardForm: document.getElementById("createBoardForm"),
  newBoardTitleInput: document.getElementById("newBoardTitleInput"),
  newBoardDescInput: document.getElementById("newBoardDescInput"),
  newBoardAiEnabledInput: document.getElementById("newBoardAiEnabledInput"),
  newBoardAiAutoReviewInput: document.getElementById("newBoardAiAutoReviewInput"),
  newBoardAiAutoApproveInput: document.getElementById("newBoardAiAutoApproveInput"),
  newBoardAiModerateCommentsInput: document.getElementById("newBoardAiModerateCommentsInput"),
  newBoardAiPromptInput: document.getElementById("newBoardAiPromptInput"),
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
  boardFrozenInput: document.getElementById("boardFrozenInput"),
  boardApprovalInput: document.getElementById("boardApprovalInput"),
  boardAiEnabledInput: document.getElementById("boardAiEnabledInput"),
  boardAiAutoReviewInput: document.getElementById("boardAiAutoReviewInput"),
  boardAiAutoApproveInput: document.getElementById("boardAiAutoApproveInput"),
  boardAiModerateCommentsInput: document.getElementById("boardAiModerateCommentsInput"),
  btnQuickScanOldComments: document.getElementById("btnQuickScanOldComments"),
  boardAiPromptInput: document.getElementById("boardAiPromptInput"),
  btnSaveSettings: document.getElementById("btnSaveSettings"),
  // Modal AI kiểm tra toàn bảng
  aiReviewModal: document.getElementById("aiReviewModal"),
  aiReviewPendingCount: document.getElementById("aiReviewPendingCount"),
  aiReviewStudentCount: document.getElementById("aiReviewStudentCount"),
  aiReviewEmptyColsCount: document.getElementById("aiReviewEmptyColsCount"),
  aiReviewEmptyColsBox: document.getElementById("aiReviewEmptyColsBox"),
  aiReviewPostCommentsInput: document.getElementById("aiReviewPostCommentsInput"),
  aiReviewAutoApproveInput: document.getElementById("aiReviewAutoApproveInput"),
  aiReviewAutoDeleteCommentsInput: document.getElementById("aiReviewAutoDeleteCommentsInput"),
  aiReviewProgressBox: document.getElementById("aiReviewProgressBox"),
  aiReviewProgressText: document.getElementById("aiReviewProgressText"),
  aiReviewProgressPct: document.getElementById("aiReviewProgressPct"),
  aiReviewProgressBar: document.getElementById("aiReviewProgressBar"),
  aiReviewResultsList: document.getElementById("aiReviewResultsList"),
  btnStartAiBatchReview: document.getElementById("btnStartAiBatchReview"),
  btnStartAiBatchReviewText: document.getElementById("btnStartAiBatchReviewText"),
  btnStopAiBatchReview: document.getElementById("btnStopAiBatchReview"),
  // Modal Chấm điểm
  gradeModal: document.getElementById("gradeModal"),
  gradeForm: document.getElementById("gradeForm"),
  gradePostIdInput: document.getElementById("gradePostIdInput"),
  gradeScoreInput: document.getElementById("gradeScoreInput"),
  gradeNoteInput: document.getElementById("gradeNoteInput"),
  btnClearGrade: document.getElementById("btnClearGrade"),
  btnSubmitGrade: document.getElementById("btnSubmitGrade"),
  // Modal Thêm / Sửa Cột
  sectionModal: document.getElementById("sectionModal"),
  sectionModalTitle: document.getElementById("sectionModalTitle"),
  sectionForm: document.getElementById("sectionForm"),
  sectionIdInput: document.getElementById("sectionIdInput"),
  sectionTitleInput: document.getElementById("sectionTitleInput"),
  sectionColorPicker: document.getElementById("sectionColorPicker"),
  btnSubmitSection: document.getElementById("btnSubmitSection"),
  // Modal học sinh vào nhanh
  guestModal: document.getElementById("guestModal"),
  guestForm: document.getElementById("guestForm"),
  guestNameInput: document.getElementById("guestNameInput"),
  btnSubmitGuest: document.getElementById("btnSubmitGuest"),
  // Lightbox
  lightboxModal: document.getElementById("lightboxModal"),
  lightboxImg: document.getElementById("lightboxImg"),
  lightboxCaption: document.getElementById("lightboxCaption"),
  lightboxOriginalLink: document.getElementById("lightboxOriginalLink"),
  // Toast
  toastContainer: document.getElementById("toastContainer")
};

function buildAiBoardContext() {
  const availableBoards = state.isAdmin
    ? [
        {
          id: DEFAULT_BOARD_ID,
          title:
            state.currentBoardId === DEFAULT_BOARD_ID
              ? (state.boardSettings.title || "Bảng mặc định")
              : "Bảng mặc định"
        },
        ...(Array.isArray(state.boardsList)
          ? state.boardsList.map((b) => ({ id: b.id, title: b.title || b.id }))
          : [])
      ]
    : [];

  return {
    boardId: state.currentBoardId,
    title: state.boardSettings.title || "DT Padlet",
    description: state.boardSettings.description || "",
    aiPrompt: state.boardSettings.aiPrompt || "",
    requireApproval: Boolean(state.boardSettings.requireApproval),
    availableBoards,
    sections: getBoardSections(),
    posts: state.posts
      .filter((p) => isPostVisibleToCurrentUser(p))
      .map((p) => ({
        id: p.id,
        sectionId: p.sectionId || "",
        title: p.title || "",
        content: p.content || "",
        authorName: p.authorName || "Thành viên",
        authorIsAdmin: Boolean(p.authorIsAdmin || isAdminEmail(p.authorEmail)),
        fileUrl: p.fileUrl || "",
        fileName: p.fileName || "",
        fileType: p.fileType || "none",
        linkUrl: p.linkUrl || "",
        postType: p.postType || "normal",
        approvalStatus: p.approvalStatus || "approved",
        aiReviewStatus: p.aiReviewStatus || "",
        grade: typeof p.grade === "number" && !Number.isNaN(p.grade) ? p.grade : null,
        gradeNote: p.gradeNote || ""
      }))
  };
}

/* ==========================================================================
   Khởi chạy ứng dụng
   ========================================================================== */
function init() {
  bindEvents();

  aiAssistant = createAiAssistantController({
    getBoardContext: buildAiBoardContext,
    getCurrentUser: () => state.user,
    isAdminUser: () => state.isAdmin,
    isBoardLocked: () => isBoardLockedForCurrentUser(),
    ensureGuestLogin: async (name) => {
      const user = await loginAsGuest(name);
      localStorage.setItem("dt_padlet_guest_name", name);
      state.user = user;
      state.isAdmin = isAdminUser(user);
      updateAuthUI();
      return user;
    },
    publishPost: async (payload, user) => {
      return createPost(state.currentBoardId, payload, user);
    },
    onTeacherBoardAction: async ({ boardId, post, status, commentText }) => {
      const targetBoardId = boardId || state.currentBoardId;
      if (!state.isAdmin || !state.user || !post?.id) {
        throw new Error("Chỉ quản trị viên mới có quyền thực hiện thao tác này.");
      }
      if (targetBoardId !== state.currentBoardId) {
        throw new Error("Bảng hiện tại đã thay đổi, hủy thao tác để tránh sửa nhầm bảng.");
      }
      await deleteExistingAiComments(targetBoardId, post.id);
      if (status === "pass" || status === "needs_revision") {
        await savePostAiReview(targetBoardId, post.id, {
          status,
          note: commentText.slice(0, 220),
          autoApprove: false
        });
      }
      await addAiComment(
        targetBoardId,
        post.id,
        commentText,
        state.user,
        status || "needs_revision"
      );
      showToast(`🤖 Đã cập nhật đánh giá và bình luận cho "${post.title || "nhóm"}"!`, "success");
    },
    onTeacherBulkBoardAction: runBulkTeacherChatUpdate,
    onTeacherBulkContentReview: runBulkGroupContentReviewForChat,
    onTeacherReadOtherBoards: readOtherBoardsForAi,
    onTeacherScanDeleteComments: scanAndAutoDeleteOldCommentsForChat,
    showToast
  });

  if (state.isDemoMode) {
    el.loadingBoard.classList.add("hidden");
    applyBoardSettings({ ...DEFAULT_BOARD_SETTINGS, visibilityMode: "all" });
    renderPosts();
    return;
  }

  checkRedirectLoginResult()
    .then((redirectUser) => {
      if (redirectUser) {
        showToast("Đăng nhập thành công!", "success");
      }
    })
    .catch((err) => {
      if (err?.code && err.code !== "auth/popup-closed-by-user") {
        showToast("Đăng nhập thất bại: " + getFriendlyError(err), "error");
      }
    });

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
  // Dừng ngay mọi tiến trình AI quét hàng loạt của bảng cũ khi chuyển bảng
  if (state.isBatchReviewing) {
    state.stopBatchReviewRequested = true;
  }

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

  const targetBoardId = boardId || DEFAULT_BOARD_ID;
  state.currentBoardId = targetBoardId;
  state.boardSettings = { ...DEFAULT_BOARD_SETTINGS, visibilityMode: "all" };
  state.posts = [];
  state.searchQuery = "";
  el.searchInput.value = "";
  el.postsGrid.innerHTML = "";
  el.postsGrid.scrollTop = 0;
  el.postsGrid.scrollLeft = 0;
  document.body.classList.remove("is-shelf-scrolled");
  el.emptyBoard.classList.add("hidden");
  el.loadingBoard.classList.remove("hidden");

  // Đồng bộ ngay Trợ lý AI sang đúng boardId mới để tuyệt đối không lẫn phiên chat hay dữ liệu bảng cũ
  syncAiAssistantState(false);

  state.boardSettingsUnsub = subscribeBoardSettings(
    targetBoardId,
    (settings, exists) => {
      if (state.currentBoardId !== targetBoardId) return;
      state.boardExists = exists;
      applyBoardSettings(settings);
      updateAuthUI();
      updatePrivacyBanner();
      renderBoardsList();
      renderPosts();
    },
    (err) => {
      if (state.currentBoardId !== targetBoardId) return;
      showToast("Không thể tải cài đặt bảng: " + getFriendlyError(err), "error");
    }
  );

  state.postsUnsub = subscribePosts(
    targetBoardId,
    (posts) => {
      if (state.currentBoardId !== targetBoardId) return;
      el.loadingBoard.classList.add("hidden");
      state.posts = posts;
      syncCommentListeners(posts);
      renderPosts();
    },
    (err) => {
      if (state.currentBoardId !== targetBoardId) return;
      el.loadingBoard.classList.add("hidden");
      showToast("Không thể tải danh sách bài đăng: " + getFriendlyError(err), "error");
    }
  );
}

/* ==========================================================================
   Gắn sự kiện giao diện
   ========================================================================== */
function bindEvents() {
  let shelfScrollRaf = 0;
  let lastShelfToggleAt = 0;
  el.postsGrid?.addEventListener(
    "scroll",
    () => {
      if (!document.body.classList.contains("is-shelf-mode")) return;
      if (shelfScrollRaf) return;
      shelfScrollRaf = requestAnimationFrame(() => {
        shelfScrollRaf = 0;
        const now = performance.now();
        const st = el.postsGrid.scrollTop;
        const isCompact = document.body.classList.contains("is-shelf-scrolled");
        if (!isCompact && st > 48 && el.postsGrid.scrollHeight - el.postsGrid.clientHeight > 180) {
          if (now - lastShelfToggleAt > 260) {
            lastShelfToggleAt = now;
            document.body.classList.add("is-shelf-scrolled");
          }
        } else if (isCompact && st <= 10) {
          if (now - lastShelfToggleAt > 260) {
            lastShelfToggleAt = now;
            document.body.classList.remove("is-shelf-scrolled");
          }
        }
      });
    },
    { passive: true }
  );

  el.btnGuestLogin.addEventListener("click", () => openGuestModal(null));
  el.guestForm.addEventListener("submit", handleGuestSubmit);
  el.btnLogin.addEventListener("click", handleLogin);
  el.btnLogout.addEventListener("click", handleLogout);

  el.btnNewPostTop.addEventListener("click", () => openPostModal(null));
  el.fabAddPost.addEventListener("click", () => openPostModal(null));

  el.btnBoardSettings.addEventListener("click", openSettingsModal);
  el.btnAddSection.addEventListener("click", () => openSectionModal(null));
  el.sectionForm.addEventListener("submit", handleSectionSubmit);
  el.sectionColorPicker.addEventListener("click", (e) => {
    const swatch = e.target.closest(".color-swatch");
    if (!swatch) return;
    selectSectionColor(swatch.dataset.color || "");
  });
  el.btnManageBoards.addEventListener("click", openBoardsModal);
  el.btnStats.addEventListener("click", openStatsModal);
  el.btnAiBatchReview?.addEventListener("click", openAiReviewModal);
  el.btnQuickScanOldComments?.addEventListener("click", () => {
    closeModal("settingsModal");
    openAiReviewModal("comments");
  });
  el.btnStartAiBatchReview?.addEventListener("click", handleStartAiBatchReview);
  el.btnStopAiBatchReview?.addEventListener("click", () => {
    state.stopBatchReviewRequested = true;
    if (el.btnStopAiBatchReview) el.btnStopAiBatchReview.disabled = true;
  });
  el.aiReviewResultsList?.addEventListener("click", handleAiReviewResultsClick);
  el.btnPrintBoard?.addEventListener("click", () => window.print());
  el.btnPrintFromStats?.addEventListener("click", () => {
    closeModal("statsModal");
    setTimeout(() => window.print(), 150);
  });
  el.btnExportCsv.addEventListener("click", exportStatsCsv);
  el.gradeForm?.addEventListener("submit", handleGradeSubmit);
  el.btnClearGrade?.addEventListener("click", handleClearGrade);
  el.btnShareBoard.addEventListener("click", () => openShareModal(state.currentBoardId, state.boardSettings.title));

  el.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value.trim().toLowerCase();
    renderPosts();
  });

  // Chuyển tab loại bài đăng (Bài thường / Câu hỏi)
  el.postTypeGroup.addEventListener("click", (e) => {
    const tab = e.target.closest(".post-type-tab");
    if (!tab) return;
    setPostType(tab.dataset.postType);
  });

  el.btnAddPollOption.addEventListener("click", () => {
    syncPollOptionsFromInputs();
    if (state.pollDraftOptions.length >= 6) {
      showToast("Tối đa 6 phương án trả lời cho một câu hỏi.", "warning");
      return;
    }
    state.pollDraftOptions.push({
      id: `opt_${Date.now()}_${state.pollDraftOptions.length}`,
      text: "",
      isCorrect: false,
      voters: []
    });
    renderPollBuilderOptions();
  });

  el.pollOptionsContainer.addEventListener("click", (e) => {
    const removeBtn = e.target.closest("[data-remove-poll-opt]");
    if (!removeBtn) return;
    syncPollOptionsFromInputs();
    if (state.pollDraftOptions.length <= 2) {
      showToast("Câu hỏi cần tối thiểu 2 phương án trả lời.", "warning");
      return;
    }
    const idx = Number(removeBtn.dataset.removePollOpt);
    state.pollDraftOptions.splice(idx, 1);
    renderPollBuilderOptions();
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
        closeModal("statsModal");
      }
      if (!state.isBatchReviewing) {
        closeModal("aiReviewModal");
      }
    }
  });

  el.postsGrid.addEventListener("click", handleGridClick);
  el.postsGrid.addEventListener("submit", handleGridSubmit);

  // Kéo thả sắp xếp thẻ
  el.postsGrid.addEventListener("dragstart", handleDragStart);
  el.postsGrid.addEventListener("dragover", handleDragOver);
  el.postsGrid.addEventListener("dragleave", handleDragLeave);
  el.postsGrid.addEventListener("drop", handleDrop);
  el.postsGrid.addEventListener("dragend", handleDragEnd);
}

/* ==========================================================================
   Kéo thả sắp xếp bài đăng (Quản trị viên)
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
  const targetCol = e.target.closest(".shelf-column");
  if (!targetCard && !targetCol) return;

  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  el.postsGrid.querySelectorAll(".post-card.drag-over").forEach((c) => {
    if (c !== targetCard) c.classList.remove("drag-over");
  });
  el.postsGrid.querySelectorAll(".shelf-column.col-drag-over").forEach((col) => {
    if (col !== targetCol) col.classList.remove("col-drag-over");
  });
  if (targetCard && targetCard.dataset.postId !== state.draggingPostId) {
    targetCard.classList.add("drag-over");
  } else if (targetCol) {
    targetCol.classList.add("col-drag-over");
  }
}

function handleDragLeave(e) {
  const targetCard = e.target.closest(".post-card");
  if (targetCard && !targetCard.contains(e.relatedTarget)) {
    targetCard.classList.remove("drag-over");
  }
  const targetCol = e.target.closest(".shelf-column");
  if (targetCol && !targetCol.contains(e.relatedTarget)) {
    targetCol.classList.remove("col-drag-over");
  }
}

async function handleDrop(e) {
  if (!state.draggingPostId) return;
  e.preventDefault();

  const targetCard = e.target.closest(".post-card");
  const targetCol = e.target.closest(".shelf-column");
  if (!targetCard && !targetCol) return;

  const draggedId = state.draggingPostId;
  const fromIndex = state.posts.findIndex((p) => p.id === draggedId);
  if (fromIndex === -1) return;

  const reordered = [...state.posts];
  const [moved] = reordered.splice(fromIndex, 1);

  if (targetCol) {
    moved.sectionId = targetCol.dataset.sectionId;
  }

  if (targetCard && targetCard.dataset.postId !== draggedId) {
    const toIndex = reordered.findIndex((p) => p.id === targetCard.dataset.postId);
    if (toIndex !== -1) {
      reordered.splice(toIndex, 0, moved);
    } else {
      reordered.push(moved);
    }
  } else {
    reordered.push(moved);
  }

  state.posts = reordered.map((p, idx) => ({ ...p, order: idx }));
  renderPosts();

  try {
    await savePostsOrder(
      state.currentBoardId,
      state.posts.map((p) => ({ id: p.id, sectionId: p.sectionId || "" }))
    );
    showToast("Đã lưu vị trí bài đăng!", "success");
  } catch (err) {
    showToast("Không thể lưu vị trí bài đăng: " + getFriendlyError(err), "error");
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
function isBoardLockedForCurrentUser() {
  return Boolean(state.boardSettings.isFrozen && !state.isAdmin);
}

function extractYouTubeId(url) {
  if (!url) return "";
  try {
    const u = new URL(url.trim());
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") {
      return u.pathname.slice(1).split("/")[0] || "";
    }
    if (host === "youtube.com" || host === "m.youtube.com") {
      if (u.pathname === "/watch") return u.searchParams.get("v") || "";
      if (u.pathname.startsWith("/shorts/")) return u.pathname.split("/")[2] || "";
      if (u.pathname.startsWith("/embed/")) return u.pathname.split("/")[2] || "";
    }
  } catch (_) {}
  return "";
}

function getSafeUrlDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (_) {
    return url;
  }
}

function updateAuthUI() {
  const loggedIn = Boolean(state.user);
  const locked = isBoardLockedForCurrentUser();
  const canPost = loggedIn && state.boardExists && !locked;

  el.btnGuestLogin.classList.toggle("hidden", loggedIn);
  el.btnLogin.classList.toggle("hidden", loggedIn);
  el.userChip.classList.toggle("hidden", !loggedIn);
  el.btnNewPostTop.classList.toggle("hidden", !canPost);
  el.fabAddPost.classList.toggle("hidden", !canPost);

  el.adminBadge.classList.toggle("hidden", !state.isAdmin);
  el.btnManageBoards.classList.toggle("hidden", !state.isAdmin);
  el.btnStats.classList.toggle("hidden", !(state.isAdmin && state.boardExists));
  el.btnBoardSettings.classList.toggle("hidden", !(state.isAdmin && state.boardExists));
  el.dragHint.classList.toggle("hidden", !(state.isAdmin && state.posts.length > 1));
  el.btnAddSection.classList.toggle("hidden", !state.boardExists || locked);
  el.btnAiBatchReview?.classList.toggle("hidden", !(state.isAdmin && state.boardExists && state.boardSettings.aiEnabled !== false));
  el.btnPrintBoard?.classList.toggle("hidden", !(state.isAdmin && state.boardExists));

  if (loggedIn) {
    const savedGuestName = state.user.isAnonymous ? (localStorage.getItem("dt_padlet_guest_name") || "Học sinh") : "";
    el.userName.textContent = state.user.displayName || savedGuestName || state.user.email;
    el.userAvatar.src = state.user.photoURL || buildFallbackAvatar(state.user.displayName || "U");
    el.emptyBoardHint.textContent = state.boardExists
      ? "Nhấn nút 'Đăng bài mới' hoặc dấu '+' ở góc dưới để tạo bài viết đầu tiên."
      : "Bảng thảo luận này không tồn tại. Hãy kiểm tra lại đường dẫn hoặc mã QR.";
  } else {
    el.emptyBoardHint.textContent = "Hãy đăng nhập bằng tài khoản Google để bắt đầu chia sẻ bài viết đầu tiên.";
  }

  syncAiAssistantState(canPost);
}

function syncAiAssistantState(canPostOverride) {
  if (!aiAssistant) return;
  const canPost =
    typeof canPostOverride === "boolean"
      ? canPostOverride
      : Boolean(state.user && state.boardExists && !isBoardLockedForCurrentUser());

  aiAssistant.syncVisibility({
    boardId: state.currentBoardId,
    boardExists: state.boardExists,
    boardSettings: state.boardSettings,
    hasPostFab: canPost
  });
}

function updatePrivacyBanner() {
  if (!el.privacyBanner) return;
  const isPrivate = state.boardSettings.visibilityMode === "private";
  const isFrozen = Boolean(state.boardSettings.isFrozen);
  const needsApproval = Boolean(state.boardSettings.requireApproval);

  const msgs = [];
  if (isFrozen) {
    msgs.push(
      state.isAdmin
        ? "❄️ Bảng đang đóng băng (Học sinh chỉ xem được, không thể chỉnh sửa)."
        : "❄️ Bảng đã được Giáo viên khóa: Bạn chỉ có thể xem và tải tài liệu."
    );
  }
  if (isPrivate) {
    msgs.push(
      state.isAdmin
        ? "🔒 Chế độ riêng tư đang bật: Học sinh chỉ thấy bài của Thầy và của chính mình."
        : "🔒 Chế độ riêng tư: Bạn đang xem bài của Giáo viên và bài của chính bạn."
    );
  }
  if (needsApproval && state.isAdmin) {
    msgs.push("⏳ Chế độ duyệt bài đang bật.");
  }

  el.privacyBanner.classList.toggle("hidden", msgs.length === 0);
  if (msgs.length > 0) {
    el.privacyBannerText.textContent = msgs.join("  •  ");
  }
}

function applyBoardSettings(settings) {
  state.boardSettings = { ...DEFAULT_BOARD_SETTINGS, visibilityMode: "all", ...settings };
  el.boardTitle.textContent = state.boardSettings.title;
  el.boardDescription.textContent = state.boardSettings.description;
  document.title = `${state.boardSettings.title} — DT Padlet`;
  document.body.dataset.boardBg = state.boardSettings.background || "slate";
  updateAuthUI();
  updatePrivacyBanner();
}

function openGuestModal(afterLoginAction = null) {
  state.pendingGuestAction = typeof afterLoginAction === "function" ? afterLoginAction : null;
  const savedName = localStorage.getItem("dt_padlet_guest_name") || "";
  el.guestNameInput.value = savedName;
  openModal("guestModal");
  setTimeout(() => el.guestNameInput.focus(), 50);
}

function setButtonLoading(btn, loading) {
  if (!btn) return;
  btn.disabled = Boolean(loading);
  const spinner = btn.querySelector(".btn-spinner");
  if (spinner) {
    spinner.classList.toggle("hidden", !loading);
  }
}

async function handleGuestSubmit(e) {
  e.preventDefault();
  const name = el.guestNameInput.value.trim();
  if (!name) {
    showToast("Vui lòng nhập Tên hoặc Tên nhóm.", "warning");
    return;
  }
  try {
    setButtonLoading(el.btnSubmitGuest, true);
    const user = await loginAsGuest(name);
    localStorage.setItem("dt_padlet_guest_name", name);
    state.user = user;
    state.isAdmin = isAdminUser(user);
    updateAuthUI();
    closeModal("guestModal");
    showToast(`Xin chào ${name}! Bạn có thể đăng bài ngay.`, "success");
    const nextAction = state.pendingGuestAction;
    state.pendingGuestAction = null;
    if (nextAction) nextAction();
  } catch (err) {
    showToast("Không thể vào bảng: " + getFriendlyError(err), "error");
  } finally {
    setButtonLoading(el.btnSubmitGuest, false);
  }
}

async function handleLogin() {
  try {
    el.btnLogin.disabled = true;
    const user = await loginWithGoogle();
    if (user) {
      showToast("Đăng nhập thành công!", "success");
    }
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
      description: "Bảng gốc ban đầu của DT Padlet — lưu giữ các bài đăng mặc định.",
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
            <button class="btn btn-ghost btn-sm" type="button" data-board-action="duplicate" data-board-id="${escapeAttr(board.id)}" data-board-title="${escapeAttr(board.title || "")}" title="Tạo bản sao bảng này sang lớp khác">Nhân bản</button>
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
  const aiEnabled = el.newBoardAiEnabledInput ? el.newBoardAiEnabledInput.checked : true;
  const aiAutoReview = el.newBoardAiAutoReviewInput ? el.newBoardAiAutoReviewInput.checked : true;
  const aiAutoApprove = el.newBoardAiAutoApproveInput ? el.newBoardAiAutoApproveInput.checked : false;
  const aiModerateComments = el.newBoardAiModerateCommentsInput ? el.newBoardAiModerateCommentsInput.checked : true;
  const aiPrompt = el.newBoardAiPromptInput ? el.newBoardAiPromptInput.value.trim() : "";

  if (!title) {
    showToast("Vui lòng nhập tên bảng thảo luận.", "warning");
    return;
  }

  const spinner = el.btnCreateBoardSubmit.querySelector(".btn-spinner");
  try {
    el.btnCreateBoardSubmit.disabled = true;
    spinner.classList.remove("hidden");

    const newBoardId = await createBoard(
      {
        title,
        description,
        background: state.selectedNewBoardBg,
        visibilityMode,
        aiEnabled,
        aiAutoReview,
        aiAutoApprove,
        aiModerateComments,
        aiPrompt
      },
      state.user
    );

    el.createBoardForm.reset();
    if (el.newBoardAiEnabledInput) el.newBoardAiEnabledInput.checked = true;
    if (el.newBoardAiAutoReviewInput) el.newBoardAiAutoReviewInput.checked = true;
    if (el.newBoardAiAutoApproveInput) el.newBoardAiAutoApproveInput.checked = false;
    if (el.newBoardAiModerateCommentsInput) el.newBoardAiModerateCommentsInput.checked = true;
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

  if (action === "duplicate") {
    const newTitle = window.prompt(
      "Nhập tên cho bảng nhân bản mới (sẽ giữ nguyên các cột và cài đặt):",
      `Bản sao - ${boardTitle || "Bảng thảo luận"}`
    );
    if (!newTitle || !newTitle.trim()) return;
    try {
      const sourceBoard =
        boardId === DEFAULT_BOARD_ID
          ? state.boardSettings
          : state.boardsList.find((b) => b.id === boardId) || state.boardSettings;
      const newId = await createBoard(
        {
          title: newTitle.trim(),
          description: sourceBoard.description || "",
          background: sourceBoard.background || "slate",
          visibilityMode: sourceBoard.visibilityMode || "all",
          sections: Array.isArray(sourceBoard.sections) ? sourceBoard.sections : [],
          requireApproval: Boolean(sourceBoard.requireApproval),
          isFrozen: false,
          aiEnabled: sourceBoard.aiEnabled !== false,
          aiAutoReview: sourceBoard.aiAutoReview !== false,
          aiAutoApprove: Boolean(sourceBoard.aiAutoApprove),
          aiModerateComments: sourceBoard.aiModerateComments !== false,
          aiPrompt: sourceBoard.aiPrompt || ""
        },
        state.user
      );
      showToast(`Đã nhân bản thành bảng "${newTitle.trim()}"!`, "success");
      switchBoard(newId);
    } catch (err) {
      showToast("Không thể nhân bản bảng: " + getFriendlyError(err), "error");
    }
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
  el.shareBoardName.textContent = title || "DT Padlet";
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
   Thống kê bảng tương tác & Xuất CSV (giống Padlet)
   ========================================================================== */
function computeBoardStats() {
  let totalLikes = 0;
  let totalComments = 0;
  let totalVotes = 0;

  const membersMap = new Map();
  const ensureMember = (uid, name) => {
    const key = uid || name || "unknown";
    if (!membersMap.has(key)) {
      membersMap.set(key, {
        name: name || "Thành viên",
        posts: 0,
        likesReceived: 0,
        comments: 0,
        votes: 0
      });
    }
    return membersMap.get(key);
  };

  const pollSummaries = [];

  for (const post of state.posts) {
    const likesCount = Array.isArray(post.likedBy) ? post.likedBy.length : 0;
    totalLikes += likesCount;

    const authorStat = ensureMember(post.authorUid, post.authorName);
    authorStat.posts += 1;
    authorStat.likesReceived += likesCount;

    const comments = state.commentsByPost.get(post.id) || [];
    totalComments += comments.length;
    for (const c of comments) {
      const commenterStat = ensureMember(c.authorUid, c.authorName);
      commenterStat.comments += 1;
    }

    if (post.postType === "poll" && post.poll && Array.isArray(post.poll.options)) {
      const uniqueVoters = new Set();
      let postVoteCount = 0;
      for (const opt of post.poll.options) {
        const voters = Array.isArray(opt.voters) ? opt.voters : [];
        postVoteCount += voters.length;
        voters.forEach((v) => {
          uniqueVoters.add(v);
          const voterStat = ensureMember(v, null);
          voterStat.votes += 1;
        });
      }
      totalVotes += uniqueVoters.size;
      pollSummaries.push({
        title: post.title,
        totalUniqueVoters: uniqueVoters.size,
        totalSelections: postVoteCount,
        options: post.poll.options
      });
    }
  }

  const members = Array.from(membersMap.values()).sort(
    (a, b) => (b.posts + b.comments + b.votes) - (a.posts + a.comments + a.votes)
  );

  return {
    totalPosts: state.posts.length,
    totalLikes,
    totalComments,
    totalVotes,
    pollSummaries,
    members
  };
}

function openStatsModal() {
  if (!state.isAdmin) return;
  const stats = computeBoardStats();

  el.statTotalPosts.textContent = String(stats.totalPosts);
  el.statTotalVotes.textContent = String(stats.totalVotes);
  el.statTotalLikes.textContent = String(stats.totalLikes);
  el.statTotalComments.textContent = String(stats.totalComments);

  if (stats.pollSummaries.length > 0) {
    el.statsPollsSection.classList.remove("hidden");
    el.statsPollsList.innerHTML = stats.pollSummaries
      .map((poll) => {
        const base = poll.totalSelections || 0;
        const rows = poll.options
          .map((opt) => {
            const count = Array.isArray(opt.voters) ? opt.voters.length : 0;
            const pct = base > 0 ? Math.round((count / base) * 100) : 0;
            return `
              <div class="stats-poll-row">
                <div class="stats-poll-row-head">
                  <span>${opt.isCorrect ? "✅ " : ""}${escapeHtml(opt.text)}</span>
                  <strong>${count} phiếu (${pct}%)</strong>
                </div>
                <div class="stats-poll-bar-bg">
                  <div class="stats-poll-bar-fill" style="width:${pct}%;${opt.isCorrect ? "background:#16a34a;" : ""}"></div>
                </div>
              </div>
            `;
          })
          .join("");
        return `
          <div class="stats-poll-card">
            <p class="stats-poll-title">📊 ${escapeHtml(poll.title)} (${poll.totalUniqueVoters} người đã trả lời)</p>
            ${rows}
          </div>
        `;
      })
      .join("");
  } else {
    el.statsPollsSection.classList.add("hidden");
    el.statsPollsList.innerHTML = "";
  }

  el.statsMembersBody.innerHTML = stats.members.length
    ? stats.members
        .map(
          (m) => `
          <tr>
            <td>${escapeHtml(m.name)}</td>
            <td>${m.posts}</td>
            <td>${m.likesReceived}</td>
            <td>${m.comments}</td>
            <td>${m.votes}</td>
            <td>${m.gradeCount > 0 ? (m.gradeSum / m.gradeCount).toFixed(1) : "—"}</td>
          </tr>
        `
        )
        .join("")
    : `<tr><td colspan="6" style="text-align:center;color:#64748b;">Chưa có dữ liệu tham gia trên bảng này.</td></tr>`;

  openModal("statsModal");
}

function exportStatsCsv() {
  const stats = computeBoardStats();
  const lines = [
    ["Ho ten / Nhom", "So bai dang", "Luot tim nhan", "So binh luan", "Cau hoi da tra loi", "Diem trung binh"].join(",")
  ];
  for (const m of stats.members) {
    const safeName = `"${String(m.name).replace(/"/g, '""')}"`;
    const avg = m.gradeCount > 0 ? (m.gradeSum / m.gradeCount).toFixed(2) : "";
    lines.push([safeName, m.posts, m.likesReceived, m.comments, m.votes, avg].join(","));
  }

  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `thong-ke-${state.currentBoardId}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("Đã tải xuống tệp thống kê CSV!", "success");
}

/* ==========================================================================
   Đồng bộ bình luận & Lọc hiển thị bài đăng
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

function isPostVisibleToCurrentUser(post) {
  if (state.isAdmin) return true;
  const isAuthor = Boolean(state.user && post.authorUid === state.user.uid);
  if (state.boardSettings.requireApproval && post.approvalStatus === "pending" && !isAuthor) {
    return false;
  }
  if (state.boardSettings.visibilityMode !== "private") return true;

  if (isAuthor) return true;
  if (post.authorIsAdmin === true) return true;
  if (isAdminEmail(post.authorEmail)) return true;
  if (state.boardSettings.ownerUid && post.authorUid === state.boardSettings.ownerUid) return true;
  if (state.boardSettings.createdBy && post.authorUid === state.boardSettings.createdBy) return true;

  return false;
}

function getBoardSections() {
  return Array.isArray(state.boardSettings.sections) ? state.boardSettings.sections : [];
}

function renderPosts() {
  const keyword = state.searchQuery;
  const sections = getBoardSections();
  const visiblePosts = state.posts.filter((post) => {
    if (!isPostVisibleToCurrentUser(post)) return false;
    if (!keyword) return true;
    const haystack = `${post.title || ""} ${post.content || ""} ${post.authorName || ""}`.toLowerCase();
    return haystack.includes(keyword);
  });

  el.postCount.textContent = `${visiblePosts.length} bài đăng`;
  el.dragHint.classList.toggle("hidden", !(canDragReorder() && visiblePosts.length > 1));

  // Chế độ Dạng Cột (Shelf) giống Padlet khi bảng có từ 1 cột trở lên
  if (sections.length > 0) {
    document.body.classList.add("is-shelf-mode");
    const prevScrollTop = el.postsGrid.scrollTop;
    const prevScrollLeft = el.postsGrid.scrollLeft;

    el.emptyBoard.classList.add("hidden");
    el.postsGrid.className = "shelf-board";

    const firstSectionId = sections[0].id;
    const validIds = new Set(sections.map((s) => s.id));
    const postsBySection = new Map(sections.map((s) => [s.id, []]));
    const totalCountBySection = new Map(sections.map((s) => [s.id, 0]));

    for (const post of state.posts) {
      const isAuthor = Boolean(state.user && post.authorUid === state.user.uid);
      if (!state.isAdmin && state.boardSettings.requireApproval && post.approvalStatus === "pending" && !isAuthor) {
        continue;
      }
      const targetSecId = validIds.has(post.sectionId) ? post.sectionId : firstSectionId;
      totalCountBySection.set(targetSecId, (totalCountBySection.get(targetSecId) || 0) + 1);
    }

    for (const post of visiblePosts) {
      const targetSecId = validIds.has(post.sectionId) ? post.sectionId : firstSectionId;
      postsBySection.get(targetSecId).push(post);
    }

    const colsHTML = sections
      .map((sec, idx) => {
        const colPosts = postsBySection.get(sec.id) || [];
        const totalColCount = totalCountBySection.get(sec.id) ?? colPosts.length;
        const canAdd = Boolean(state.boardExists && !isBoardLockedForCurrentUser());
        const adminColBtns = state.isAdmin
          ? `
            <div class="shelf-col-actions">
              ${idx > 0 ? `<button class="post-action-btn" type="button" data-col-action="left" data-sec-id="${escapeAttr(sec.id)}" title="Chuyển cột sang trái">◀</button>` : ""}
              ${idx < sections.length - 1 ? `<button class="post-action-btn" type="button" data-col-action="right" data-sec-id="${escapeAttr(sec.id)}" title="Chuyển cột sang phải">▶</button>` : ""}
              <button class="post-action-btn" type="button" data-col-action="rename" data-sec-id="${escapeAttr(sec.id)}" title="Đổi tên cột">✎</button>
              <button class="post-action-btn delete" type="button" data-col-action="delete" data-sec-id="${escapeAttr(sec.id)}" title="Xóa cột">✕</button>
            </div>
          `
          : "";

        const secColor = sec.color || "";
        const headerClass = secColor ? "shelf-col-header has-color" : "shelf-col-header";
        const headerStyle = secColor ? `style="background:${escapeAttr(secColor)};"` : "";

        return `
          <section class="shelf-column" data-section-id="${escapeAttr(sec.id)}">
            <div class="shelf-col-sticky">
              <div class="${headerClass}" ${headerStyle}>
                <div class="shelf-col-title-wrap">
                  <h2 class="shelf-col-title">${escapeHtml(sec.title)}</h2>
                  <span class="shelf-col-count">(${totalColCount})</span>
                </div>
                ${adminColBtns}
              </div>
            </div>
            ${canAdd ? `<button class="shelf-add-btn" type="button" data-action="add-in-section" data-section-id="${escapeAttr(sec.id)}" title="Đăng bài vào cột ${escapeAttr(sec.title)}" aria-label="Đăng bài vào cột ${escapeAttr(sec.title)}">+</button>` : ""}
            <div class="shelf-col-posts" data-section-dropzone="${escapeAttr(sec.id)}">
              ${colPosts.map((post) => renderPostCardHTML(post)).join("")}
            </div>
          </section>
        `;
      })
      .join("");

    const addColCard = (state.boardExists && !isBoardLockedForCurrentUser())
      ? `<button class="shelf-add-column-card" type="button" data-col-action="add">+ Thêm cột mới</button>`
      : "";

    el.postsGrid.innerHTML = `<div class="shelf-columns-track">${colsHTML}${addColCard}</div>`;
    el.postsGrid.scrollTop = prevScrollTop;
    el.postsGrid.scrollLeft = prevScrollLeft;
    return;
  }

  // Chế độ Lưới tự do mặc định (khi chưa chia cột)
  document.body.classList.remove("is-shelf-mode", "is-shelf-scrolled");
  el.postsGrid.className = "posts-grid";
  if (visiblePosts.length === 0) {
    el.postsGrid.innerHTML = "";
    el.emptyBoard.classList.remove("hidden");
    return;
  }

  el.emptyBoard.classList.add("hidden");
  el.postsGrid.innerHTML = visiblePosts.map((post) => renderPostCardHTML(post)).join("");
}

function selectSectionColor(color) {
  state.selectedSectionColor = color || "";
  el.sectionColorPicker.querySelectorAll(".color-swatch").forEach((btn) => {
    btn.classList.toggle("selected", (btn.dataset.color || "") === state.selectedSectionColor);
  });
}

function openSectionModal(secId = null) {
  if (!state.user) {
    openGuestModal(() => openSectionModal(secId));
    return;
  }
  const sections = getBoardSections();
  const existing = secId ? sections.find((s) => s.id === secId) : null;
  if (secId && !state.isAdmin) return;

  el.sectionIdInput.value = existing ? existing.id : "";
  el.sectionTitleInput.value = existing ? existing.title : "";
  el.sectionModalTitle.textContent = existing ? "Chỉnh sửa tên & màu cột" : "Thêm cột mới";
  selectSectionColor(existing?.color || "");
  openModal("sectionModal");
  setTimeout(() => el.sectionTitleInput.focus(), 50);
}

async function handleSectionSubmit(e) {
  e.preventDefault();
  if (!state.user) return;
  const secId = el.sectionIdInput.value.trim();
  const title = el.sectionTitleInput.value.trim();
  if (!title) {
    showToast("Vui lòng nhập tên cột.", "warning");
    return;
  }

  const sections = [...getBoardSections()];
  if (secId) {
    if (!state.isAdmin) return;
    const idx = sections.findIndex((s) => s.id === secId);
    if (idx === -1) return;
    sections[idx] = { ...sections[idx], title, color: state.selectedSectionColor };
  } else {
    sections.push({
      id: `sec_${Date.now()}`,
      title,
      color: state.selectedSectionColor
    });
  }

  try {
    setButtonLoading(el.btnSubmitSection, true);
    await saveBoardSections(state.currentBoardId, sections);
    closeModal("sectionModal");
    showToast(secId ? "Đã cập nhật cột!" : `Đã thêm cột "${title}"!`, "success");
  } catch (err) {
    showToast("Không thể lưu cột: " + getFriendlyError(err), "error");
  } finally {
    setButtonLoading(el.btnSubmitSection, false);
  }
}

async function handleColumnAction(action, secId) {
  if (action === "add") {
    openSectionModal(null);
    return;
  }
  if (!state.isAdmin) return;
  const sections = [...getBoardSections()];
  const idx = sections.findIndex((s) => s.id === secId);
  if (idx === -1) return;

  if (action === "rename") {
    openSectionModal(secId);
    return;
  } else if (action === "left" && idx > 0) {
    const [moved] = sections.splice(idx, 1);
    sections.splice(idx - 1, 0, moved);
  } else if (action === "right" && idx < sections.length - 1) {
    const [moved] = sections.splice(idx, 1);
    sections.splice(idx + 1, 0, moved);
  } else if (action === "delete") {
    const ok = window.confirm(`Xóa cột "${sections[idx].title}"? (Các bài viết bên trong sẽ không bị mất, sẽ chuyển về cột đầu tiên hoặc lưới chung).`);
    if (!ok) return;
    sections.splice(idx, 1);
  }

  try {
    await saveBoardSections(state.currentBoardId, sections);
  } catch (err) {
    showToast("Không thể cập nhật cột: " + getFriendlyError(err), "error");
  }
}

function renderPostCardHTML(post) {
  const likedBy = Array.isArray(post.likedBy) ? post.likedBy : [];
  const isLiked = Boolean(state.user && likedBy.includes(state.user.uid));
  const isAuthor = Boolean(state.user && post.authorUid === state.user.uid);
  const locked = isBoardLockedForCurrentUser();
  const canEdit = !state.isDemoMode && isAuthor && !locked;
  const canDelete = !state.isDemoMode && !locked && (isAuthor || state.isAdmin);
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
    const lowerName = (post.fileName || "").toLowerCase();
    let badgeText = "DOCX";
    let badgeClass = "";
    if (lowerName.endsWith(".pdf")) {
      badgeText = "PDF";
      badgeClass = "pdf";
    } else if (lowerName.endsWith(".pptx")) {
      badgeText = "PPTX";
      badgeClass = "pptx";
    } else if (lowerName.endsWith(".xlsx")) {
      badgeText = "XLSX";
      badgeClass = "xlsx";
    }
    attachmentHTML = `
      <a class="post-doc-link" href="${escapeAttr(post.fileUrl)}" target="_blank" rel="noopener noreferrer" title="Mở tài liệu trên Google Drive">
        <span class="post-doc-badge ${badgeClass}">${badgeText}</span>
        <span class="post-doc-name">${escapeHtml(post.fileName || "Tài liệu đính kèm")}</span>
      </a>
    `;
  }

  let linkEmbedHTML = "";
  if (post.linkUrl) {
    const ytId = extractYouTubeId(post.linkUrl);
    if (ytId) {
      linkEmbedHTML = `
        <div class="post-youtube-wrap">
          <iframe src="https://www.youtube.com/embed/${escapeAttr(ytId)}" title="Video YouTube" allowfullscreen loading="lazy"></iframe>
        </div>
      `;
    } else {
      linkEmbedHTML = `
        <a class="post-link-card" href="${escapeAttr(post.linkUrl)}" target="_blank" rel="noopener noreferrer">
          <span>🔗</span>
          <span style="min-width:0;flex:1;">
            <span style="display:block;">Mở liên kết tham khảo ↗</span>
            <span class="post-link-domain">${escapeHtml(getSafeUrlDomain(post.linkUrl))}</span>
          </span>
        </a>
      `;
    }
  }

  const isPending = Boolean(state.boardSettings.requireApproval && post.approvalStatus === "pending");
  const hasGrade = typeof post.grade === "number" && !Number.isNaN(post.grade);
  const statusBadges = [];
  if (isPending) {
    statusBadges.push(`<span class="post-pending-badge">⏳ Chờ duyệt</span>`);
    if (state.isAdmin) {
      statusBadges.push(`<button class="btn-approve-post" type="button" data-action="approve-post" data-id="${escapeAttr(post.id)}">✓ Duyệt bài</button>`);
    }
  }
  if (post.aiReviewStatus === "pass") {
    statusBadges.push(`<span class="post-ai-badge pass" title="${escapeAttr(post.aiReviewNote || "Trợ lý AI đánh giá đạt yêu cầu")}">🤖 AI: Đạt</span>`);
  } else if (post.aiReviewStatus === "needs_revision") {
    statusBadges.push(`<span class="post-ai-badge warn" title="${escapeAttr(post.aiReviewNote || "Trợ lý AI nhắc cần bổ sung")}">⚠️ AI: Cần bổ sung</span>`);
  }
  if (hasGrade) {
    statusBadges.push(`<span class="post-grade-badge">⭐ Điểm: ${post.grade}/10</span>`);
  }
  if (hasGrade && post.gradeNote) {
    statusBadges.push(`<div class="post-grade-note">💬 ${escapeHtml(post.gradeNote)}</div>`);
  }
  const statusRowHTML = statusBadges.length > 0 ? `<div class="post-status-row">${statusBadges.join("")}</div>` : "";

  let pollHTML = "";
  if (post.postType === "poll" && post.poll && Array.isArray(post.poll.options)) {
    const totalSelections = post.poll.options.reduce(
      (sum, o) => sum + (Array.isArray(o.voters) ? o.voters.length : 0),
      0
    );
    const uniqueVoters = new Set();
    post.poll.options.forEach((o) => {
      if (Array.isArray(o.voters)) o.voters.forEach((v) => uniqueVoters.add(v));
    });

    const choicesHTML = post.poll.options
      .map((opt) => {
        const voters = Array.isArray(opt.voters) ? opt.voters : [];
        const votedByMe = Boolean(state.user && voters.includes(state.user.uid));
        const pct = totalSelections > 0 ? Math.round((voters.length / totalSelections) * 100) : 0;
        const showCorrect = Boolean(opt.isCorrect && (state.isAdmin || uniqueVoters.has(state.user?.uid)));
        return `
          <button
            type="button"
            class="poll-choice-btn ${votedByMe ? "voted" : ""} ${showCorrect ? "is-correct" : ""}"
            data-action="vote-poll"
            data-post-id="${escapeAttr(post.id)}"
            data-option-id="${escapeAttr(opt.id)}"
          >
            <span class="poll-choice-fill" style="width:${pct}%"></span>
            <span class="poll-choice-inner">
              <span class="poll-choice-label">
                <span>${votedByMe ? "☑" : "☐"}</span>
                <span>${escapeHtml(opt.text)}${showCorrect ? " ✅" : ""}</span>
              </span>
              <span class="poll-choice-meta">${voters.length} (${pct}%)</span>
            </span>
          </button>
        `;
      })
      .join("");

    pollHTML = `
      <div class="post-poll">
        ${choicesHTML}
        <div class="poll-footer-note">
          ${uniqueVoters.size} học sinh đã trả lời • ${post.poll.allowMultiple ? "Chọn được nhiều đáp án" : "Chọn 1 đáp án"}
        </div>
      </div>
    `;
  }

  const canGrade = !state.isDemoMode && state.isAdmin;
  const isPostByAdmin = Boolean(post.authorIsAdmin || isAdminEmail(post.authorEmail));
  const canAiReview = !state.isDemoMode && state.isAdmin && state.boardSettings.aiEnabled !== false && !isPostByAdmin && post.postType !== "poll";
  const actionsHTML = (canEdit || canDelete || canGrade || canAiReview)
    ? `
      <div class="post-card-actions">
        ${canAiReview ? `
          <button class="post-action-btn" type="button" data-action="ai-review" data-id="${escapeAttr(post.id)}" title="Nhờ Trợ lý AI kiểm tra & nhận xét bài này" aria-label="AI duyệt bài">🤖</button>` : ""}
        ${canGrade ? `
          <button class="post-action-btn" type="button" data-action="grade" data-id="${escapeAttr(post.id)}" title="Chấm điểm bài đăng" aria-label="Chấm điểm">⭐</button>` : ""}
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

  const commentFormHTML = state.user && !state.isDemoMode && !locked
    ? `
      <form class="comment-form" data-post-id="${escapeAttr(post.id)}">
        <input class="comment-input" type="text" name="commentText" maxlength="500" placeholder="Viết bình luận..." required autocomplete="off" />
        <button class="comment-submit" type="submit">Gửi</button>
      </form>
    `
    : locked ? `<p class="comment-login-hint">❄️ Bảng đang khóa — chỉ xem.</p>` : `<p class="comment-login-hint">Bấm "Học sinh vào nhanh" (ở góc trên) để thả tim, trả lời và bình luận.</p>`;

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
        <h3 class="post-title">${post.postType === "poll" ? "📊 " : ""}${escapeHtml(post.title || "")}</h3>
        ${post.content ? `<p class="post-content">${escapeHtml(post.content)}</p>` : ""}
        ${attachmentHTML}
        ${linkEmbedHTML}
        ${pollHTML}
        ${statusRowHTML}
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
      const isAiComment = Boolean(c.isAi || c.authorName === "Trợ lý AI của Thầy Lội");
      const aiWarnClass = isAiComment && c.aiStatus === "needs_revision" ? "is-ai-warn" : "";
      const aiAvatarHTML = isAiComment
        ? `<img class="comment-ai-avatar" src="./assets/ai-assistant.png" alt="" />`
        : "";
      return `
        <div class="comment-item ${isAiComment ? "is-ai-comment" : ""} ${aiWarnClass}">
          <div class="comment-body">
            <span class="comment-author">${aiAvatarHTML}${escapeHtml(c.authorName || "Thành viên")}:</span>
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
   Xử lý tương tác trên từng thẻ bài đăng (Thích, Sửa, Xóa, Trả lời câu hỏi)
   ========================================================================== */
async function handleGridClick(e) {
  const mediaTrigger = e.target.closest('[data-action="lightbox"]');
  if (mediaTrigger) {
    openLightbox(mediaTrigger.dataset.url, mediaTrigger.dataset.caption);
    return;
  }

  const colBtn = e.target.closest("button[data-col-action]");
  if (colBtn) {
    await handleColumnAction(colBtn.dataset.colAction, colBtn.dataset.secId);
    return;
  }

  const actionBtn = e.target.closest("button[data-action]");
  if (!actionBtn) return;

  if (actionBtn.dataset.action === "add-in-section") {
    openPostModal(null, actionBtn.dataset.sectionId);
    return;
  }

  const action = actionBtn.dataset.action;
  const postId = actionBtn.dataset.id || actionBtn.dataset.postId;

  if (action === "approve-post") {
    if (!state.isAdmin) return;
    try {
      await approvePost(state.currentBoardId, postId);
      showToast("Đã duyệt bài đăng!", "success");
    } catch (err) {
      showToast("Không thể duyệt bài: " + getFriendlyError(err), "error");
    }
    return;
  }

  if (action === "ai-review") {
    if (!state.isAdmin) return;
    const post = state.posts.find((p) => p.id === postId);
    if (post) {
      await runSinglePostAiReview(post, {
        postComment: true,
        allowAutoApprove: Boolean(state.boardSettings.requireApproval && state.boardSettings.aiAutoApprove),
        triggerBtn: actionBtn
      });
    }
    return;
  }

  if (action === "grade") {
    if (!state.isAdmin) return;
    const post = state.posts.find((p) => p.id === postId);
    if (post) openGradeModal(post);
    return;
  }

  if (action === "vote-poll") {
    if (isBoardLockedForCurrentUser()) {
      showToast("Bảng đã được khóa, không thể bình chọn.", "warning");
      return;
    }
    if (!state.user) {
      openGuestModal(null);
      return;
    }
    const post = state.posts.find((p) => p.id === postId);
    if (!post || !post.poll) return;

    const optionId = actionBtn.dataset.optionId;
    const uid = state.user.uid;
    const allowMultiple = Boolean(post.poll.allowMultiple);

    const updatedOptions = post.poll.options.map((opt) => {
      const voters = Array.isArray(opt.voters) ? [...opt.voters] : [];
      const hasVoted = voters.includes(uid);
      if (opt.id === optionId) {
        return {
          ...opt,
          voters: hasVoted ? voters.filter((v) => v !== uid) : [...voters, uid]
        };
      }
      return {
        ...opt,
        voters: allowMultiple ? voters : voters.filter((v) => v !== uid)
      };
    });

    try {
      await updatePostPoll(state.currentBoardId, postId, {
        ...post.poll,
        options: updatedOptions
      });
    } catch (err) {
      showToast("Không thể gửi câu trả lời: " + getFriendlyError(err), "error");
    }
    return;
  }

  if (action === "like") {
    if (isBoardLockedForCurrentUser()) {
      showToast("Bảng đã được khóa.", "warning");
      return;
    }
    if (!state.user) {
      openGuestModal(null);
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

  const commentsSection = form.closest(".comments-section");
  const existingWarn = commentsSection?.querySelector(".comment-moderation-warn");
  if (existingWarn) existingWarn.remove();

  const shouldModerate = Boolean(
    !state.isAdmin &&
    !state.isDemoMode &&
    state.boardSettings.aiEnabled !== false &&
    state.boardSettings.aiModerateComments !== false
  );

  const prevBtnText = submitBtn.textContent;
  try {
    submitBtn.disabled = true;
    input.disabled = true;

    if (shouldModerate) {
      submitBtn.textContent = "⏳";
      const targetPost = state.posts.find((p) => p.id === postId) || {};
      let check;
      try {
        check = await moderateCommentWithAi({
          commentText: text,
          post: targetPost,
          boardContext: buildAiBoardContext()
        });
      } catch (aiErr) {
        showToast("Trợ lý AI đang bận kiểm duyệt bình luận, bạn chờ vài giây rồi thử gửi lại nhé!", "warning");
        return;
      }

      if (!check.allowed) {
        const warnEl = document.createElement("div");
        warnEl.className = "comment-moderation-warn";
        warnEl.setAttribute("role", "alert");
        warnEl.innerHTML = `
          <strong>🛡️ Trợ lý AI chưa cho phép gửi bình luận này:</strong>
          <span>${escapeHtml(check.reason)}</span>
          ${check.suggestion ? `<span class="comment-moderation-suggestion">💡 Gợi ý: ${escapeHtml(check.suggestion)}</span>` : ""}
        `;
        form.insertAdjacentElement("afterend", warnEl);
        showToast("Bình luận chưa phù hợp (thiếu lịch sự, chưa chuẩn mực hoặc ngoài luồng). Vui lòng chỉnh lại nhé!", "warning");
        input.focus();
        return;
      }
    }

    await addComment(state.currentBoardId, postId, text, state.user);
    input.value = "";
  } catch (err) {
    showToast("Không thể gửi bình luận: " + getFriendlyError(err), "error");
  } finally {
    submitBtn.disabled = false;
    input.disabled = false;
    submitBtn.textContent = prevBtnText || "Gửi";
  }
}

/* ==========================================================================
   Hộp thoại Tạo / Sửa bài đăng & Câu hỏi bình chọn
   ========================================================================== */
function setPostType(type) {
  state.postType = type === "poll" ? "poll" : "normal";
  el.postTypeGroup.querySelectorAll(".post-type-tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.postType === state.postType);
  });

  const isPoll = state.postType === "poll";
  el.pollBuilderBox.classList.toggle("hidden", !isPoll);
  el.postTitleLabel.innerHTML = isPoll
    ? 'Nội dung câu hỏi <span class="required">*</span>'
    : 'Tiêu đề bài đăng <span class="required">*</span>';
  el.postTitleInput.placeholder = isPoll
    ? "Ví dụ: Khi tăng khối lượng vật lên 2 lần thì trọng lực thay đổi thế nào?"
    : "Ví dụ: Nhóm 1 - Kết quả thí nghiệm Trọng lực...";
  el.postContentLabel.textContent = isPoll ? "Gợi ý / Mô tả thêm (không bắt buộc)" : "Nội dung";
}

function renderPollBuilderOptions() {
  el.pollOptionsContainer.innerHTML = state.pollDraftOptions
    .map(
      (opt, idx) => `
      <div class="poll-option-row" data-poll-idx="${idx}">
        <input type="text" class="poll-opt-text" maxlength="100" value="${escapeAttr(opt.text)}" placeholder="Phương án ${idx + 1}..." />
        <label class="poll-correct-toggle" title="Đánh dấu là đáp án đúng (tùy chọn)">
          <input type="checkbox" class="poll-opt-correct" ${opt.isCorrect ? "checked" : ""} />
          <span>Đúng</span>
        </label>
        <button type="button" class="btn btn-icon" data-remove-poll-opt="${idx}" title="Xóa phương án" aria-label="Xóa phương án">✕</button>
      </div>
    `
    )
    .join("");
}

function syncPollOptionsFromInputs() {
  const rows = el.pollOptionsContainer.querySelectorAll(".poll-option-row");
  rows.forEach((row, idx) => {
    if (!state.pollDraftOptions[idx]) return;
    state.pollDraftOptions[idx].text = row.querySelector(".poll-opt-text").value;
    state.pollDraftOptions[idx].isCorrect = row.querySelector(".poll-opt-correct").checked;
  });
}

function openPostModal(post, presetSectionId = "") {
  if (!state.user) {
    openGuestModal(() => openPostModal(post, presetSectionId));
    return;
  }

  el.postForm.reset();
  state.pendingFile = null;
  el.postTypeGroup.classList.toggle("hidden", !state.isAdmin);

  const sections = getBoardSections();
  if (sections.length > 0) {
    el.postSectionGroup.classList.remove("hidden");
    el.postSectionSelect.innerHTML = sections
      .map((s) => `<option value="${escapeAttr(s.id)}">${escapeHtml(s.title)}</option>`)
      .join("");
    const chosenId = presetSectionId || post?.sectionId || sections[0].id;
    el.postSectionSelect.value = sections.some((s) => s.id === chosenId) ? chosenId : sections[0].id;
  } else {
    el.postSectionGroup.classList.add("hidden");
    el.postSectionSelect.innerHTML = "";
  }

  if (post) {
    el.postModalTitle.textContent = "Chỉnh sửa bài đăng";
    el.postLinkInput.value = post.linkUrl || "";
    el.btnSubmitPostText.textContent = "Lưu thay đổi";
    el.postIdInput.value = post.id;
    el.postTitleInput.value = post.title || "";
    el.postContentInput.value = post.content || "";
    selectCardColor(post.cardColor || "#ffffff");

    if (post.postType === "poll" && post.poll && Array.isArray(post.poll.options)) {
      state.pollDraftOptions = post.poll.options.map((o) => ({
        id: o.id,
        text: o.text || "",
        isCorrect: Boolean(o.isCorrect),
        voters: Array.isArray(o.voters) ? [...o.voters] : []
      }));
      el.pollAllowMultiple.checked = Boolean(post.poll.allowMultiple);
      setPostType("poll");
    } else {
      state.pollDraftOptions = [
        { id: "opt_a", text: "", isCorrect: false, voters: [] },
        { id: "opt_b", text: "", isCorrect: false, voters: [] }
      ];
      el.pollAllowMultiple.checked = false;
      setPostType("normal");
    }
    renderPollBuilderOptions();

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
    state.pollDraftOptions = [
      { id: `opt_${Date.now()}_0`, text: "", isCorrect: false, voters: [] },
      { id: `opt_${Date.now()}_1`, text: "", isCorrect: false, voters: [] }
    ];
    el.pollAllowMultiple.checked = false;
    setPostType("normal");
    renderPollBuilderOptions();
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
  const linkUrl = (el.postLinkInput?.value || "").trim();
  const content = el.postContentInput.value.trim();
  const editingId = el.postIdInput.value.trim();

  if (!title) {
    showToast("Vui lòng nhập tiêu đề.", "warning");
    el.postTitleInput.focus();
    return;
  }

  let pollPayload = null;
  if (state.postType === "poll") {
    syncPollOptionsFromInputs();
    const cleanedOptions = state.pollDraftOptions
      .map((o) => ({ ...o, text: o.text.trim() }))
      .filter((o) => o.text.length > 0);

    if (cleanedOptions.length < 2) {
      showToast("Vui lòng nhập ít nhất 2 phương án trả lời cho câu hỏi.", "warning");
      return;
    }

    pollPayload = {
      allowMultiple: Boolean(el.pollAllowMultiple.checked),
      options: cleanedOptions
    };
  }

  const submittedFile = state.pendingFile;
  setPostSubmitting(true, submittedFile ? "Đang tải tệp lên Drive..." : "Đang lưu bài...");

  try {
    let attachment = { ...state.existingAttachment };

    if (submittedFile) {
      attachment = await uploadFileToDrive(submittedFile);
    }

    const selectedSec = el.postSectionGroup.classList.contains("hidden")
      ? ""
      : (el.postSectionSelect.value || "");

    const payload = {
      title,
      content,
      sectionId: selectedSec,
      cardColor: state.selectedCardColor,
      fileUrl: attachment.fileUrl,
      fileName: attachment.fileName,
      fileType: attachment.fileType,
      linkUrl,
      approvalStatus: (!editingId && state.boardSettings.requireApproval && !state.isAdmin) ? "pending" : "approved",
      postType: state.postType,
      poll: pollPayload
    };

    let savedPostId = editingId;
    if (editingId) {
      await updatePost(state.currentBoardId, editingId, payload);
      showToast("Đã cập nhật!", "success");
    } else {
      const createdRef = await createPost(state.currentBoardId, payload, state.user);
      savedPostId = createdRef?.id || "";
      showToast("Đã đăng lên bảng thành công!", "success");
    }

    closeModal("postModal");

    // Nếu là học sinh nộp/sửa bài qua dấu '+' và bảng bật AI tự kiểm tra -> chạy AI duyệt ngầm
    if (
      savedPostId &&
      !state.isAdmin &&
      !state.isDemoMode &&
      state.boardSettings.aiEnabled !== false &&
      state.boardSettings.aiAutoReview !== false &&
      payload.postType === "normal"
    ) {
      const existingPost = editingId ? state.posts.find((p) => p.id === editingId) : null;
      const authorName =
        state.user?.displayName ||
        localStorage.getItem("dt_padlet_guest_name") ||
        state.user?.email ||
        "Học sinh";

      triggerAutoAiReviewForStudentPost({
        boardId: state.currentBoardId,
        postId: savedPostId,
        postData: {
          id: savedPostId,
          title: payload.title,
          content: payload.content,
          sectionId: payload.sectionId,
          authorName,
          fileName: payload.fileName,
          fileType: payload.fileType,
          linkUrl: payload.linkUrl,
          approvalStatus: existingPost ? (existingPost.approvalStatus || "approved") : payload.approvalStatus
        },
        file: submittedFile,
        category: payload.fileType === "image" ? "image" : "document",
        user: state.user
      });
    }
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
function openGradeModal(post) {
  el.gradePostIdInput.value = post.id;
  el.gradeScoreInput.value = typeof post.grade === "number" ? String(post.grade) : "";
  el.gradeNoteInput.value = post.gradeNote || "";
  openModal("gradeModal");
  setTimeout(() => el.gradeScoreInput.focus(), 50);
}

async function handleGradeSubmit(e) {
  e.preventDefault();
  if (!state.isAdmin) return;
  const postId = el.gradePostIdInput.value;
  const rawScore = el.gradeScoreInput.value.trim();
  const note = el.gradeNoteInput.value.trim();

  if (rawScore !== "") {
    const num = Number(rawScore);
    if (Number.isNaN(num) || num < 0 || num > 10) {
      showToast("Điểm số phải từ 0 đến 10.", "warning");
      return;
    }
  }

  try {
    setButtonLoading(el.btnSubmitGrade, true);
    await gradePost(state.currentBoardId, postId, rawScore === "" ? null : Number(rawScore), note);
    closeModal("gradeModal");
    showToast("Đã lưu điểm!", "success");
  } catch (err) {
    showToast("Không thể lưu điểm: " + getFriendlyError(err), "error");
  } finally {
    setButtonLoading(el.btnSubmitGrade, false);
  }
}

async function handleClearGrade() {
  if (!state.isAdmin) return;
  const postId = el.gradePostIdInput.value;
  try {
    setButtonLoading(el.btnSubmitGrade, true);
    await gradePost(state.currentBoardId, postId, null, "");
    closeModal("gradeModal");
    showToast("Đã xóa điểm bài đăng.", "info");
  } catch (err) {
    showToast("Không thể xóa điểm: " + getFriendlyError(err), "error");
  } finally {
    setButtonLoading(el.btnSubmitGrade, false);
  }
}

function openSettingsModal() {
  if (!state.isAdmin) return;
  el.boardTitleInput.value = state.boardSettings.title || "";
  el.boardDescInput.value = state.boardSettings.description || "";
  selectBoardBg(state.boardSettings.background || "slate");

  el.boardFrozenInput.checked = Boolean(state.boardSettings.isFrozen);
  el.boardApprovalInput.checked = Boolean(state.boardSettings.requireApproval);
  if (el.boardAiEnabledInput) {
    el.boardAiEnabledInput.checked = state.boardSettings.aiEnabled !== false;
  }
  if (el.boardAiAutoReviewInput) {
    el.boardAiAutoReviewInput.checked = state.boardSettings.aiAutoReview !== false;
  }
  if (el.boardAiAutoApproveInput) {
    el.boardAiAutoApproveInput.checked = Boolean(state.boardSettings.aiAutoApprove);
  }
  if (el.boardAiModerateCommentsInput) {
    el.boardAiModerateCommentsInput.checked = state.boardSettings.aiModerateComments !== false;
  }
  if (el.boardAiPromptInput) {
    el.boardAiPromptInput.value = state.boardSettings.aiPrompt || "";
  }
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
        visibilityMode,
        isFrozen: el.boardFrozenInput.checked,
        requireApproval: el.boardApprovalInput.checked,
        aiEnabled: el.boardAiEnabledInput ? el.boardAiEnabledInput.checked : true,
        aiAutoReview: el.boardAiAutoReviewInput ? el.boardAiAutoReviewInput.checked : true,
        aiAutoApprove: el.boardAiAutoApproveInput ? el.boardAiAutoApproveInput.checked : false,
        aiModerateComments: el.boardAiModerateCommentsInput ? el.boardAiModerateCommentsInput.checked : true,
        aiPrompt: el.boardAiPromptInput ? el.boardAiPromptInput.value.trim() : ""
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
   Trợ lý AI tự kiểm tra bài nộp, duyệt từng bài & kiểm tra toàn bảng
   ========================================================================== */
async function deleteExistingAiComments(boardId, postId) {
  const existing = state.commentsByPost.get(postId) || [];
  const aiComments = existing.filter(
    (c) => c.isAi || c.authorName === "Trợ lý AI của Thầy Lội"
  );
  for (const c of aiComments) {
    // Chỉ xóa bình luận AI mà người dùng hiện tại có quyền xóa (Admin xóa được hết; HS xóa được bình luận AI do phiên mình tạo)
    if (state.isAdmin || (state.user && c.authorUid === state.user.uid)) {
      try {
        await deleteComment(boardId, postId, c.id);
      } catch (_) {}
    }
  }
}

async function triggerAutoAiReviewForStudentPost({ boardId, postId, postData, file, category, user }) {
  if (!postId || !user) return;
  showToast("🤖 Trợ lý AI của Thầy Lội đang kiểm tra bài vừa nộp...", "info");

  try {
    const result = await reviewPostWithAi({
      post: postData,
      file,
      category,
      boardContext: buildAiBoardContext()
    });

    const canAutoApprove = Boolean(
      result.status === "pass" &&
      state.boardSettings.requireApproval &&
      state.boardSettings.aiAutoApprove &&
      postData.approvalStatus === "pending"
    );

    await savePostAiReview(boardId, postId, {
      status: result.status,
      note: result.shortNote,
      autoApprove: canAutoApprove
    });

    await deleteExistingAiComments(boardId, postId);
    await addAiComment(boardId, postId, result.comment, user, result.status);

    if (canAutoApprove) {
      showToast("✅ Trợ lý AI đã kiểm tra đạt yêu cầu và tự động duyệt bài của bạn!", "success");
    } else if (result.status === "pass") {
      showToast("🤖 Trợ lý AI: Bài nộp đã đầy đủ yêu cầu!", "success");
    } else {
      showToast("⚠️ Trợ lý AI góp ý: Bài còn thiếu — xem bình luận ngay dưới bài để bổ sung nhé!", "warning");
    }
  } catch (err) {
    console.error("Lỗi AI tự kiểm tra bài nộp:", err);
  }
}

async function runSinglePostAiReview(post, { postComment = true, allowAutoApprove = false, triggerBtn = null } = {}) {
  if (!state.isAdmin || !state.user || !post) return null;

  const prevLabel = triggerBtn ? triggerBtn.textContent : "";
  const targetBoardId = state.currentBoardId;

  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = "⏳";
  }

  try {
    const result = await reviewPostWithAi({
      post,
      boardContext: buildAiBoardContext()
    });

    if (state.currentBoardId !== targetBoardId) {
      return { ...result, autoApproved: false, aborted: true };
    }

    const shouldAutoApprove = Boolean(
      allowAutoApprove &&
      result.status === "pass" &&
      state.boardSettings.requireApproval &&
      post.approvalStatus === "pending"
    );

    await savePostAiReview(targetBoardId, post.id, {
      status: result.status,
      note: result.shortNote,
      autoApprove: shouldAutoApprove
    });

    if (postComment) {
      await deleteExistingAiComments(targetBoardId, post.id);
      await addAiComment(targetBoardId, post.id, result.comment, state.user, result.status);
    }

    if (triggerBtn) {
      if (shouldAutoApprove) {
        showToast(`✅ AI đã kiểm tra Đạt và duyệt bài "${post.title}"!`, "success");
      } else if (result.status === "pass") {
        showToast(`🤖 AI đánh giá Đạt cho "${post.title}".`, "success");
      } else {
        showToast(`⚠️ AI đã bình luận nhắc bổ sung cho "${post.title}".`, "warning");
      }
    }

    return { ...result, autoApproved: shouldAutoApprove };
  } catch (err) {
    if (triggerBtn) {
      showToast("AI chưa kiểm tra được bài này: " + getFriendlyError(err), "error");
    }
    throw err;
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = prevLabel || "🤖";
    }
  }
}

function getStudentPostsForReview() {
  return state.posts.filter((p) => {
    const isByAdmin = Boolean(p.authorIsAdmin || isAdminEmail(p.authorEmail));
    return !isByAdmin && p.postType !== "poll";
  });
}

function openAiReviewModal(presetScope = "") {
  if (!state.isAdmin) return;

  const studentPosts = getStudentPostsForReview();
  const pendingPosts = studentPosts.filter(
    (p) => state.boardSettings.requireApproval && p.approvalStatus === "pending"
  );

  const sections = getBoardSections();
  const emptySections = sections.filter((sec) => {
    const colPosts = state.posts.filter((p) => p.sectionId === sec.id);
    const hasStudentPost = colPosts.some((p) => !(p.authorIsAdmin || isAdminEmail(p.authorEmail)));
    const hasOnlyAdminPost = colPosts.length > 0 && !hasStudentPost;
    return colPosts.length === 0 && !hasOnlyAdminPost;
  });

  if (el.aiReviewPendingCount) el.aiReviewPendingCount.textContent = String(pendingPosts.length);
  if (el.aiReviewStudentCount) el.aiReviewStudentCount.textContent = String(studentPosts.length);
  if (el.aiReviewEmptyColsCount) el.aiReviewEmptyColsCount.textContent = String(emptySections.length);

  if (el.aiReviewEmptyColsBox) {
    if (emptySections.length > 0) {
      el.aiReviewEmptyColsBox.innerHTML = `⚠️ <strong>Các cột chưa có bài đăng nào:</strong> ${emptySections
        .map((s) => escapeHtml(s.title))
        .join(", ")}`;
      el.aiReviewEmptyColsBox.classList.remove("hidden");
    } else {
      el.aiReviewEmptyColsBox.classList.add("hidden");
      el.aiReviewEmptyColsBox.innerHTML = "";
    }
  }

  // Chọn phạm vi mặc định (hoặc theo presetScope nếu mở từ nút dọn bình luận cũ)
  const validPreset =
    typeof presetScope === "string" && ["pending", "groups_content", "all", "comments"].includes(presetScope)
      ? presetScope
      : "";
  const defaultScope = validPreset || (pendingPosts.length > 0 ? "pending" : (sections.length > 0 ? "groups_content" : "all"));
  const scopeRadio = el.aiReviewModal?.querySelector(`input[name="aiReviewScope"][value="${defaultScope}"]`);
  if (scopeRadio) scopeRadio.checked = true;

  if (el.aiReviewAutoApproveInput) {
    el.aiReviewAutoApproveInput.checked = Boolean(state.boardSettings.aiAutoApprove);
  }
  if (el.aiReviewPostCommentsInput) {
    el.aiReviewPostCommentsInput.checked = true;
  }
  if (el.aiReviewAutoDeleteCommentsInput) {
    el.aiReviewAutoDeleteCommentsInput.checked = true;
  }

  if (!state.isBatchReviewing) {
    el.aiReviewProgressBox?.classList.add("hidden");
    el.aiReviewResultsList?.classList.add("hidden");
    if (el.aiReviewResultsList) el.aiReviewResultsList.innerHTML = "";
    el.btnStopAiBatchReview?.classList.add("hidden");
    if (el.btnStartAiBatchReviewText) el.btnStartAiBatchReviewText.textContent = "🚀 Bắt đầu AI kiểm tra";
  }

  openModal("aiReviewModal");
}

async function handleStartAiBatchReview() {
  if (!state.isAdmin || state.isBatchReviewing) return;

  const scopeInput = el.aiReviewModal?.querySelector('input[name="aiReviewScope"]:checked');
  const scope = scopeInput ? scopeInput.value : "all";

  if (scope === "comments") {
    await runBatchCommentModerationScan();
    return;
  }

  if (scope === "groups_content") {
    await runBatchGroupContentReviewModal();
    return;
  }

  const postComments = Boolean(el.aiReviewPostCommentsInput?.checked);
  const autoApprove = Boolean(el.aiReviewAutoApproveInput?.checked);

  const studentPosts = getStudentPostsForReview();
  const targets =
    scope === "pending"
      ? studentPosts.filter((p) => state.boardSettings.requireApproval && p.approvalStatus === "pending")
      : studentPosts;

  if (targets.length === 0) {
    showToast(
      scope === "pending"
        ? "Không có bài học sinh nào đang Chờ duyệt. Thầy hãy chọn 'Kiểm tra toàn bảng' nhé!"
        : "Hiện chưa có bài học sinh nào trên bảng để kiểm tra.",
      "info"
    );
    return;
  }

  const targetBoardId = state.currentBoardId;
  state.isBatchReviewing = true;
  state.stopBatchReviewRequested = false;

  setButtonLoading(el.btnStartAiBatchReview, true);
  if (el.btnStartAiBatchReviewText) el.btnStartAiBatchReviewText.textContent = "Đang kiểm tra...";
  el.btnStopAiBatchReview?.classList.remove("hidden");
  if (el.btnStopAiBatchReview) el.btnStopAiBatchReview.disabled = false;
  el.aiReviewProgressBox?.classList.remove("hidden");
  el.aiReviewResultsList?.classList.remove("hidden");
  if (el.aiReviewResultsList) el.aiReviewResultsList.innerHTML = "";

  const sections = getBoardSections();
  let passCount = 0;
  let warnCount = 0;
  let processed = 0;

  for (const post of targets) {
    if (state.stopBatchReviewRequested || state.currentBoardId !== targetBoardId) break;

    const secTitle = sections.find((s) => s.id === post.sectionId)?.title || "";
    const labelPrefix = secTitle ? `[${secTitle}] ` : "";
    const pctBefore = Math.round((processed / targets.length) * 100);
    if (el.aiReviewProgressText) {
      el.aiReviewProgressText.textContent = `Đang kiểm tra (${processed + 1}/${targets.length}): ${labelPrefix}${post.title}`;
    }
    if (el.aiReviewProgressPct) el.aiReviewProgressPct.textContent = `${pctBefore}%`;
    if (el.aiReviewProgressBar) el.aiReviewProgressBar.style.width = `${pctBefore}%`;

    try {
      const res = await runSinglePostAiReview(post, {
        postComment: postComments,
        allowAutoApprove: autoApprove
      });
      if (res?.aborted || state.currentBoardId !== targetBoardId) break;

      const isPass = res?.status === "pass";
      if (isPass) passCount += 1;
      else warnCount += 1;

      const stillPending = Boolean(
        state.boardSettings.requireApproval &&
        post.approvalStatus === "pending" &&
        !res?.autoApproved
      );

      const badgeText = res?.autoApproved
        ? "✅ Đạt • Đã tự duyệt"
        : isPass
        ? "✅ Đạt"
        : "⚠️ Cần bổ sung";

      const itemEl = document.createElement("div");
      itemEl.className = `ai-review-result-item ${isPass ? "pass" : "warn"}`;
      itemEl.innerHTML = `
        <div class="ai-review-result-head">
          <span class="ai-review-result-title">${escapeHtml(labelPrefix + (post.title || "(Không tiêu đề)"))} — ${escapeHtml(post.authorName || "HS")}</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="post-ai-badge ${isPass ? "pass" : "warn"}">${badgeText}</span>
            ${stillPending ? `<button type="button" class="btn-approve-post" data-batch-approve="${escapeAttr(post.id)}">✓ Duyệt</button>` : ""}
          </div>
        </div>
        <p class="ai-review-result-note">${escapeHtml(res?.comment || "")}</p>
      `;
      el.aiReviewResultsList?.appendChild(itemEl);
      if (el.aiReviewResultsList) {
        el.aiReviewResultsList.scrollTop = el.aiReviewResultsList.scrollHeight;
      }
    } catch (err) {
      const errEl = document.createElement("div");
      errEl.className = "ai-review-result-item error";
      errEl.innerHTML = `
        <div class="ai-review-result-head">
          <span class="ai-review-result-title">${escapeHtml(labelPrefix + (post.title || "(Không tiêu đề)"))}</span>
          <span class="post-ai-badge warn">Lỗi</span>
        </div>
        <p class="ai-review-result-note">${escapeHtml(getFriendlyError(err))}</p>
      `;
      el.aiReviewResultsList?.appendChild(errEl);
    }

    processed += 1;
    const pctAfter = Math.round((processed / targets.length) * 100);
    if (el.aiReviewProgressPct) el.aiReviewProgressPct.textContent = `${pctAfter}%`;
    if (el.aiReviewProgressBar) el.aiReviewProgressBar.style.width = `${pctAfter}%`;

    if (processed < targets.length && !state.stopBatchReviewRequested && state.currentBoardId === targetBoardId) {
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  const stoppedText = state.stopBatchReviewRequested || state.currentBoardId !== targetBoardId ? " (đã dừng sớm)" : "";
  if (el.aiReviewProgressText) {
    el.aiReviewProgressText.textContent = `Hoàn tất ${processed}/${targets.length} bài${stoppedText}: ${passCount} đạt, ${warnCount} cần bổ sung.`;
  }

  state.isBatchReviewing = false;
  state.stopBatchReviewRequested = false;
  setButtonLoading(el.btnStartAiBatchReview, false);
  if (el.btnStartAiBatchReviewText) el.btnStartAiBatchReviewText.textContent = "🔄 Kiểm tra lại";
  el.btnStopAiBatchReview?.classList.add("hidden");

  showToast(`AI đã kiểm tra xong ${processed} bài (${passCount} đạt, ${warnCount} cần bổ sung).`, "success");
}

function hasExistingAiComment(postId) {
  const comments = state.commentsByPost.get(postId) || [];
  return comments.some((c) => Boolean(c.isAi || c.authorName === "Trợ lý AI của Thầy Lội"));
}

async function runBulkTeacherChatUpdate({ boardId, status = "pass", commentText, scope = "all_groups" }) {
  const targetBoardId = boardId || state.currentBoardId;
  if (!state.isAdmin || !state.user) {
    throw new Error("Chỉ quản trị viên mới có quyền thực hiện thao tác hàng loạt.");
  }
  if (targetBoardId !== state.currentBoardId) {
    throw new Error("Bảng hiện tại đã thay đổi, hủy thao tác để tránh sửa nhầm bảng.");
  }

  const studentPosts = getStudentPostsForReview();
  if (studentPosts.length === 0) {
    return { updatedCount: 0, updatedGroups: [] };
  }

  let targets = [];
  if (scope === "warn_only") {
    targets = studentPosts.filter((p) => p.aiReviewStatus === "needs_revision");
  } else {
    const selectedIds = new Set();
    const sections = getBoardSections();

    // 1. Luôn cập nhật toàn bộ các thẻ đã có đánh giá AI hoặc bình luận AI cũ để thay sạch nhận xét sai
    for (const p of studentPosts) {
      if (p.aiReviewStatus === "pass" || p.aiReviewStatus === "needs_revision" || hasExistingAiComment(p.id)) {
        selectedIds.add(p.id);
        targets.push(p);
      }
    }

    // 2. Với các cột/nhóm có bài học sinh nhưng chưa có thẻ nào được AI nhận xét -> chọn thẻ cuối cùng của cột nhóm đó
    if (sections.length > 0) {
      for (const sec of sections) {
        const colStudentPosts = studentPosts.filter((p) => p.sectionId === sec.id);
        if (colStudentPosts.length === 0) continue;
        const alreadyHasOne = colStudentPosts.some((p) => selectedIds.has(p.id));
        if (!alreadyHasOne) {
          const rep = colStudentPosts[colStudentPosts.length - 1];
          selectedIds.add(rep.id);
          targets.push(rep);
        }
      }
    } else if (targets.length === 0) {
      targets = [...studentPosts];
    }
  }

  if (targets.length === 0) {
    return { updatedCount: 0, updatedGroups: [] };
  }

  const sections = getBoardSections();
  const updatedGroupSet = new Set();
  let updatedCount = 0;
  const BATCH_SIZE = 3;

  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    if (state.currentBoardId !== targetBoardId) break;
    const chunk = targets.slice(i, i + BATCH_SIZE);
    await Promise.all(
      chunk.map(async (post) => {
        if (state.currentBoardId !== targetBoardId) return;
        try {
          await deleteExistingAiComments(targetBoardId, post.id);
          await savePostAiReview(targetBoardId, post.id, {
            status,
            note: commentText.slice(0, 220),
            autoApprove: false
          });
          await addAiComment(targetBoardId, post.id, commentText, state.user, status);
          updatedCount += 1;
          const sec = sections.find((s) => s.id === post.sectionId);
          if (sec?.title) updatedGroupSet.add(sec.title);
        } catch (itemErr) {
          console.error(`Lỗi cập nhật thẻ "${post.title}":`, itemErr);
        }
      })
    );
  }

  const updatedGroups = Array.from(updatedGroupSet);
  if (updatedCount > 0) {
    showToast(`🤖 AI đã cập nhật hàng loạt ${updatedCount} thẻ trên bảng hiện tại!`, "success");
  }
  return { updatedCount, updatedGroups };
}

function collectStudentGroupsOnBoard() {
  const studentPosts = getStudentPostsForReview();
  const sections = getBoardSections();
  const groups = [];

  if (sections.length > 0) {
    const validIds = new Set(sections.map((s) => s.id));
    for (const sec of sections) {
      const colPosts = studentPosts.filter((p) => p.sectionId === sec.id);
      if (colPosts.length > 0) {
        groups.push({ sectionId: sec.id, groupTitle: sec.title, posts: colPosts });
      }
    }
    const ungrouped = studentPosts.filter((p) => !validIds.has(p.sectionId));
    if (ungrouped.length > 0) {
      groups.push({ sectionId: "", groupTitle: "Bài chưa phân cột", posts: ungrouped });
    }
  } else {
    for (const post of studentPosts) {
      groups.push({
        sectionId: "",
        groupTitle: post.authorName || post.title || "Học sinh",
        posts: [post]
      });
    }
  }

  return groups;
}

function pickMainContentPostForGroup(groupPosts) {
  if (!Array.isArray(groupPosts) || groupPosts.length === 0) return null;
  // Luôn gắn bình luận nhận xét AI tại thẻ cuối cùng của cột nhóm theo quy luật thống nhất
  return groupPosts[groupPosts.length - 1];
}

async function applyGroupContentReviewToFirestore({
  targetBoardId,
  groupPosts,
  result,
  postComment = true,
  allowAutoApprove = false
}) {
  const mainPost = pickMainContentPostForGroup(groupPosts);
  if (!mainPost) return null;

  for (const p of groupPosts) {
    if (state.currentBoardId !== targetBoardId) return null;
    const shouldClearComment = p.id === mainPost.id || hasExistingAiComment(p.id);
    if (shouldClearComment && postComment) {
      try {
        await deleteExistingAiComments(targetBoardId, p.id);
      } catch (_) {}
    }

    const shouldUpdateStatus =
      p.id === mainPost.id ||
      p.aiReviewStatus === "needs_revision" ||
      p.aiReviewStatus === "pass" ||
      hasExistingAiComment(p.id);

    if (shouldUpdateStatus) {
      const autoApprove = Boolean(
        allowAutoApprove &&
        result.status === "pass" &&
        state.boardSettings.requireApproval &&
        p.approvalStatus === "pending"
      );
      try {
        await savePostAiReview(targetBoardId, p.id, {
          status: result.status,
          note: result.shortNote,
          autoApprove
        });
      } catch (err) {
        console.error(`Lỗi lưu đánh giá thẻ "${p.title}":`, err);
      }
    }
  }

  if (postComment && state.currentBoardId === targetBoardId) {
    await addAiComment(targetBoardId, mainPost.id, result.comment, state.user, result.status);
  }
  return mainPost;
}

async function runBulkGroupContentReviewForChat({ boardId, forceStatus = "", extraInstruction = "" } = {}) {
  const targetBoardId = boardId || state.currentBoardId;
  if (!state.isAdmin || !state.user) {
    throw new Error("Chỉ quản trị viên mới có quyền đọc và nhận xét nội dung toàn bảng.");
  }
  if (targetBoardId !== state.currentBoardId) {
    throw new Error("Bảng hiện tại đã thay đổi, hủy thao tác để tránh sửa nhầm bảng.");
  }

  const groups = collectStudentGroupsOnBoard();
  if (groups.length === 0) {
    return { groupReports: [] };
  }

  const boardCtx = buildAiBoardContext();
  const groupReports = [];

  for (let i = 0; i < groups.length; i += 1) {
    if (state.currentBoardId !== targetBoardId) break;
    const group = groups[i];
    try {
      const result = await reviewGroupContentWithAi({
        sectionTitle: group.groupTitle,
        groupPosts: group.posts,
        boardContext: boardCtx,
        forceStatus,
        extraInstruction
      });
      if (state.currentBoardId !== targetBoardId) break;

      const mainPost = await applyGroupContentReviewToFirestore({
        targetBoardId,
        groupPosts: group.posts,
        result,
        postComment: true,
        allowAutoApprove: false
      });

      groupReports.push({
        groupTitle: group.groupTitle,
        mainPostTitle: mainPost?.title || "",
        status: result.status,
        comment: result.comment
      });
    } catch (err) {
      console.error(`Lỗi đọc & nhận xét ${group.groupTitle}:`, err);
    }

    if (i < groups.length - 1 && state.currentBoardId === targetBoardId) {
      await new Promise((r) => setTimeout(r, 380));
    }
  }

  if (groupReports.length > 0) {
    showToast(`📝 AI đã đọc bài và đăng nhận xét nội dung cho ${groupReports.length} nhóm!`, "success");
  }
  return { groupReports };
}

async function runBatchGroupContentReviewModal() {
  const groups = collectStudentGroupsOnBoard();
  if (groups.length === 0) {
    showToast("Hiện chưa có bài làm nào của học sinh trên bảng này.", "info");
    return;
  }

  const postComments = Boolean(el.aiReviewPostCommentsInput?.checked);
  const autoApprove = Boolean(el.aiReviewAutoApproveInput?.checked);
  const targetBoardId = state.currentBoardId;

  state.isBatchReviewing = true;
  state.stopBatchReviewRequested = false;

  setButtonLoading(el.btnStartAiBatchReview, true);
  if (el.btnStartAiBatchReviewText) el.btnStartAiBatchReviewText.textContent = "Đang đọc bài các nhóm...";
  el.btnStopAiBatchReview?.classList.remove("hidden");
  if (el.btnStopAiBatchReview) el.btnStopAiBatchReview.disabled = false;
  el.aiReviewProgressBox?.classList.remove("hidden");
  el.aiReviewResultsList?.classList.remove("hidden");
  if (el.aiReviewResultsList) el.aiReviewResultsList.innerHTML = "";

  const boardCtx = buildAiBoardContext();
  let passCount = 0;
  let warnCount = 0;
  let processed = 0;

  for (const group of groups) {
    if (state.stopBatchReviewRequested || state.currentBoardId !== targetBoardId) break;

    const pctBefore = Math.round((processed / groups.length) * 100);
    if (el.aiReviewProgressText) {
      el.aiReviewProgressText.textContent = `Đang đọc nội dung (${processed + 1}/${groups.length}): ${group.groupTitle} (${group.posts.length} thẻ)...`;
    }
    if (el.aiReviewProgressPct) el.aiReviewProgressPct.textContent = `${pctBefore}%`;
    if (el.aiReviewProgressBar) el.aiReviewProgressBar.style.width = `${pctBefore}%`;

    try {
      const res = await reviewGroupContentWithAi({
        sectionTitle: group.groupTitle,
        groupPosts: group.posts,
        boardContext: boardCtx
      });
      if (state.currentBoardId !== targetBoardId) break;

      const mainPost = await applyGroupContentReviewToFirestore({
        targetBoardId,
        groupPosts: group.posts,
        result: res,
        postComment: postComments,
        allowAutoApprove: autoApprove
      });

      const isPass = res.status === "pass";
      if (isPass) passCount += 1;
      else warnCount += 1;

      const itemEl = document.createElement("div");
      itemEl.className = `ai-review-result-item ${isPass ? "pass" : "warn"}`;
      itemEl.innerHTML = `
        <div class="ai-review-result-head">
          <span class="ai-review-result-title">📝 ${escapeHtml(group.groupTitle)} (${group.posts.length} thẻ${mainPost?.title ? ` • gắn tại "${escapeHtml(mainPost.title)}"` : ""})</span>
          <span class="post-ai-badge ${isPass ? "pass" : "warn"}">${isPass ? "✅ Đạt" : "⚠️ Cần bổ sung"}</span>
        </div>
        <p class="ai-review-result-note">${escapeHtml(res.comment)}</p>
      `;
      el.aiReviewResultsList?.appendChild(itemEl);
      if (el.aiReviewResultsList) {
        el.aiReviewResultsList.scrollTop = el.aiReviewResultsList.scrollHeight;
      }
    } catch (err) {
      const errEl = document.createElement("div");
      errEl.className = "ai-review-result-item error";
      errEl.innerHTML = `
        <div class="ai-review-result-head">
          <span class="ai-review-result-title">${escapeHtml(group.groupTitle)}</span>
          <span class="post-ai-badge warn">Lỗi</span>
        </div>
        <p class="ai-review-result-note">${escapeHtml(getFriendlyError(err))}</p>
      `;
      el.aiReviewResultsList?.appendChild(errEl);
    }

    processed += 1;
    const pctAfter = Math.round((processed / groups.length) * 100);
    if (el.aiReviewProgressPct) el.aiReviewProgressPct.textContent = `${pctAfter}%`;
    if (el.aiReviewProgressBar) el.aiReviewProgressBar.style.width = `${pctAfter}%`;

    if (processed < groups.length && !state.stopBatchReviewRequested && state.currentBoardId === targetBoardId) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  const stoppedText = state.stopBatchReviewRequested || state.currentBoardId !== targetBoardId ? " (đã dừng sớm)" : "";
  if (el.aiReviewProgressText) {
    el.aiReviewProgressText.textContent = `Đã đọc & nhận xét ${processed}/${groups.length} nhóm${stoppedText}: ${passCount} đạt, ${warnCount} cần bổ sung.`;
  }

  state.isBatchReviewing = false;
  state.stopBatchReviewRequested = false;
  setButtonLoading(el.btnStartAiBatchReview, false);
  if (el.btnStartAiBatchReviewText) el.btnStartAiBatchReviewText.textContent = "🔄 Nhận xét lại";
  el.btnStopAiBatchReview?.classList.add("hidden");

  showToast(`📝 AI đã đọc nội dung và nhận xét xong ${processed} nhóm (${passCount} đạt, ${warnCount} cần bổ sung).`, "success");
}

async function readOtherBoardsForAi({ boardIds = [] } = {}) {
  if (!state.isAdmin) {
    throw new Error("Chỉ quản trị viên mới có quyền đọc nội dung các bảng khác.");
  }

  const allKnownIds = [
    state.currentBoardId,
    ...(Array.isArray(state.boardsList) ? state.boardsList.map((b) => b.id) : []),
    DEFAULT_BOARD_ID
  ];
  const uniqueKnown = Array.from(new Set(allKnownIds.filter(Boolean)));

  const targetIds =
    Array.isArray(boardIds) && boardIds.length > 0
      ? boardIds.slice(0, 4)
      : uniqueKnown.slice(0, 4);

  const snapshots = [];
  for (const id of targetIds) {
    try {
      const snap = await fetchBoardSnapshot(id);
      if (snap && Array.isArray(snap.posts)) {
        snap.posts = snap.posts.map((p) => ({
          ...p,
          authorIsAdmin: Boolean(p.authorIsAdmin || isAdminEmail(p.authorEmail))
        }));
        snapshots.push(snap);
      }
    } catch (err) {
      console.error(`Không thể đọc bảng "${id}":`, err);
    }
  }
  return snapshots;
}

function collectStudentCommentsOnBoard() {
  const commentTargets = [];
  for (const post of state.posts) {
    const comments = state.commentsByPost.get(post.id) || [];
    for (const c of comments) {
      const isAiOrAdmin = Boolean(
        c.isAi ||
        c.authorName === "Trợ lý AI của Thầy Lội" ||
        (state.user && c.authorUid === state.user.uid)
      );
      if (!isAiOrAdmin && c.text) {
        commentTargets.push({ post, comment: c });
      }
    }
  }
  return commentTargets;
}

async function scanAndAutoDeleteOldCommentsForChat({ boardId } = {}) {
  const targetBoardId = boardId || state.currentBoardId;
  if (!state.isAdmin || !state.user) {
    throw new Error("Chỉ quản trị viên mới có quyền quét và xóa bình luận.");
  }
  if (targetBoardId !== state.currentBoardId) {
    throw new Error("Bảng hiện tại đã thay đổi, hủy quét bình luận để tránh nhầm bảng.");
  }

  const commentTargets = collectStudentCommentsOnBoard();
  const boardCtx = buildAiBoardContext();
  const deletedItems = [];
  let totalScanned = 0;

  for (const item of commentTargets) {
    if (state.currentBoardId !== targetBoardId) break;
    totalScanned += 1;
    try {
      const res = await moderateCommentWithAi({
        commentText: item.comment.text,
        post: item.post,
        boardContext: boardCtx
      });
      if (state.currentBoardId !== targetBoardId) break;
      if (!res.allowed) {
        await deleteComment(targetBoardId, item.post.id, item.comment.id);
        deletedItems.push({
          authorName: item.comment.authorName || "Học sinh",
          postTitle: item.post.title || "(Không tiêu đề)",
          text: item.comment.text,
          reason: res.reason
        });
      }
    } catch (err) {
      console.error("Lỗi quét bình luận cũ:", err);
    }

    if (totalScanned < commentTargets.length && state.currentBoardId === targetBoardId) {
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  if (deletedItems.length > 0) {
    showToast(`🧹 AI đã tự động xóa ${deletedItems.length} bình luận cũ vi phạm!`, "success");
  }
  return { totalScanned, deletedItems };
}

async function runBatchCommentModerationScan() {
  const commentTargets = collectStudentCommentsOnBoard();

  if (commentTargets.length === 0) {
    showToast("Hiện chưa có bình luận nào của học sinh trên bảng này.", "info");
    return;
  }

  const autoDelete = el.aiReviewAutoDeleteCommentsInput
    ? Boolean(el.aiReviewAutoDeleteCommentsInput.checked)
    : true;

  const targetBoardId = state.currentBoardId;
  state.isBatchReviewing = true;
  state.stopBatchReviewRequested = false;

  setButtonLoading(el.btnStartAiBatchReview, true);
  if (el.btnStartAiBatchReviewText) {
    el.btnStartAiBatchReviewText.textContent = autoDelete ? "Đang quét & xóa..." : "Đang quét bình luận...";
  }
  el.btnStopAiBatchReview?.classList.remove("hidden");
  if (el.btnStopAiBatchReview) el.btnStopAiBatchReview.disabled = false;
  el.aiReviewProgressBox?.classList.remove("hidden");
  el.aiReviewResultsList?.classList.remove("hidden");
  if (el.aiReviewResultsList) el.aiReviewResultsList.innerHTML = "";

  const boardCtx = buildAiBoardContext();
  let okCount = 0;
  let flaggedCount = 0;
  let deletedCount = 0;
  let processed = 0;

  for (const item of commentTargets) {
    if (state.stopBatchReviewRequested || state.currentBoardId !== targetBoardId) break;

    const pctBefore = Math.round((processed / commentTargets.length) * 100);
    if (el.aiReviewProgressText) {
      el.aiReviewProgressText.textContent = `Đang đọc bình luận cũ (${processed + 1}/${commentTargets.length})...`;
    }
    if (el.aiReviewProgressPct) el.aiReviewProgressPct.textContent = `${pctBefore}%`;
    if (el.aiReviewProgressBar) el.aiReviewProgressBar.style.width = `${pctBefore}%`;

    try {
      const res = await moderateCommentWithAi({
        commentText: item.comment.text,
        post: item.post,
        boardContext: boardCtx
      });
      if (state.currentBoardId !== targetBoardId) break;

      if (res.allowed) {
        okCount += 1;
      } else {
        flaggedCount += 1;
        let wasDeleted = false;
        if (autoDelete) {
          try {
            await deleteComment(targetBoardId, item.post.id, item.comment.id);
            wasDeleted = true;
            deletedCount += 1;
          } catch (delErr) {
            console.error("Không thể tự xóa bình luận cũ:", delErr);
          }
        }

        const warnEl = document.createElement("div");
        warnEl.className = "ai-review-result-item warn";
        warnEl.innerHTML = `
          <div class="ai-review-result-head">
            <span class="ai-review-result-title">💬 ${escapeHtml(item.comment.authorName || "Học sinh")} (trên bài "${escapeHtml(item.post.title || "")}")</span>
            ${
              wasDeleted
                ? `<span class="post-ai-badge warn">🗑️ Đã tự động xóa</span>`
                : `<button
                    type="button"
                    class="btn-delete-flagged"
                    data-batch-delete-comment="${escapeAttr(item.comment.id)}"
                    data-batch-post-id="${escapeAttr(item.post.id)}"
                  >🗑️ Xóa bình luận</button>`
            }
          </div>
          <p class="ai-review-result-note"><strong>Nội dung:</strong> "${escapeHtml(item.comment.text)}"</p>
          <p class="ai-review-result-note" style="margin-top:3px;color:#b45309;"><strong>Lý do AI xử lý:</strong> ${escapeHtml(res.reason)}</p>
        `;
        el.aiReviewResultsList?.appendChild(warnEl);
        if (el.aiReviewResultsList) {
          el.aiReviewResultsList.scrollTop = el.aiReviewResultsList.scrollHeight;
        }
      }
    } catch (err) {
      const errEl = document.createElement("div");
      errEl.className = "ai-review-result-item error";
      errEl.innerHTML = `
        <div class="ai-review-result-head">
          <span class="ai-review-result-title">${escapeHtml(item.comment.authorName || "Học sinh")}</span>
          <span class="post-ai-badge warn">Lỗi</span>
        </div>
        <p class="ai-review-result-note">${escapeHtml(getFriendlyError(err))}</p>
      `;
      el.aiReviewResultsList?.appendChild(errEl);
    }

    processed += 1;
    const pctAfter = Math.round((processed / commentTargets.length) * 100);
    if (el.aiReviewProgressPct) el.aiReviewProgressPct.textContent = `${pctAfter}%`;
    if (el.aiReviewProgressBar) el.aiReviewProgressBar.style.width = `${pctAfter}%`;

    if (processed < commentTargets.length && !state.stopBatchReviewRequested) {
      await new Promise((r) => setTimeout(r, 380));
    }
  }

  if (flaggedCount === 0 && el.aiReviewResultsList && el.aiReviewResultsList.children.length === 0) {
    el.aiReviewResultsList.innerHTML = `
      <div class="ai-review-result-item pass">
        <div class="ai-review-result-head">
          <span class="ai-review-result-title">✅ Toàn bộ ${okCount} bình luận cũ của học sinh đều lịch sự &amp; đúng trọng tâm!</span>
        </div>
      </div>
    `;
  }

  const stoppedText = state.stopBatchReviewRequested ? " (đã dừng sớm)" : "";
  if (el.aiReviewProgressText) {
    el.aiReviewProgressText.textContent = autoDelete
      ? `Đã đọc ${processed}/${commentTargets.length} bình luận cũ${stoppedText}: ${okCount} phù hợp, đã tự xóa ${deletedCount} bình luận vi phạm.`
      : `Đã đọc ${processed}/${commentTargets.length} bình luận cũ${stoppedText}: ${okCount} phù hợp, ${flaggedCount} cần xóa.`;
  }

  state.isBatchReviewing = false;
  state.stopBatchReviewRequested = false;
  setButtonLoading(el.btnStartAiBatchReview, false);
  if (el.btnStartAiBatchReviewText) el.btnStartAiBatchReviewText.textContent = "🔄 Quét lại";
  el.btnStopAiBatchReview?.classList.add("hidden");

  showToast(
    autoDelete
      ? `AI đã đọc ${processed} bình luận cũ và tự xóa ${deletedCount} bình luận vi phạm.`
      : `AI đã quét ${processed} bình luận cũ (${flaggedCount} bình luận chưa chuẩn mực).`,
    flaggedCount > 0 ? "warning" : "success"
  );
}

async function handleAiReviewResultsClick(e) {
  const deleteCommentBtn = e.target.closest("button[data-batch-delete-comment]");
  if (deleteCommentBtn && state.isAdmin) {
    const commentId = deleteCommentBtn.dataset.batchDeleteComment;
    const postId = deleteCommentBtn.dataset.batchPostId;
    if (!commentId || !postId) return;
    try {
      deleteCommentBtn.disabled = true;
      await deleteComment(state.currentBoardId, postId, commentId);
      deleteCommentBtn.textContent = "✓ Đã xóa";
      showToast("Đã xóa bình luận vi phạm!", "success");
    } catch (err) {
      deleteCommentBtn.disabled = false;
      showToast("Không thể xóa bình luận: " + getFriendlyError(err), "error");
    }
    return;
  }

  const approveBtn = e.target.closest("button[data-batch-approve]");
  if (!approveBtn || !state.isAdmin) return;
  const postId = approveBtn.dataset.batchApprove;
  if (!postId) return;

  try {
    approveBtn.disabled = true;
    await approvePost(state.currentBoardId, postId);
    approveBtn.textContent = "✓ Đã duyệt";
    showToast("Đã duyệt bài đăng!", "success");
  } catch (err) {
    approveBtn.disabled = false;
    showToast("Không thể duyệt bài: " + getFriendlyError(err), "error");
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
    return "Bạn không có quyền thực hiện thao tác này (hãy chắc chắn bạn đã Publish bản firestore.rules mới).";
  }
  if (code === "auth/unauthorized-domain") {
    return "Tên miền hiện tại chưa được cấp phép trong Firebase Authentication (Authorized domains).";
  }
  if (code === "auth/operation-not-allowed") {
    return "Chức năng vào nhanh chưa được bật trong Firebase Console (Authentication → Sign-in method → Anonymous).";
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
