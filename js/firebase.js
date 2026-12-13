import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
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
  getDocs,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  arrayUnion,
  arrayRemove
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

import {
  firebaseConfig,
  ADMIN_EMAILS,
  DEFAULT_BOARD_SETTINGS,
  isFirebaseConfigured
} from "./config.js";

export const DEFAULT_BOARD_ID = "default";

let app = null;
let auth = null;
let db = null;
let googleProvider = null;

if (isFirebaseConfigured()) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: "select_account" });
}

/**
 * Kiểm tra trạng thái sẵn sàng của dịch vụ Firebase.
 */
export function isFirebaseReady() {
  return Boolean(app && auth && db);
}

/**
 * Kiểm tra người dùng hiện tại có phải Quản trị viên (Chủ bảng) hay không.
 */
export function isAdminUser(user) {
  if (!user || !user.email) return false;
  const email = user.email.trim().toLowerCase();
  return ADMIN_EMAILS.some((adminEmail) => adminEmail.trim().toLowerCase() === email);
}

/**
 * Đăng nhập nhanh bằng tài khoản Google.
 */
export async function loginWithGoogle() {
  if (!auth || !googleProvider) {
    throw new Error("Chưa cấu hình Firebase trong tệp js/config.js.");
  }
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

/**
 * Đăng xuất tài khoản hiện tại.
 */
export async function logoutUser() {
  if (!auth) return;
  await signOut(auth);
}

/**
 * Lắng nghe sự thay đổi trạng thái đăng nhập người dùng.
 */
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

/**
 * Lắng nghe danh sách tất cả các bảng thảo luận do Quản trị viên tạo.
 */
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

/**
 * Tạo một bảng thảo luận mới với mã đường dẫn thân thiện (slug) và lưu vào Firestore.
 */
export async function createBoard({ title, description, background }, user) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  if (!user) throw new Error("Bạn cần đăng nhập quản trị để tạo bảng.");

  const slug = generateBoardSlug(title);
  const boardRef = doc(db, "boards", slug);

  await setDoc(boardRef, {
    title: title.trim(),
    description: (description || "").trim(),
    background: background || "slate",
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  return slug;
}

/**
 * Xóa một bảng thảo luận cùng toàn bộ bài đăng và bình luận bên trong (không xóa bảng mặc định).
 */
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

/**
 * Lắng nghe thông tin bảng hiện tại (tiêu đề, mô tả, màu nền) theo thời gian thực.
 */
export function subscribeBoardSettings(boardId, callback, onError) {
  if (!db) {
    callback({ ...DEFAULT_BOARD_SETTINGS }, true);
    return () => {};
  }

  const settingsRef = getBoardDocRef(boardId);
  return onSnapshot(
    settingsRef,
    (snapshot) => {
      if (snapshot.exists()) {
        callback({ ...DEFAULT_BOARD_SETTINGS, ...snapshot.data() }, true);
      } else if (!boardId || boardId === DEFAULT_BOARD_ID) {
        callback({ ...DEFAULT_BOARD_SETTINGS }, true);
      } else {
        callback({
          title: "Không tìm thấy bảng thảo luận",
          description: "Đường dẫn bảng này không tồn tại hoặc đã bị quản trị viên xóa.",
          background: "slate"
        }, false);
      }
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Cập nhật thông tin bảng hiện tại (chỉ Quản trị viên).
 */
export async function saveBoardSettings(boardId, { title, description, background }) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const settingsRef = getBoardDocRef(boardId);
  await setDoc(
    settingsRef,
    {
      title: title.trim(),
      description: description.trim(),
      background: background || "slate",
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}

/* ==========================================================================
   Bài đăng và bình luận theo từng bảng
   ========================================================================== */

/**
 * Lắng nghe danh sách bài đăng của bảng hiện tại theo thời gian thực.
 */
export function subscribePosts(boardId, callback, onError) {
  if (!db) return () => {};
  const postsQuery = query(getPostsCollectionRef(boardId), orderBy("createdAt", "desc"));
  return onSnapshot(
    postsQuery,
    (snapshot) => {
      const posts = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data()
      }));
      callback(posts);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Tạo bài đăng mới trong bảng hiện tại.
 */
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
    authorUid: user.uid,
    authorName: user.displayName || user.email || "Thành viên",
    authorPhoto: user.photoURL || "",
    likedBy: [],
    createdAt: serverTimestamp()
  };

  return addDoc(getPostsCollectionRef(boardId), payload);
}

/**
 * Cập nhật nội dung bài đăng đã có.
 */
export async function updatePost(boardId, postId, updateData) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await updateDoc(getPostDocRef(boardId, postId), {
    title: updateData.title.trim(),
    content: (updateData.content || "").trim(),
    cardColor: updateData.cardColor || "#ffffff",
    fileUrl: updateData.fileUrl || "",
    fileName: updateData.fileName || "",
    fileType: updateData.fileType || "none"
  });
}

/**
 * Xóa bài đăng cùng toàn bộ bình luận con bên trong.
 */
export async function deletePost(boardId, postId) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const commentSnap = await getDocs(getCommentsCollectionRef(boardId, postId));
  await Promise.all(commentSnap.docs.map((c) => deleteDoc(c.ref)));
  await deleteDoc(getPostDocRef(boardId, postId));
}

/**
 * Thả tim hoặc bỏ thả tim cho bài đăng.
 */
export async function togglePostLike(boardId, postId, uid, isCurrentlyLiked) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await updateDoc(getPostDocRef(boardId, postId), {
    likedBy: isCurrentlyLiked ? arrayRemove(uid) : arrayUnion(uid)
  });
}

/**
 * Lắng nghe danh sách bình luận của một bài đăng theo thời gian thực.
 */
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

/**
 * Thêm bình luận mới vào bài đăng.
 */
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

/**
 * Xóa một bình luận trong bài đăng.
 */
export async function deleteComment(boardId, postId, commentId) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await deleteDoc(getCommentDocRef(boardId, postId, commentId));
}

/**
 * Tạo mã định danh URL gọn đẹp không dấu từ tiêu đề tiếng Việt kèm hậu tố ngẫu nhiên 4 ký tự.
 */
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
