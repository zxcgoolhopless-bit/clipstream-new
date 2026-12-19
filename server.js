const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const UPLOADS = path.join(ROOT, "uploads");
const DATA = path.join(ROOT, "data");
const DB = path.join(DATA, "videos.json");

for (const dir of [UPLOADS, DATA]) fs.mkdirSync(dir, { recursive: true });
if (!fs.existsSync(DB)) fs.writeFileSync(DB, "[]");

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(ROOT, "public")));
app.use("/uploads", express.static(UPLOADS));

function readVideos() {
  try { return JSON.parse(fs.readFileSync(DB, "utf8")); } catch { return []; }
}
function saveVideos(videos) {
  fs.writeFileSync(DB, JSON.stringify(videos, null, 2));
}
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 9)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 150 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("video/")) cb(null, true);
    else cb(new Error("Можно загружать только видеофайлы."));
  }
});

app.get("/healthz", (_req, res) => res.status(200).send("ok"));
app.get("/api/videos", (_req, res) => {
  res.json(readVideos().sort((a, b) => b.createdAt - a.createdAt));
});
app.post("/api/videos", upload.single("video"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Выбери видеофайл." });
  const video = {
    id: cryptoId(),
    title: String(req.body.title || "Новое видео").slice(0, 90),
    author: String(req.body.author || "Гость").slice(0, 32),
    description: String(req.body.description || "").slice(0, 500),
    url: `/uploads/${req.file.filename}`,
    originalName: req.file.originalname,
    likes: 0,
    comments: [],
    createdAt: Date.now()
  };
  const videos = readVideos();
  videos.push(video);
  saveVideos(videos);
  res.status(201).json(video);
});
app.post("/api/videos/:id/like", (req, res) => {
  const videos = readVideos();
  const video = videos.find(v => v.id === req.params.id);
  if (!video) return res.status(404).json({ error: "Видео не найдено." });
  video.likes += 1;
  saveVideos(videos);
  res.json({ likes: video.likes });
});
app.post("/api/videos/:id/comments", (req, res) => {
  const videos = readVideos();
  const video = videos.find(v => v.id === req.params.id);
  if (!video) return res.status(404).json({ error: "Видео не найдено." });
  const author = String(req.body.author || "Гость").trim().slice(0, 32);
  const text = String(req.body.text || "").trim().slice(0, 240);
  if (!text) return res.status(400).json({ error: "Напиши комментарий." });
  video.comments.push({ id: cryptoId(), author, text, createdAt: Date.now() });
  saveVideos(videos);
  res.json(video.comments);
});
function cryptoId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE")
    return res.status(413).json({ error: "Видео слишком большое. Максимум — 150 МБ." });
  res.status(400).json({ error: err.message || "Не удалось обработать запрос." });
});
app.listen(PORT, "0.0.0.0", () => console.log(`Clipstream запущен на порту ${PORT}`));
