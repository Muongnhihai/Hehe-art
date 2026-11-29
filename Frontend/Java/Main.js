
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

// Khu vực thông báo tải
const loader = document.createElement("div");
loader.textContent = "Đang tải tranh...";
loader.style.cssText = "text-align:center;padding:16px;grid-column:1/-1;";

if (gallery) {
    gallery.insertAdjacentElement("afterend", loader);
}

// Tạo thẻ tranh
function createArtCard(post) {
    const card = document.createElement("article");
    card.className = "art-card";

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

        // Thêm cursor nếu đang tải trang tiếp theo
        if (nextCursor) {
            url += `&cursor=${encodeURIComponent(nextCursor)}`;
        }

        // Thêm từ khóa tìm kiếm
        if (searchKeyword) {
            url += `&q=${encodeURIComponent(searchKeyword)}`;
        }

        const res = await fetch(url, {
            signal: controller.signal
        });

        if (!res.ok) {
            throw new Error("HTTP " + res.status);
        }

        const data = await res.json();

        // Bỏ qua kết quả của request cũ
        if (currentId !== requestId) return;

        if (!data || !Array.isArray(data.posts)) {
            throw new Error("API không trả về dữ liệu phân trang hợp lệ");
        }

        console.log("Từ khóa:", searchKeyword);
        console.log("Số bài tải được:", data.posts.length);
        console.log("Còn bài viết không:", data.hasMore);
        console.log("Cursor tiếp theo:", data.nextCursor);

        const fragment = document.createDocumentFragment();

        data.posts.forEach(post => {
            fragment.appendChild(createArtCard(post));
        });

        gallery.appendChild(fragment);

        nextCursor = data.nextCursor;
        hasMore = data.hasMore === true;

        if (!hasMore) {
            if (gallery.children.length === 0) {
                loader.textContent = searchKeyword
                    ? "Không tìm thấy tranh phù hợp!"
                    : "Chưa có tranh nào được đăng!";
            } else {
                loader.textContent = searchKeyword
                    ? "Đã hiển thị hết kết quả!"
                    : "Bạn đã xem hết tranh rồi!";
            }

            observer.disconnect();
        } else {
            loader.textContent = "";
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

            // Xóa tranh cũ
            gallery.replaceChildren();

            // Hiện lại loader
            loader.style.display = "block";
            loader.textContent = searchKeyword
                ? "Đang tìm tranh..."
                : "Đang tải tranh...";

            loader.onclick = null;
            loader.style.cursor = "default";

            // Kích hoạt lại infinite scroll
            observer.observe(loader);

            // Tải kết quả mới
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

        lightboxImage.src = img.src;
        lightboxImage.alt = img.alt || "Tranh phóng to";
        lightboxAuthor.textContent = author?.textContent || "";

        lightbox.classList.add("active");
    });

    function closeArtLightbox() {
        lightbox.classList.remove("active");
        lightboxImage.src = "";
    }

    closeLightbox.addEventListener("click", closeArtLightbox);

    lightbox.addEventListener("click", function(e) {
        if (e.target === lightbox) closeArtLightbox();
    });

    document.addEventListener("keydown", function(e) {
        if (e.key === "Escape") closeArtLightbox();
    });
}

// BẮT ĐẦU
if (gallery) {
    observer.observe(loader);
    loadGallery();
}
