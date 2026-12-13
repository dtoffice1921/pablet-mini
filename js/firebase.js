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

/**
 * Lắng nghe thông tin bảng (tiêu đề, mô tả, màu nền) theo thời gian thực.
 */
export function subscribeBoardSettings(callback, onError) {
  if (!db) {
    callback({ ...DEFAULT_BOARD_SETTINGS });
    return () => {};
  }

  const settingsRef = doc(db, "settings", "board");
  return onSnapshot(
    settingsRef,
    (snapshot) => {
      if (snapshot.exists()) {
        callback({ ...DEFAULT_BOARD_SETTINGS, ...snapshot.data() });
      } else {
        callback({ ...DEFAULT_BOARD_SETTINGS });
      }
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Cập nhật thông tin bảng (chỉ Quản trị viên).
 */
export async function saveBoardSettings({ title, description, background }) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const settingsRef = doc(db, "settings", "board");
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

/**
 * Lắng nghe danh sách bài đăng theo thời gian thực (mới nhất lên đầu).
 */
export function subscribePosts(callback, onError) {
  if (!db) return () => {};
  const postsQuery = query(collection(db, "posts"), orderBy("createdAt", "desc"));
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
 * Tạo bài đăng mới trên Cloud Firestore.
 */
export async function createPost(postData, user) {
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

  return addDoc(collection(db, "posts"), payload);
}

/**
 * Cập nhật nội dung bài đăng đã có.
 */
export async function updatePost(postId, updateData) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const postRef = doc(db, "posts", postId);
  await updateDoc(postRef, {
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
export async function deletePost(postId) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const commentsRef = collection(db, "posts", postId, "comments");
  const commentSnap = await getDocs(commentsRef);
  await Promise.all(commentSnap.docs.map((c) => deleteDoc(c.ref)));
  await deleteDoc(doc(db, "posts", postId));
}

/**
 * Thả tim hoặc bỏ thả tim cho bài đăng.
 */
export async function togglePostLike(postId, uid, isCurrentlyLiked) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  const postRef = doc(db, "posts", postId);
  await updateDoc(postRef, {
    likedBy: isCurrentlyLiked ? arrayRemove(uid) : arrayUnion(uid)
  });
}

/**
 * Lắng nghe danh sách bình luận của một bài đăng theo thời gian thực.
 */
export function subscribeComments(postId, callback, onError) {
  if (!db) return () => {};
  const commentsQuery = query(
    collection(db, "posts", postId, "comments"),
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
export async function addComment(postId, text, user) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  if (!user) throw new Error("Bạn cần đăng nhập để bình luận.");

  return addDoc(collection(db, "posts", postId, "comments"), {
    text: text.trim(),
    authorUid: user.uid,
    authorName: user.displayName || user.email || "Thành viên",
    createdAt: serverTimestamp()
  });
}

/**
 * Xóa một bình luận trong bài đăng.
 */
export async function deleteComment(postId, commentId) {
  if (!db) throw new Error("Chưa cấu hình Firebase.");
  await deleteDoc(doc(db, "posts", postId, "comments", commentId));
}
