// HEHE ART - Module 1: Post Interaction (Like + Comment trong Lightbox)
// Lắng nghe sự kiện "lightbox:open" và "lightbox:close" do Main.js phát ra.
// Nội dung người dùng chỉ được đưa vào trang bằng textContent, không dùng innerHTML.
(() => {
    "use strict";

    const API = typeof API_URL !== "undefined" ? API_URL : "https://hehe-art.vercel.app";
    const LOGIN_URL = "./Frontend/Html/Web.html";
    const COMMENT_PAGE_SIZE = 20;
    const COMMENT_MAX_LENGTH = 1000;
    const REQUEST_TIMEOUT_MS = 10000;

    const $ = (id) => document.getElementById(id);

    const els = {
        likeBtn: $("lightboxLikeBtn"),
        likeIcon: document.querySelector("#lightboxLikeBtn .like-icon"),
        likeCount: $("lightboxLikeCount"),
        actionStatus: $("lightboxActionStatus"),
        commentsBox: $("lightboxComments"),
        commentTotal: $("lightboxCommentTotal"),
        form: $("lightboxCommentForm"),
        input: $("lightboxCommentInput"),
        submit: $("lightboxCommentSubmit"),
        commentStatus: $("lightboxCommentStatus"),
        counter: $("lightboxCommentCounter")
    };

    // Thiếu phần tử thì không làm gì, tránh lỗi runtime ở các trang khác
    if (!els.likeBtn || !els.commentsBox || !els.form || !els.input) return;

    const state = {
        post: null,
        postId: null,
        comments: [],
        total: null,
        nextCursor: null,
        hasMore: false,
        loadStatus: "idle", // idle | loading | error | done
        loadError: "",
        loadingMore: false,
        controller: null,
        submitting: false
    };

    // ---------- Tiện ích ----------

    function getToken() {
        try {
            return localStorage.getItem("token");
        } catch {
            return null;
        }
    }

    async function request(method, path, { body, signal } = {}) {
        const headers = {};
        const token = getToken();

        if (token) headers.Authorization = "Bearer " + token;
        if (body !== undefined) headers["Content-Type"] = "application/json";

        const signals = [signal];
        if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) {
            signals.push(AbortSignal.timeout(REQUEST_TIMEOUT_MS));
        }
        const activeSignals = signals.filter(Boolean);
        const finalSignal = activeSignals.length > 1 && AbortSignal.any
            ? AbortSignal.any(activeSignals)
            : activeSignals[0];

        let res;

        try {
            res = await fetch(API + path, {
                method,
                headers,
                body: body !== undefined ? JSON.stringify(body) : undefined,
                signal: finalSignal
            });
        } catch (error) {
            if (error.name === "AbortError") throw error;

            const networkError = new Error("Mất kết nối mạng. Vui lòng kiểm tra kết nối và thử lại.");
            networkError.network = true;
            throw networkError;
        }

        let data = null;

        try {
            data = await res.json();
        } catch {
            data = null;
        }

        if (!res.ok) {
            const error = new Error(data?.message || "Có lỗi xảy ra. Vui lòng thử lại.");
            error.status = res.status;
            error.auth = res.status === 401 || res.status === 403;
            if (error.auth) {
                error.message = "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
            }
            throw error;
        }

        return data;
    }

    // Hiển thị thông báo (kind: error | success | info)
    function setStatus(el, message, kind, withLoginLink) {
        if (!el) return;

        clearTimeout(el._timer);
        el.replaceChildren();
        el.className = "interaction-status";

        if (!message) {
            el.hidden = true;
            return;
        }

        el.hidden = false;
        if (kind) el.classList.add("is-" + kind);
        el.append(document.createTextNode(message));

        if (withLoginLink) {
            const link = document.createElement("a");
            link.href = LOGIN_URL;
            link.textContent = "Đăng nhập";
            el.append(" ", link);
        }

        if (kind === "success") {
            el._timer = setTimeout(() => setStatus(el, ""), 2500);
        }
    }

    function formatTime(value) {
        const date = new Date(value);
        if (isNaN(date.getTime())) return "";

        const seconds = Math.floor((Date.now() - date.getTime()) / 1000);

        if (seconds < 60) return "Vừa xong";
        if (seconds < 3600) return Math.floor(seconds / 60) + " phút trước";
        if (seconds < 86400) return Math.floor(seconds / 3600) + " giờ trước";
        if (seconds < 7 * 86400) return Math.floor(seconds / 86400) + " ngày trước";

        return date.toLocaleDateString("vi-VN");
    }

    function authorName(author) {
        return author?.displayName || author?.username || "Người dùng đã xóa";
    }

    function makeAvatar(author) {
        const wrap = document.createElement("div");
        wrap.className = "comment-avatar";

        const showLetter = () => {
            wrap.replaceChildren();
            wrap.textContent = authorName(author).charAt(0).toUpperCase();
        };

        if (author?.avatarUrl) {
            const img = document.createElement("img");
            img.alt = "";
            img.loading = "lazy";
            img.decoding = "async";
            img.onerror = showLetter;
            img.src = author.avatarUrl;
            wrap.append(img);
        } else {
            showLetter();
        }

        return wrap;
    }

    // ---------- LIKE ----------

    function renderLike() {
        const post = state.post;
        if (!post) return;

        const liked = post.likedByMe === true;

        els.likeBtn.classList.toggle("active", liked);
        els.likeBtn.setAttribute("aria-pressed", String(liked));
        els.likeBtn.setAttribute("aria-label", liked ? "Bỏ thích" : "Thích");
        if (els.likeIcon) els.likeIcon.textContent = liked ? "♥" : "♡";
        els.likeCount.textContent = String(post.likeCount || 0);
    }

    function handleLikeError(post, error) {
        // Quay về trạng thái server xác nhận lần cuối
        const base = post._likeServer;
        post.likedByMe = base.liked;
        post.likeCount = base.count;

        if (state.post === post) {
            renderLike();
            setStatus(els.actionStatus, error.message, "error", error.auth);
        }
    }

    // Mỗi bài chỉ có 1 request Like chạy tại một thời điểm.
    // Nếu người dùng bấm nhiều lần, trạng thái cuối cùng mới được gửi.
    async function syncLike(post) {
        if (post._likeSyncing) return;
        post._likeSyncing = true;

        try {
            while (post.likedByMe !== post._likeServer.liked) {
                const target = post.likedByMe;
                let data;

                try {
                    data = await request(target ? "PUT" : "DELETE", `/api/posts/${post._id}/like`);
                } catch (error) {
                    handleLikeError(post, error);
                    return;
                }

                post._likeServer = { liked: data.liked === true, count: Number(data.likeCount) || 0 };

                // Nếu người dùng đã bấm tiếp trong lúc chờ, giữ phần chênh lệch đang chờ gửi
                const pending = post.likedByMe === post._likeServer.liked
                    ? 0
                    : (post.likedByMe ? 1 : -1);

                post.likeCount = Math.max(0, post._likeServer.count + pending);

                if (state.post === post) renderLike();
            }
        } finally {
            post._likeSyncing = false;
        }
    }

    function onLikeClick() {
        const post = state.post;
        if (!post) return;

        if (!getToken()) {
            setStatus(els.actionStatus, "Đăng nhập để thích tác phẩm.", "info", true);
            return;
        }

        setStatus(els.actionStatus, "");

        if (!post._likeServer) {
            post._likeServer = {
                liked: post.likedByMe === true,
                count: Number(post.likeCount) || 0
            };
        }

        post.likedByMe = !post.likedByMe;
        post.likeCount = Math.max(0, (Number(post.likeCount) || 0) + (post.likedByMe ? 1 : -1));
        renderLike();

        syncLike(post);
    }

    // ---------- COMMENT: hiển thị ----------

    function stateBox(text, className) {
        const box = document.createElement("div");
        box.className = "comments-state " + (className || "");
        box.textContent = text;
        return box;
    }

    function makeCommentItem(comment) {
        const item = document.createElement("div");
        item.className = "comment-item";
        item.dataset.commentId = comment._id;

        const body = document.createElement("div");
        body.className = "comment-body";

        const head = document.createElement("div");
        head.className = "comment-head";

        const name = document.createElement("span");
        name.className = "comment-name";
        name.textContent = authorName(comment.author);

        const time = document.createElement("time");
        time.className = "comment-time";
        time.dateTime = comment.createdAt;
        time.textContent = formatTime(comment.createdAt);
        time.title = new Date(comment.createdAt).toLocaleString("vi-VN");

        head.append(name, time);

        if (comment.canDelete) {
            const del = document.createElement("button");
            del.type = "button";
            del.className = "comment-delete";
            del.textContent = "Xóa";
            del.dataset.action = "delete";
            head.append(del);
        }

        const text = document.createElement("div");
        text.className = "comment-text";
        text.textContent = comment.content;

        body.append(head, text);
        item.append(makeAvatar(comment.author), body);

        return item;
    }

    function renderComments() {
        const box = els.commentsBox;
        box.replaceChildren();

        if (els.commentTotal) {
            els.commentTotal.textContent = state.total !== null ? "(" + state.total + ")" : "";
        }

        if (state.loadStatus === "loading" && state.comments.length === 0) {
            box.append(stateBox("Đang tải bình luận..."));
            return;
        }

        if (state.loadStatus === "error" && state.comments.length === 0) {
            const wrap = stateBox(state.loadError + " ", "is-error");
            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "comments-retry";
            retry.dataset.action = "retry";
            retry.textContent = "Thử lại";
            wrap.append(retry);
            box.append(wrap);
            return;
        }

        if (state.comments.length === 0) {
            const empty = document.createElement("div");
            empty.className = "comments-empty";
            empty.textContent = "Chưa có bình luận nào. Hãy là người đầu tiên.";
            box.append(empty);
            return;
        }

        const fragment = document.createDocumentFragment();
        state.comments.forEach((comment) => fragment.append(makeCommentItem(comment)));
        box.append(fragment);

        if (state.hasMore) {
            const more = document.createElement("button");
            more.type = "button";
            more.className = "comments-more";
            more.dataset.action = "more";
            more.disabled = state.loadingMore;
            more.textContent = state.loadingMore ? "Đang tải..." : "Tải thêm bình luận";
            box.append(more);
        }
    }

    // ---------- COMMENT: tải dữ liệu ----------

    async function loadComments(more) {
        const postId = state.postId;
        if (!postId) return;

        if (more) {
            if (state.loadingMore || !state.hasMore) return;
            state.loadingMore = true;
        } else {
            state.loadStatus = "loading";
            state.comments = [];
            state.total = null;
            state.nextCursor = null;
            state.hasMore = false;
        }

        renderComments();

        state.controller?.abort();
        const controller = new AbortController();
        state.controller = controller;

        try {
            let path = `/api/posts/${postId}/comments?limit=${COMMENT_PAGE_SIZE}`;
            if (more && state.nextCursor) path += "&cursor=" + encodeURIComponent(state.nextCursor);

            const data = await request("GET", path, { signal: controller.signal });

            if (state.postId !== postId) return;

            if (!data || !Array.isArray(data.comments)) {
                throw new Error("Dữ liệu bình luận không hợp lệ.");
            }

            const known = new Set(state.comments.map((c) => c._id));
            data.comments.forEach((c) => {
                if (!known.has(c._id)) state.comments.push(c);
            });

            if (typeof data.total === "number") state.total = data.total;
            state.nextCursor = data.nextCursor || null;
            state.hasMore = data.hasMore === true;
            state.loadStatus = "done";
            setStatus(els.commentStatus, "");
        } catch (error) {
            if (error.name === "AbortError" || state.postId !== postId) return;

            if (more) {
                setStatus(els.commentStatus, error.message, "error");
            } else {
                state.loadStatus = "error";
                state.loadError = error.message;
            }
        } finally {
            if (state.postId === postId) {
                state.loadingMore = false;
                renderComments();
            }
        }
    }

    // ---------- COMMENT: gửi ----------

    function updateCounter() {
        if (els.counter) els.counter.textContent = els.input.value.length + "/" + COMMENT_MAX_LENGTH;
    }

    function applyAuthState() {
        const loggedIn = Boolean(getToken());

        els.input.disabled = !loggedIn || state.submitting;
        els.submit.disabled = !loggedIn || state.submitting;
        els.input.placeholder = loggedIn ? "Viết bình luận..." : "Đăng nhập để bình luận";

        if (!loggedIn) {
            setStatus(els.commentStatus, "Bạn cần đăng nhập để bình luận.", "info", true);
        }
    }

    async function onSubmit(event) {
        event.preventDefault();

        if (state.submitting || !state.postId) return;

        if (!getToken()) {
            applyAuthState();
            return;
        }

        const content = els.input.value.trim();

        if (!content) {
            setStatus(els.commentStatus, "Hãy nhập nội dung bình luận.", "error");
            return;
        }

        if (content.length > COMMENT_MAX_LENGTH) {
            setStatus(els.commentStatus, `Bình luận tối đa ${COMMENT_MAX_LENGTH} ký tự.`, "error");
            return;
        }

        const postId = state.postId;
        state.submitting = true;
        els.input.disabled = true;
        els.submit.disabled = true;
        els.submit.textContent = "Đang gửi...";
        setStatus(els.commentStatus, "");

        try {
            const data = await request("POST", `/api/posts/${postId}/comments`, { body: { content } });

            if (state.postId === postId && data?.comment) {
                state.comments.unshift(data.comment);
                if (state.total !== null) state.total += 1;
                state.loadStatus = "done";
                els.input.value = "";
                updateCounter();
                renderComments();
                els.commentsBox.scrollTop = 0;
                els.commentsBox.scrollIntoView({ block: "nearest" });
                setStatus(els.commentStatus, "Đã gửi bình luận.", "success");
            }
        } catch (error) {
            if (state.postId === postId) {
                setStatus(els.commentStatus, error.message, "error", error.auth);
            }
        } finally {
            state.submitting = false;
            els.submit.textContent = "Gửi";
            applyAuthStatePreservingStatus();
        }
    }

    // Cập nhật nút/ô nhập sau khi gửi mà không ghi đè thông báo vừa hiện
    function applyAuthStatePreservingStatus() {
        const loggedIn = Boolean(getToken());
        els.input.disabled = !loggedIn;
        els.submit.disabled = !loggedIn;
        els.input.placeholder = loggedIn ? "Viết bình luận..." : "Đăng nhập để bình luận";
    }

    // ---------- COMMENT: xóa ----------

    async function deleteComment(item, button) {
        const commentId = item.dataset.commentId;
        const postId = state.postId;
        if (!commentId || !postId) return;

        button.disabled = true;
        button.textContent = "Đang xóa...";

        const removeLocally = () => {
            const before = state.comments.length;
            state.comments = state.comments.filter((c) => c._id !== commentId);
            if (state.total !== null && state.comments.length < before) {
                state.total = Math.max(0, state.total - 1);
            }
        };

        try {
            await request("DELETE", `/api/posts/${postId}/comments/${commentId}`);

            if (state.postId !== postId) return;
            removeLocally();
            renderComments();
            setStatus(els.commentStatus, "Đã xóa bình luận.", "success");
        } catch (error) {
            if (state.postId !== postId) return;

            if (error.status === 404) {
                // Bình luận đã bị xóa ở nơi khác
                removeLocally();
                renderComments();
                return;
            }

            button.disabled = false;
            button.classList.remove("confirm");
            button.textContent = "Xóa";
            setStatus(els.commentStatus, error.message, "error", error.auth);
        }
    }

    function onCommentsClick(event) {
        const button = event.target.closest("button[data-action]");
        if (!button) return;

        const action = button.dataset.action;

        if (action === "retry") {
            loadComments(false);
        } else if (action === "more") {
            loadComments(true);
        } else if (action === "delete") {
            const item = button.closest(".comment-item");
            if (!item) return;

            // Bấm lần 1 để xác nhận, lần 2 để xóa
            if (!button.classList.contains("confirm")) {
                button.classList.add("confirm");
                button.textContent = "Xác nhận xóa";
                clearTimeout(button._timer);
                button._timer = setTimeout(() => {
                    if (button.isConnected && !button.disabled) {
                        button.classList.remove("confirm");
                        button.textContent = "Xóa";
                    }
                }, 4000);
                return;
            }

            clearTimeout(button._timer);
            deleteComment(item, button);
        }
    }

    // ---------- Mở / đóng Lightbox ----------

    function resetUi() {
        state.controller?.abort();
        state.controller = null;
        state.comments = [];
        state.total = null;
        state.nextCursor = null;
        state.hasMore = false;
        state.loadStatus = "idle";
        state.loadingMore = false;

        els.commentsBox.replaceChildren();
        if (els.commentTotal) els.commentTotal.textContent = "";

        els.input.value = "";
        updateCounter();
        setStatus(els.actionStatus, "");
        setStatus(els.commentStatus, "");
    }

    function onOpen(event) {
        const post = event.detail?.post;
        if (!post || typeof post._id !== "string") return;

        resetUi();

        post.likeCount = Number(post.likeCount) || 0;
        post.likedByMe = post.likedByMe === true;

        state.post = post;
        state.postId = post._id;

        renderLike();
        applyAuthState();
        loadComments(false);
    }

    function onClose() {
        resetUi();
        state.post = null;
        state.postId = null;
    }

    // ---------- Gắn sự kiện ----------

    els.likeBtn.addEventListener("click", onLikeClick);
    els.form.addEventListener("submit", onSubmit);
    els.commentsBox.addEventListener("click", onCommentsClick);
    els.input.addEventListener("input", updateCounter);

    // Ctrl/Cmd + Enter để gửi nhanh
    els.input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
            event.preventDefault();
            els.form.requestSubmit();
        }
    });

    document.addEventListener("lightbox:open", onOpen);
    document.addEventListener("lightbox:close", onClose);

    updateCounter();
})();
