import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInAnonymously,
  updateProfile,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  writeBatch,
  serverTimestamp,
  arrayUnion,
  arrayRemove
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

import {
  firebaseConfig,
  ADMIN_EMAILS,
  DEFAULT_BOARD_SETTINGS,
  isFirebaseConfigured
} from "./config.js?v=30";

export const DEFAULT_BOARD_ID = "default";

let app = null;
let auth = null;
let db = null;
let googleProvider = null;

if (isFirebaseConfigured()) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  setPersistence(auth, browserLocalPersistence).catch(() => {});
  db = getFirestore(app);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: "select_account" });
}

export function isFirebaseReady() {
  return Boolean(app && auth && db);
}

/**
 * Kiểm tra một email có thuộc danh sách Quản trị viên hay không.
 */
export function isAdminEmail(email) {
  if (!email) return false;
  const normalized = String(email).trim().toLowerCase();
  return ADMIN_EMAILS.some((adminEmail) => adminEmail.trim().toLowerCase() === normalized);
}

/**
 * Kiểm tra người dùng hiện tại có phải Quản trị viên (Chủ bảng) hay không.
 */
export function isAdminUser(user) {
  return Boolean(user && isAdminEmail(user.email));
}

export async function loginWithGoogle() {
  if (!auth || !googleProvider) {
    throw new Error("Chưa cấu hình Firebase trong tệp js/config.js.");
  }
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (err) {
    const code = err?.code || "";
    if (
      code === "auth/popup-blocked" ||
      code === "auth/operation-not-supported-in-this-environment"
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}


export async function loginAsGuest(displayName) {
  if (!auth) {
    throw new Error("Chưa cấu hình Firebase trong tệp js/config.js.");
  }
  const cleanName = String(displayName || "").trim();
  if (!cleanName) {
    throw new Error("Vui lòng nhập Tên hoặc Tên nhóm.");
  }
  const result = await signInAnonymously(auth);
  await updateProfile(result.user, { displayName: cleanName });
  return result.user;
}

export async function checkRedirectLoginResult() {
  if (!auth) return null;
  const result = await getRedirectResult(auth);
  return result?.user || null;
}

export async function logoutUser() {
  if (!auth) return;
  await signOut(auth);
}

export function subscribeAuth(callback) {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

/* ==========================================================================
   Định tuyến đường dẫn Firestore theo boardId (tương thích ngược bảng mặc định)
   ========================================================================== */
function getBoardDocRef(boardId) {
  if (!boardId || boardId === DEFAULT_BOARD_ID) {
    return doc(db, "settings", "board");
  }
  return doc(db, "boards", boardId);
}

function getPostsCollectionRef(boardId) {
  if (!boardId || boardId === DEFAULT_BOARD_ID) {
    return collection(db, "posts");
  }
  return collection(db, "boards", boardId, "posts");
}

function getPostDocRef(boardId, postId) {
  if (!boardId || boardId === DEFAULT_BOARD_ID) {
    return doc(db, "posts", postId);
  }
  return doc(db, "boards", boardId, "posts", postId);
}

function getCommentsCollectionRef(boardId, postId) {
  if (!boardId || boardId === DEFAULT_BOARD_ID) {
    return collection(db, "posts", postId, "comments");
  }
  return collection(db, "boards", boardId, "posts", postId, "comments");
}

function getCommentDocRef(boardId, postId, commentId) {
  if (!boardId || boardId === DEFAULT_BOARD_ID) {
    return doc(db, "posts", postId, "comments", commentId);
  }
  return doc(db, "boards", boardId, "posts", postId, "comments", commentId);
}

/* ==========================================================================
   Quản lý danh sách bảng thảo luận (Multi-Board)
   ========================================================================== */
export function subscribeBoardsList(callback, onError) {
  if (!db) {
    callback([]);
    return () => {};
  }
  const boardsQuery = query(collection(db, "boards"), orderBy("createdAt", "desc"));
  return onSnapshot(
    boardsQuery,
    (snapshot) => {
      const boards = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data()
      }));
      callback(boards);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function createBoard({
  title,
  description,
  background,
  visibilityMode,
  sections = [],
  requireApproval = false,
  isFrozen = false,
  aiEnabled = true,
  aiPrompt = "",
  aiAutoReview = true,
  aiAutoApprove = false,
  aiModerateComments = true
}, user) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  if (!user) throw new Error("Bạn cần đăng nhập quản trị để tạo bảng.");

  const slug = generateBoardSlug(title);
  const boardRef = doc(db, "boards", slug);

  await setDoc(boardRef, {
    title: title.trim(),
    description: (description || "").trim(),
    background: background || "slate",
    visibilityMode: visibilityMode === "private" ? "private" : "all",
    sections: Array.isArray(sections) ? sections : [],
    requireApproval: Boolean(requireApproval),
    isFrozen: Boolean(isFrozen),
    aiEnabled: aiEnabled !== false,
    aiPrompt: String(aiPrompt || "").trim().slice(0, 1200),
    aiAutoReview: aiAutoReview !== false,
    aiAutoApprove: Boolean(aiAutoApprove),
    aiModerateComments: aiModerateComments !== false,
    ownerUid: user.uid,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  return slug;
}

export async function deleteBoard(boardId) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  if (!boardId || boardId === DEFAULT_BOARD_ID) {
    throw new Error("Không thể xóa bảng mặc định.");
  }

  const postsSnap = await getDocs(getPostsCollectionRef(boardId));
  for (const postDoc of postsSnap.docs) {
    const commentsSnap = await getDocs(getCommentsCollectionRef(boardId, postDoc.id));
    await Promise.all(commentsSnap.docs.map((c) => deleteDoc(c.ref)));
    await deleteDoc(postDoc.ref);
  }

  await deleteDoc(doc(db, "boards", boardId));
}

export function subscribeBoardSettings(boardId, callback, onError) {
  if (!db) {
    callback({ ...DEFAULT_BOARD_SETTINGS, visibilityMode: "all" }, true);
    return () => {};
  }

  const settingsRef = getBoardDocRef(boardId);
  return onSnapshot(
    settingsRef,
    (snapshot) => {
      if (snapshot.exists()) {
        callback({ ...DEFAULT_BOARD_SETTINGS, visibilityMode: "all", ...snapshot.data() }, true);
      } else if (!boardId || boardId === DEFAULT_BOARD_ID) {
        callback({ ...DEFAULT_BOARD_SETTINGS, visibilityMode: "all" }, true);
      } else {
        callback({
          title: "Không tìm thấy bảng thảo luận",
          description: "Đường dẫn bảng này không tồn tại hoặc đã bị quản trị viên xóa.",
          background: "slate",
          visibilityMode: "all"
        }, false);
      }
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveBoardSettings(
  boardId,
  {
    title,
    description,
    background,
    visibilityMode,
    isFrozen = false,
    requireApproval = false,
    aiEnabled = true,
    aiPrompt = "",
    aiAutoReview = true,
    aiAutoApprove = false,
    aiModerateComments = true
  },
  user
) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const settingsRef = getBoardDocRef(boardId);
  const data = {
    title: title.trim(),
    description: description.trim(),
    background: background || "slate",
    visibilityMode: visibilityMode === "private" ? "private" : "all",
    isFrozen: Boolean(isFrozen),
    requireApproval: Boolean(requireApproval),
    aiEnabled: aiEnabled !== false,
    aiPrompt: String(aiPrompt || "").trim().slice(0, 1200),
    aiAutoReview: aiAutoReview !== false,
    aiAutoApprove: Boolean(aiAutoApprove),
    aiModerateComments: aiModerateComments !== false,
    updatedAt: serverTimestamp()
  };
  if (user?.uid) {
    data.ownerUid = user.uid;
  }
  await setDoc(settingsRef, data, { merge: true });
}

/* ==========================================================================
   Bài đăng, sắp xếp thứ tự kéo thả và bình luận theo từng bảng
   ========================================================================== */
export function subscribePosts(boardId, callback, onError) {
  if (!db) return () => {};
  const postsQuery = query(getPostsCollectionRef(boardId), orderBy("createdAt", "asc"));
  return onSnapshot(
    postsQuery,
    (snapshot) => {
      const posts = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data()
      }));

      // Sắp xếp ưu tiên theo thứ tự kéo thả (order tăng dần); bài tạo mới (chưa có order) mặc định đứng sau cùng (bên phải)
      posts.sort((a, b) => {
        const hasOrderA = typeof a.order === "number";
        const hasOrderB = typeof b.order === "number";
        if (hasOrderA && hasOrderB && a.order !== b.order) {
          return a.order - b.order;
        }
        if (hasOrderA && !hasOrderB) return -1;
        if (!hasOrderA && hasOrderB) return 1;
        const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now() + 60000;
        const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now() + 60000;
        return timeA - timeB;
      });

      callback(posts);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Lưu thứ tự mới của toàn bộ bài đăng sau khi quản trị viên kéo thả.
 */
export async function savePostsOrder(boardId, orderedItems) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const batch = writeBatch(db);
  orderedItems.forEach((item, index) => {
    const id = typeof item === "string" ? item : item.id;
    const updateFields = { order: index };
    if (typeof item === "object" && item.sectionId !== undefined) {
      updateFields.sectionId = item.sectionId;
    }
    batch.update(getPostDocRef(boardId, id), updateFields);
  });
  await batch.commit();
}

export async function saveBoardSections(boardId, sections) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await setDoc(
    getBoardDocRef(boardId),
    {
      sections: Array.isArray(sections) ? sections : [],
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}

export async function createPost(boardId, postData, user) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  if (!user) throw new Error("Bạn cần đăng nhập để đăng bài.");

  const payload = {
    title: postData.title.trim(),
    content: (postData.content || "").trim(),
    cardColor: postData.cardColor || "#ffffff",
    fileUrl: postData.fileUrl || "",
    fileName: postData.fileName || "",
    fileType: postData.fileType || "none",
    linkUrl: (postData.linkUrl || "").trim(),
    approvalStatus: postData.approvalStatus || "approved",
    sectionId: postData.sectionId || "",
    postType: postData.postType || "normal",
    poll: postData.poll || null,
    authorUid: user.uid,
    authorName: user.displayName || user.email || "Thành viên",
    authorEmail: (user.email || "").trim().toLowerCase(),
    authorIsAdmin: isAdminUser(user),
    authorPhoto: user.photoURL || "",
    likedBy: [],
    createdAt: serverTimestamp()
  };

  return addDoc(getPostsCollectionRef(boardId), payload);
}

export async function updatePost(boardId, postId, updateData) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await updateDoc(getPostDocRef(boardId, postId), {
    title: updateData.title.trim(),
    content: (updateData.content || "").trim(),
    cardColor: updateData.cardColor || "#ffffff",
    fileUrl: updateData.fileUrl || "",
    fileName: updateData.fileName || "",
    fileType: updateData.fileType || "none",
    linkUrl: (updateData.linkUrl || "").trim(),
    sectionId: updateData.sectionId || "",
    postType: updateData.postType || "normal",
    poll: updateData.poll || null
  });
}


export async function approvePost(boardId, postId) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await updateDoc(getPostDocRef(boardId, postId), {
    approvalStatus: "approved"
  });
}

export async function savePostAiReview(boardId, postId, { status, note = "", autoApprove = false }) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const updateFields = {
    aiReviewStatus: status === "pass" ? "pass" : "needs_revision",
    aiReviewNote: String(note || "").trim().slice(0, 300),
    aiReviewedAt: serverTimestamp()
  };
  if (autoApprove) {
    updateFields.approvalStatus = "approved";
  }
  await updateDoc(getPostDocRef(boardId, postId), updateFields);
}

export async function gradePost(boardId, postId, grade, gradeNote = "") {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await updateDoc(getPostDocRef(boardId, postId), {
    grade: grade === null || grade === "" ? null : Number(grade),
    gradeNote: (gradeNote || "").trim(),
    gradedAt: serverTimestamp()
  });
}

export async function deletePost(boardId, postId) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const commentSnap = await getDocs(getCommentsCollectionRef(boardId, postId));
  await Promise.all(commentSnap.docs.map((c) => deleteDoc(c.ref)));
  await deleteDoc(getPostDocRef(boardId, postId));
}

export async function togglePostLike(boardId, postId, uid, isCurrentlyLiked) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await updateDoc(getPostDocRef(boardId, postId), {
    likedBy: isCurrentlyLiked ? arrayRemove(uid) : arrayUnion(uid)
  });
}

export function subscribeComments(boardId, postId, callback, onError) {
  if (!db) return () => {};
  const commentsQuery = query(
    getCommentsCollectionRef(boardId, postId),
    orderBy("createdAt", "asc")
  );
  return onSnapshot(
    commentsQuery,
    (snapshot) => {
      const comments = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data()
      }));
      callback(comments);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function addComment(boardId, postId, text, user) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  if (!user) throw new Error("Bạn cần đăng nhập để bình luận.");

  return addDoc(getCommentsCollectionRef(boardId, postId), {
    text: text.trim(),
    authorUid: user.uid,
    authorName: user.displayName || user.email || "Thành viên",
    createdAt: serverTimestamp()
  });
}

export async function addAiComment(boardId, postId, text, user, aiStatus = "pass") {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  if (!user) throw new Error("Cần phiên đăng nhập để lưu nhận xét AI.");

  const safeText = String(text || "").trim().slice(0, 480);
  if (!safeText) return null;

  try {
    return await addDoc(getCommentsCollectionRef(boardId, postId), {
      text: safeText,
      authorUid: user.uid,
      authorName: "Trợ lý AI của Thầy Lội",
      isAi: true,
      aiStatus: aiStatus === "pass" ? "pass" : "needs_revision",
      createdAt: serverTimestamp()
    });
  } catch (err) {
    // Trên Safari/WebChannel khi gửi nhiều bình luận nhanh, Firestore có thể retry 1 bản ghi đã lưu xong và báo already-exists
    if (err?.code === "already-exists" || /already exists/i.test(String(err?.message || ""))) {
      return null;
    }
    throw err;
  }
}

export async function fetchBoardSnapshot(boardId) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const targetId = boardId || DEFAULT_BOARD_ID;

  const [boardSnap, postsSnap] = await Promise.all([
    getDoc(getBoardDocRef(targetId)),
    getDocs(getPostsCollectionRef(targetId))
  ]);

  const settings = boardSnap.exists()
    ? { ...DEFAULT_BOARD_SETTINGS, ...boardSnap.data() }
    : { ...DEFAULT_BOARD_SETTINGS };

  const posts = postsSnap.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .sort((a, b) => {
      const aOrder = typeof a.order === "number" ? a.order : Number.MAX_SAFE_INTEGER;
      const bOrder = typeof b.order === "number" ? b.order : Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
      const aTime = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
      const bTime = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
      return aTime - bTime;
    });

  return {
    boardId: targetId,
    title: settings.title || (targetId === DEFAULT_BOARD_ID ? "Bảng mặc định" : targetId),
    description: settings.description || "",
    aiPrompt: settings.aiPrompt || "",
    sections: Array.isArray(settings.sections) ? settings.sections : [],
    posts
  };
}

export async function deleteComment(boardId, postId, commentId) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await deleteDoc(getCommentDocRef(boardId, postId, commentId));
}

function generateBoardSlug(title) {
  const base = String(title || "bang")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36) || "bang";

  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base}-${suffix}`;
}

export async function updatePostPoll(boardId, postId, updatedPoll) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await updateDoc(getPostDocRef(boardId, postId), {
    poll: updatedPoll
  });
}
