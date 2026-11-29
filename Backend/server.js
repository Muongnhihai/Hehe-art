
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const bcrypt = require("bcryptjs");
require("dotenv").config();

const cloudinary = require("./cloudinary");
const User = require("./models/User");
const Post = require("./models/Post");

const app = express();

const allowedOrigins = [
    "https://hehe-art.vercel.app",
    "https://heheart.vercel.app",
    "https://myheheart.vercel.app",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "https://muongnhihai-hehe-rl2tmuygg-mg29.vercel.app"
];

app.use(cors({
    origin: function (origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        return callback(new Error("Origin không được phép: " + origin));
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));

app.use(express.json());
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
            return cb(new Error("Chỉ chấp nhận ảnh JPG, PNG hoặc WebP"));
        }
        cb(null, true);
    }
});

function uploadToCloudinary(buffer) {
    return new Promise((resolve, reject) => {
        cloudinary.uploader.upload_stream(
            { folder: "hehe-art", resource_type: "image" },
            (error, result) => {
                if (error) return reject(error);
                resolve(result);
            }
        ).end(buffer);
    });
}

// Kết nối MongoDB
let dbConnectionPromise;

async function connectDB() {
    if (mongoose.connection.readyState === 1) return;

    if (!process.env.MONGO_URI) {
        throw new Error("Thiếu biến môi trường MONGO_URI");
    }

    if (!dbConnectionPromise) {
        dbConnectionPromise = mongoose.connect(process.env.MONGO_URI, {
            serverSelectionTimeoutMS: 10000
        }).catch(error => {
            dbConnectionPromise = null;
            throw error;
        });
    }

    await dbConnectionPromise;
    console.log("✅ Đã kết nối MongoDB!");
}
app.get("/", (req, res) => {
    res.send("HEHE ART BACKEND - MULTI USER");
});

// Đăng ký
app.use("/api", async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (error) {
        console.error("❌ Lỗi kết nối MongoDB:", error);
        res.status(503).json({
            message: "Không thể kết nối Database",
            error: error.message
        });
    }
});
app.post("/api/register", async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({
                message: "Vui lòng nhập đầy đủ thông tin!"
            });
        }

        const existingUser = await User.findOne({ username });

        if (existingUser) {
            return res.status(400).json({
                message: "Tên tài khoản đã tồn tại!"
            });
        }

        const newUser = new User({
            username,
            password
        });

        await newUser.save();

        res.status(201).json({
            message: "Đăng ký thành công!"
        });

    } catch (error) {
    console.error("Lỗi đăng ký:", error);
    res.status(500).json({
        message: "Lỗi server!",
        error: error.message
    });
}
});
app.use("/api", async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (error) {
        console.error("❌ Lỗi kết nối MongoDB:", error);
        res.status(503).json({
            message: "Không thể kết nối Database",
            error: error.message
        });
    }
});
// Đăng nhập
app.post("/api/login", async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({
                message: "Vui lòng nhập đầy đủ thông tin!"
            });
        }

        const user = await User.findOne({ username });

        if (!user || password !== user.password) {
            return res.status(401).json({
                message: "Tài khoản hoặc mật khẩu không đúng!"
            });
        }

        const token = jwt.sign(
            { userId: user._id },
            process.env.JWT_SECRET,
            { expiresIn: "7d" }
        );

        res.json({
            message: "Đăng nhập thành công!",
            token,
            user: {
                id: user._id,
                username: user.username
            }
        });

    } catch (error) {
        console.error("Lỗi đăng nhập:", error);
        res.status(500).json({ message: "Lỗi server!" });
    }
});
// Xác thực JWT
function authenticateToken(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            message: "Bạn chưa đăng nhập!"
        });
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.userId = decoded.userId;
        next();
    } catch (error) {
        return res.status(403).json({
            message: "Phiên đăng nhập đã hết hạn hoặc không hợp lệ!"
        });
    }
}

app.get("/api/profile", authenticateToken, async (req, res) => {
    try {
        const user = await User.findById(req.userId).select("-password");

        if (!user) {
            return res.status(404).json({
                message: "Không tìm thấy tài khoản!"
            });
        }

        res.json(user);

    } catch (error) {
        console.error("Lỗi lấy hồ sơ:", error);
        res.status(500).json({
            message: "Không thể tải hồ sơ!"
        });
    }
});
function uploadAvatarToCloudinary(buffer) {
    return new Promise((resolve, reject) => {
        cloudinary.uploader.upload_stream(
            {
                folder: "hehe-art/avatars",
                resource_type: "image"
            },
            (error, result) => {
                if (error) return reject(error);
                resolve(result);
            }
        ).end(buffer);
    });
}

app.put("/api/profile", authenticateToken, upload.single("avatar"), async (req, res) => {
    let newAvatarPublicId = null;

    try {
        const user = await User.findById(req.userId);

        if (!user) {
            return res.status(404).json({
                message: "Không tìm thấy tài khoản!"
            });
        }

        const displayName = req.body.displayName;
        const bio = req.body.bio;

        if (displayName !== undefined) {
            if (displayName.length > 50) {
                return res.status(400).json({
                    message: "Tên hiển thị tối đa 50 ký tự!"
                });
            }
            user.displayName = displayName.trim();
        }

        if (bio !== undefined) {
            if (bio.length > 200) {
                return res.status(400).json({
                    message: "Tiểu sử tối đa 200 ký tự!"
                });
            }
            user.bio = bio.trim();
        }

        const oldAvatarPublicId = user.avatarPublicId;

        if (req.file) {
            const result = await uploadAvatarToCloudinary(req.file.buffer);

            newAvatarPublicId = result.public_id;
            user.avatarUrl = result.secure_url;
            user.avatarPublicId = result.public_id;
        }

        await user.save();

        // Chỉ xóa avatar cũ sau khi lưu avatar mới thành công
        if (newAvatarPublicId && oldAvatarPublicId) {
            try {
                await cloudinary.uploader.destroy(oldAvatarPublicId);
            } catch (cleanupError) {
                console.error("Không xóa được avatar cũ:", cleanupError);
            }
        }

        res.json({
            message: "Cập nhật hồ sơ thành công!",
            user: {
                username: user.username,
                displayName: user.displayName,
                bio: user.bio,
                avatarUrl: user.avatarUrl
            }
        });

    } catch (error) {
        console.error("Lỗi cập nhật hồ sơ:", error);

        // Nếu cập nhật thất bại, dọn ảnh mới vừa upload
        if (newAvatarPublicId) {
            try {
                await cloudinary.uploader.destroy(newAvatarPublicId);
            } catch (cleanupError) {
                console.error("Không dọn được avatar mới:", cleanupError);
            }
        }

        res.status(500).json({
            message: "Không thể cập nhật hồ sơ!"
        });
    }
});

app.use("/api", async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (error) {
        console.error("❌ Lỗi kết nối MongoDB:", error);
        res.status(503).json({
            message: "Không thể kết nối Database",
            error: error.message
        });
    }
});
// Đăng tranh
app.post("/api/posts", authenticateToken, upload.single("image"), async (req, res) => {
    let uploadedPublicId;

    try {
        if (!req.file) {
            return res.status(400).json({
                message: "Bạn chưa chọn ảnh!"
            });
        }

        const user = await User.findById(req.userId);

        if (!user) {
            return res.status(401).json({
                message: "Tài khoản không tồn tại!"
            });
        }

        const result = await uploadToCloudinary(req.file.buffer);
        uploadedPublicId = result.public_id;

      const newPost = new Post({
            author: user._id,
            imageUrl: result.secure_url,
            caption: req.body.caption || ""
        });
        await newPost.save();
        await newPost.populate("author", "username");

        res.status(201).json({
            message: "Đăng tranh thành công!",
            post: newPost
        });

    } catch (error) {
        console.error("Lỗi upload:", error);

        if (uploadedPublicId) {
            try {
                await cloudinary.uploader.destroy(uploadedPublicId);
            } catch (cleanupError) {
                console.error("Không thể dọn ảnh:", cleanupError);
            }
        }

        res.status(500).json({
            message: "Không thể đăng tranh. Vui lòng thử lại!"
        });
    }
});

function escapeRegex(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
// Lấy danh sách bài đăng theo Cursor Pagination

app.get("/api/posts", async (req, res) => {
    try {
        const limit = Math.min(
            Math.max(parseInt(req.query.limit) || 12, 1),
            30
        );

        const conditions = [];

        // 1. Tìm theo caption hoặc username
        const q = String(req.query.q || "").trim();
        console.log("Từ khóa tìm kiếm:", req.query.q);
        console.log("Từ khóa sau xử lý:", q);

        if (q) {
            const regex = new RegExp(escapeRegex(q), "i");

            const users = await User.find({
                username: regex
            }).select("_id").lean();

            const searchConditions = [
                { caption: regex }
            ];

            if (users.length > 0) {
                searchConditions.push({
                    author: { $in: users.map(user => user._id) }
                });
            }

            conditions.push({ $or: searchConditions });
        }

        // 2. Xử lý Cursor
        if (req.query.cursor) {
            let cursorData;

            try {
                cursorData = JSON.parse(
                    Buffer.from(req.query.cursor, "base64url").toString("utf8")
                );
            } catch {
                return res.status(400).json({
                    message: "Cursor không hợp lệ!"
                });
            }

            const cursorDate = new Date(cursorData.createdAt);
            const cursorId = cursorData.id;

            if (
                isNaN(cursorDate.getTime()) ||
                !mongoose.Types.ObjectId.isValid(cursorId) ||
                new mongoose.Types.ObjectId(cursorId).toString() !== cursorId
            ) {
                return res.status(400).json({
                    message: "Cursor không hợp lệ!"
                });
            }

            conditions.push({
                $or: [
                    { createdAt: { $lt: cursorDate } },
                    {
                        createdAt: cursorDate,
                        _id: { $lt: new mongoose.Types.ObjectId(cursorId) }
                    }
                ]
            });
        }

        // 3. Kết hợp các điều kiện
        const filter = conditions.length > 0
            ? { $and: conditions }
            : {};

        // 4. Lấy dữ liệu
        const results = await Post.find(filter)
            .populate("author", "username")
            .sort({ createdAt: -1, _id: -1 })
            .limit(limit + 1)
            .lean();

        // 5. Kiểm tra còn bài viết
        const hasMore = results.length > limit;
        const posts = results.slice(0, limit);

        // 6. Tạo Cursor tiếp theo
        let nextCursor = null;

        if (hasMore && posts.length > 0) {
            const lastPost = posts[posts.length - 1];

            nextCursor = Buffer.from(
                JSON.stringify({
                    createdAt: lastPost.createdAt,
                    id: lastPost._id.toString()
                })
            ).toString("base64url");
        }

        // 7. Trả kết quả
        res.json({
            posts,
            nextCursor,
            hasMore
        });

    } catch (error) {
        console.error("Lỗi API /api/posts:", error);

        res.status(500).json({
            message: "Lỗi tải tranh",
            error: error.message
        });
    }
});


// Lấy bài đăng của tài khoản hiện tại
app.get("/api/my-posts", authenticateToken, async (req, res) => {
    try {
        const posts = await Post.find({ author: req.userId })
            .populate("author", "username")
            .sort({ createdAt: -1 });

        res.json(posts);

    } catch (error) {
        console.error("Lỗi lấy bài đăng cá nhân:", error);
        res.status(500).json({
            message: "Lỗi tải bài đăng cá nhân!"
        });
    }
});
// Xóa bài đăng của chính mình
app.delete("/api/posts/:id", authenticateToken, async (req, res) => {
    try {
        const post = await Post.findOne({
            _id: req.params.id,
            author: req.userId
        });

        if (!post) {
            return res.status(404).json({
                message: "Không tìm thấy bài viết hoặc bạn không có quyền xóa!"
            });
        }

        await Post.findByIdAndDelete(post._id);

        // Dọn ảnh trên Cloudinary nếu bài viết có lưu public_id
        if (post.imagePublicId) {
            try {
                await cloudinary.uploader.destroy(post.imagePublicId);
            } catch (error) {
                console.error("Không xóa được ảnh Cloudinary:", error);
            }
        }

        res.json({
            message: "Xóa bài đăng thành công!"
        });

    } catch (error) {
        console.error("Lỗi xóa bài đăng:", error);

        res.status(500).json({
            message: "Không thể xóa bài đăng!"
        });
    }
});

// Xử lý lỗi upload
app.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
        return res.status(400).json({
            message: error.code === "LIMIT_FILE_SIZE"
                ? "Ảnh không được vượt quá 5 MB!"
                : "Lỗi khi nhận file ảnh!"
        });
    }

    if (error.message?.startsWith("Chỉ chấp nhận ảnh")) {
        return res.status(400).json({
            message: error.message
        });
    }

    console.error(error);
    res.status(500).json({ message: "Lỗi server!" });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
});
