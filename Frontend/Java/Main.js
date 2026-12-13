const API_URL = location.hostname === "localhost" || location.hostname === "127.0.0.1"
    ? "http://localhost:3000"
    : "https://hehe-art.vercel.app";

const LIMIT = 12;

const gallery = document.getElementById("artGallery");
const searchInput = document.querySelector(".search-bar");

let nextCursor = null;
let hasMore = true;
let isLoading = false;
let searchKeyword = "";
let searchTimer = null;
let activeController = null;
let requestId = 0;

let galleryColumns = [];
let allCards = [];

// Khu vực thông báo tải
const loader = document.createElement("div");
loader.textContent = "Đang tải tranh...";
loader.className = "gallery-loader";
loader.style.cssText = "text-align:center;padding:16px;box-sizing:border-box;";

if (gallery) {
    // Đặt ngay sau .container (không đặt bên trong) vì .container là flex hàng ngang:
    // nếu nằm bên trong, loader sẽ nằm bên phải gallery và luôn hiện trên màn hình.
    gallery.parentElement.insertAdjacentElement("afterend", loader);
}

// Xác định số cột theo màn hình
function getColumnCount() {
    if (window.innerWidth <= 650) return 2;   // điện thoại
    if (window.innerWidth <= 1024) return 3;  // máy tính bảng
    return 4;
}

// Tạo các cột gallery
function createGalleryColumns() {
    if (!gallery) return;

    gallery.replaceChildren();
    galleryColumns = [];

    const columnCount = getColumnCount();

    for (let i = 0; i < columnCount; i++) {
        const column = document.createElement("div");
        column.className = "art-column";

        gallery.appendChild(column);
        galleryColumns.push(column);
    }
}

// Tạo lại cột khi kích thước màn hình thay đổi
function updateGalleryColumns() {
    if (!gallery || galleryColumns.length === getColumnCount()) return;

    createGalleryColumns();

    allCards.forEach((card, index) => {
        const columnIndex = index % galleryColumns.length;
        galleryColumns[columnIndex].appendChild(card);
    });
}

// Tạo thẻ tranh
function createArtCard(post) {
    const card = document.createElement("article");
    card.className = "art-card"
    card.postData = post;;

    const img = document.createElement("img");
    img.src = post.imageUrl;
    img.alt = "Tranh";
    img.loading = "lazy";
    img.decoding = "async";

    img.onerror = () => {
        console.error("Không tải được ảnh:", post.imageUrl);
    };

    const author = document.createElement("p");
    author.className = "art-author";

    const username = typeof post.author === "object"
        ? post.author?.username
        : post.author;

    author.textContent = "@" + (username || post.username || "unknown");

    const caption = document.createElement("p");
    caption.className = "art-caption";
    caption.textContent = post.caption || "";

    card.append(img, author, caption);

    return card;
}

// Sau khi tải xong một trang, kiểm tra lại xem cuối trang có còn gần màn hình không.
// IntersectionObserver chỉ báo khi trạng thái thay đổi, nên nếu cuối trang vẫn nằm
// trong vùng quan sát (hay gặp trên điện thoại vì tranh nhỏ) thì sẽ không tải tiếp.
function recheckLoader(images, currentId) {
    const waits = images.map(img => {
        if (!img || img.complete) return Promise.resolve();

        return new Promise(resolve => {
            img.addEventListener("load", resolve, { once: true });
            img.addEventListener("error", resolve, { once: true });
        });
    });

    // Chờ ảnh có chiều cao thật, tối đa 4 giây
    Promise.race([
        Promise.all(waits),
        new Promise(resolve => setTimeout(resolve, 4000))
    ]).then(() => {
        if (currentId !== requestId || !hasMore) return;

        // observe lại sẽ gọi callback ngay với trạng thái hiện tại
        observer.unobserve(loader);
        observer.observe(loader);
    });
}

// Tải tranh theo từng trang
async function loadGallery() {
    if (!gallery || isLoading || !hasMore) return;

    isLoading = true;
    loader.textContent = "Đang tải tranh...";

    const currentId = ++requestId;
    const controller = new AbortController();
    activeController = controller;

    try {
        let url = `${API_URL}/api/posts?limit=${LIMIT}`;

        if (nextCursor) {
            url += `&cursor=${encodeURIComponent(nextCursor)}`;
        }

        if (searchKeyword) {
            url += `&q=${encodeURIComponent(searchKeyword)}`;
        }

        // Gửi token (nếu có) để server trả về trạng thái Like của người đang xem
        const headers = {};
        const token = localStorage.getItem("token");

        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }

        const res = await fetch(url, {
            signal: controller.signal,
            headers
        });

        if (!res.ok) {
            throw new Error("HTTP " + res.status);
        }

        const data = await res.json();

        // Bỏ qua request cũ
        if (currentId !== requestId) return;

        if (!data || !Array.isArray(data.posts)) {
            throw new Error("API không trả về dữ liệu phân trang hợp lệ");
        }

        console.log("Từ khóa:", searchKeyword);
        console.log("Số bài tải được:", data.posts.length);
        console.log("Còn bài viết không:", data.hasMore);
        console.log("Cursor tiếp theo:", data.nextCursor);

        // Đưa từng tranh vào cột riêng
        const newImages = [];

        data.posts.forEach(post => {
            const card = createArtCard(post);
            newImages.push(card.querySelector("img"));

            const columnIndex = allCards.length % galleryColumns.length;
            galleryColumns[columnIndex].appendChild(card);

            allCards.push(card);
        });

        nextCursor = data.nextCursor;
        hasMore = data.hasMore === true;

        if (!hasMore) {
            loader.style.display = "none";
            observer.disconnect();
        } else {
            loader.style.display = "block";
            loader.textContent = "";
            recheckLoader(newImages, currentId);
}

    } catch (err) {
        if (err.name === "AbortError") return;

        if (currentId === requestId) {
            console.error("Không tải được Gallery:", err);

            loader.textContent = "Không tải được tranh. Nhấn để thử lại.";
            loader.style.cursor = "pointer";

            loader.onclick = () => {
                loader.onclick = null;
                loadGallery();
            };
        }

    } finally {
        if (currentId === requestId) {
            isLoading = false;
            activeController = null;
        }
    }
}

// INFINITE SCROLL
const observer = new IntersectionObserver(entries => {
    if (entries[0].isIntersecting && hasMore && !isLoading) {
        loadGallery();
    }
}, {
    root: null,
    rootMargin: "300px",
    threshold: 0
});

// TÌM KIẾM
if (searchInput && gallery) {
    searchInput.addEventListener("input", function() {
        clearTimeout(searchTimer);

        searchTimer = setTimeout(() => {
            searchKeyword = searchInput.value.trim();

            // Hủy request cũ
            activeController?.abort();
            requestId++;
            activeController = null;
            isLoading = false;

            // Reset phân trang
            nextCursor = null;
            hasMore = true;

            // Xóa tranh cũ và tạo lại cột
            allCards = [];
            createGalleryColumns();

            // Hiện lại loader
            loader.style.display = "block";
            loader.textContent = searchKeyword
                ? "Đang tìm tranh..."
                : "Đang tải tranh...";

            loader.onclick = null;
            loader.style.cursor = "default";

            // Kích hoạt lại infinite scroll
            observer.observe(loader);

            loadGallery();

        }, 300);
    });
}

// LIGHTBOX
const lightbox = document.getElementById("artLightbox");
const lightboxImage = document.getElementById("lightboxImage");
const lightboxAuthor = document.getElementById("lightboxAuthor");
const closeLightbox = document.getElementById("closeLightbox");

if (gallery && lightbox && lightboxImage && lightboxAuthor && closeLightbox) {
    gallery.addEventListener("click", function(e) {
        const img = e.target.closest(".art-card img");
        if (!img) return;

        const card = img.closest(".art-card");
        const author = card?.querySelector(".art-author");

        
        const post = img.closest(".art-card")?.postData;

        lightboxImage.src = img.src;
        lightboxImage.alt = img.alt || "Tranh phóng to";

        lightboxAuthor.textContent = post?.author?.displayName
            || post?.author?.username
            || author?.textContent
            || "Người dùng";

        document.getElementById("lightboxUsername").textContent =
            post?.author?.username
                ? "@" + post.author.username
                : "";

        document.getElementById("lightboxCaption").textContent =
            post?.caption || "";

        const lightboxAvatar = document.getElementById("lightboxAvatar");

        if (post?.author?.avatarUrl) {
            lightboxAvatar.src = post.author.avatarUrl;
        } else {
            // Ảnh trong suốt 1x1: chỉ hiện vòng tròn nền xám, không hiện icon ảnh vỡ
            lightboxAvatar.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
        }

        lightbox.classList.add("active");

        // Thông báo cho module Like/Comment (Interaction.js)
        document.dispatchEvent(new CustomEvent("lightbox:open", {
            detail: { post, card }
        }));

    });

    function closeArtLightbox() {
        lightbox.classList.remove("active");
        lightboxImage.src = "";

        document.dispatchEvent(new CustomEvent("lightbox:close"));
    }

    closeLightbox.addEventListener("click", closeArtLightbox);

    lightbox.addEventListener("click", function(e) {
        if (e.target === lightbox) {
            closeArtLightbox();
        }
    });

    document.addEventListener("keydown", function(e) {
        if (e.key === "Escape") {
            closeArtLightbox();
        }
    });
}

// Khi đổi kích thước màn hình
window.addEventListener("resize", updateGalleryColumns);

// CHẾ ĐỘ KIỂM TRA: thêm ?debug=1 vào địa chỉ trang để xem chiều rộng màn hình và số cột
if (new URLSearchParams(location.search).get("debug") === "1") {
    const badge = document.createElement("div");
    badge.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:99999;"
        + "background:rgba(0,0,0,0.8);color:#fff;font:12px/1.4 monospace;"
        + "padding:6px 8px;border-radius:6px;pointer-events:none;";

    const updateBadge = () => {
        badge.textContent = `Main.js v4 | rộng ${window.innerWidth}px | cột ${document.querySelectorAll(".art-column").length} | dpr ${window.devicePixelRatio}`;
    };

    updateBadge();
    setTimeout(updateBadge, 300);
    window.addEventListener("resize", () => setTimeout(updateBadge, 100));
    document.body.appendChild(badge);
}

// BẮT ĐẦU
if (gallery) {
    createGalleryColumns();
    observer.observe(loader);
    loadGallery();
}