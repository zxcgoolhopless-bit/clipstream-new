const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { promisify } = require("util");
const scrypt = promisify(crypto.scrypt);

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const UPLOADS = path.join(ROOT, "uploads");
const DATA = path.join(ROOT, "data");
const DB = path.join(DATA, "videos.json");
const USERS = path.join(DATA, "users.json");
const SESSIONS = path.join(DATA, "sessions.json");
for (const dir of [UPLOADS, DATA]) fs.mkdirSync(dir, { recursive: true });
for (const [file, initial] of [[DB, "[]"], [USERS, "[]"], [SESSIONS, "[]"]]) if (!fs.existsSync(file)) fs.writeFileSync(file, initial);

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(ROOT, "public")));
app.use("/uploads", express.static(UPLOADS));
const read = file => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return []; } };
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));
const readVideos = () => read(DB);
const saveVideos = v => write(DB, v);
const id = () => crypto.randomBytes(16).toString("hex");
const safeUser = u => ({ id: u.id, username: u.username, verified: !!u.verified });

function getUser(req) {
  const token = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("clipstream_session="))?.slice("clipstream_session=".length);
  if (!token) return null;
  const session = read(SESSIONS).find(s => s.token === token && s.expiresAt > Date.now());
  return session ? read(USERS).find(u => u.id === session.userId) || null : null;
}
function requireAuth(req, res, next) {
  req.user = getUser(req);
  if (!req.user) return res.status(401).json({ error: "Сначала войди в аккаунт." });
  next();
}
function setSession(res, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const sessions = read(SESSIONS).filter(s => s.expiresAt > Date.now());
  sessions.push({ token, userId, expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000 });
  write(SESSIONS, sessions);
  res.setHeader("Set-Cookie", `clipstream_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
}
async function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = await scrypt(password, salt, 64);
  return { salt, hash: derived.toString("hex") };
}
app.get("/healthz", (_req, res) => res.status(200).send("ok"));
app.get("/api/me", (req, res) => { const u = getUser(req); res.json({ user: u ? safeUser(u) : null }); });
app.post("/api/register", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: "Ник: 3–20 символов, латиница, цифры и _." });
  if (password.length < 10 || password.length > 200) return res.status(400).json({ error: "Пароль должен содержать от 10 до 200 символов." });
  const users = read(USERS);
  if (users.some(u => u.username.toLowerCase() === username.toLowerCase())) return res.status(409).json({ error: "Такой ник уже занят." });
  const credentials = await hashPassword(password);
  const user = { id: id(), username, ...credentials, verified: false, createdAt: Date.now() };
  users.push(user); write(USERS, users); setSession(res, user.id);
  res.status(201).json({ user: safeUser(user) });
});
app.post("/api/login", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const user = read(USERS).find(u => u.username.toLowerCase() === username.toLowerCase());
  if (!user) return res.status(401).json({ error: "Неверный ник или пароль." });
  const check = await hashPassword(password, user.salt);
  if (check.hash !== user.hash) return res.status(401).json({ error: "Неверный ник или пароль." });
  setSession(res, user.id); res.json({ user: safeUser(user) });
});
app.post("/api/logout", (req, res) => {
  const token = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("clipstream_session="))?.slice("clipstream_session=".length);
  write(SESSIONS, read(SESSIONS).filter(s => s.token !== token));
  res.setHeader("Set-Cookie", "clipstream_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"); res.json({ ok: true });
});
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 9)}${path.extname(file.originalname).toLowerCase()}`)
});
const upload = multer({ storage, limits: { fileSize: 150 * 1024 * 1024 }, fileFilter: (_req, file, cb) => file.mimetype.startsWith("video/") ? cb(null, true) : cb(new Error("Можно загружать только видеофайлы.")) });
app.get("/api/videos", (_req, res) => res.json(readVideos().sort((a, b) => b.createdAt - a.createdAt)));
function addVideo(video, res) { const videos = readVideos(); videos.push(video); saveVideos(videos); res.status(201).json(video); }
app.post("/api/videos", requireAuth, upload.single("video"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Выбери видеофайл." });
  addVideo({ id: id(), title: String(req.body.title || "Новое видео").slice(0, 90), author: req.user.username, authorId: req.user.id, description: String(req.body.description || "").slice(0, 500), url: `/uploads/${req.file.filename}`, type: "file", likes: 0, comments: [], createdAt: Date.now() }, res);
});
function getEmbed(raw) {
  let u; try { u = new URL(raw); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "tiktok.com" || host === "m.tiktok.com") {
    const m = u.pathname.match(/\/video\/(\d+)/);
    return m ? { type: "embed", provider: "TikTok", embedUrl: `https://www.tiktok.com/player/v1/${m[1]}`, sourceUrl: u.href } : null;
  }
  if (["youtube.com", "m.youtube.com", "youtu.be"].includes(host)) {
    let videoId = host === "youtu.be" ? u.pathname.slice(1) : u.searchParams.get("v");
    if (!videoId && u.pathname.startsWith("/shorts/")) videoId = u.pathname.split("/")[2];
    if (!videoId && u.pathname.startsWith("/embed/")) videoId = u.pathname.split("/")[2];
    return videoId && /^[\w-]{11}$/.test(videoId) ? { type: "embed", provider: "YouTube", embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`, sourceUrl: u.href } : null;
  }
  return null;
}
app.post("/api/videos/link", requireAuth, (req, res) => {
  const embed = getEmbed(String(req.body.url || "").trim());
  if (!embed) return res.status(400).json({ error: "Вставь ссылку на конкретное видео TikTok или YouTube." });
  addVideo({ id: id(), title: String(req.body.title || "Видео по ссылке").slice(0, 90), author: req.user.username, authorId: req.user.id, description: String(req.body.description || "").slice(0, 500), ...embed, likes: 0, comments: [], createdAt: Date.now() }, res);
});
app.post("/api/videos/:id/like", (req, res) => {
  const videos = readVideos(); const video = videos.find(v => v.id === req.params.id);
  if (!video) return res.status(404).json({ error: "Видео не найдено." });
  video.likes = (video.likes || 0) + 1; saveVideos(videos); res.json({ likes: video.likes });
});
app.post("/api/videos/:id/comments", requireAuth, (req, res) => {
  const videos = readVideos(); const video = videos.find(v => v.id === req.params.id);
  if (!video) return res.status(404).json({ error: "Видео не найдено." });
  const text = String(req.body.text || "").trim().slice(0, 240);
  if (!text) return res.status(400).json({ error: "Напиши комментарий." });
  video.comments = video.comments || []; video.comments.push({ id: id(), author: req.user.username, text, createdAt: Date.now() }); saveVideos(videos); res.json(video.comments);
});
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "Видео слишком большое. Максимум — 150 МБ." });
  res.status(400).json({ error: err.message || "Не удалось обработать запрос." });
});
app.listen(PORT, "0.0.0.0", () => console.log(`Clipstream запущен на порту ${PORT}`));
