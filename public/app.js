const feed = document.querySelector("#feed");
const dialog = document.querySelector("#uploadDialog");
const form = document.querySelector("#uploadForm");
const statusEl = document.querySelector("#uploadStatus");
const authDialog = document.querySelector("#authDialog");
const authForm = document.querySelector("#authForm");
const authStatus = document.querySelector("#authStatus");
let authMode = "login";
let currentUser = null;

async function request(url, options={}) {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Что-то пошло не так.");
  return data;
}
function escapeHtml(value="") {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function updateAuthUI() {
  document.querySelector("#currentUser").textContent = currentUser ? "@" + currentUser.username : "Гость";
  document.querySelector("#authButton").textContent = currentUser ? "Выйти" : "Войти";
  document.querySelector("#openUpload").disabled = !currentUser;
}
async function refreshUser() {
  const data = await request("/api/me"); currentUser = data.user; updateAuthUI();
}
document.querySelector("#authButton").addEventListener("click", async () => {
  if (currentUser) {
    try { await request("/api/logout", {method:"POST"}); currentUser = null; updateAuthUI(); await loadFeed(); }
    catch (e) { alert(e.message); }
  } else { authMode = "login"; updateAuthMode(); authDialog.showModal(); }
});
document.querySelector("#closeAuth").addEventListener("click", () => authDialog.close());
document.querySelector("#switchAuth").addEventListener("click", () => { authMode = authMode === "login" ? "register" : "login"; updateAuthMode(); });
function updateAuthMode() {
  const register = authMode === "register";
  document.querySelector("#authTitle").textContent = register ? "Создать аккаунт" : "Войти";
  document.querySelector("#authSubmit").textContent = register ? "Зарегистрироваться" : "Войти";
  document.querySelector("#switchAuth").textContent = register ? "Уже есть аккаунт? Войти" : "Нет аккаунта? Зарегистрироваться";
  authForm.elements.password.autocomplete = register ? "new-password" : "current-password";
}
authForm.addEventListener("submit", async e => {
  e.preventDefault(); authStatus.textContent = "Проверяем…";
  const body = Object.fromEntries(new FormData(authForm).entries());
  try {
    const data = await request("/api/" + (authMode === "register" ? "register" : "login"), {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    currentUser = data.user; updateAuthUI(); authDialog.close(); authForm.reset(); authStatus.textContent = ""; await loadFeed();
  } catch (err) { authStatus.textContent = err.message; }
});
document.querySelector("#openUpload").addEventListener("click", () => {
  if (!currentUser) { authMode = "login"; updateAuthMode(); authDialog.showModal(); return; }
  dialog.showModal();
});
document.querySelector("#closeUpload").addEventListener("click", () => dialog.close());

function renderVideo(video) {
  const card = document.createElement("article");
  card.className = "video-card";
  const comments = (video.comments || []).map(c => `<div class="comment"><b>${escapeHtml(c.author)}</b>${escapeHtml(c.text)}</div>`).join("");
  const player = video.type === "embed"
    ? `<iframe src="${escapeHtml(video.embedUrl)}" title="Видео ${escapeHtml(video.provider)}" allow="fullscreen; autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>`
    : `<video src="${encodeURI(video.url)}" controls playsinline preload="metadata"></video>`;
  card.innerHTML = `<div><div class="video-wrap">${player}</div><div class="video-meta"><p class="video-title">${escapeHtml(video.title)}</p><span class="author">@${escapeHtml(video.author)} · ${video.provider ? escapeHtml(video.provider) : "Clipstream"}</span>${video.description ? `<p class="description">${escapeHtml(video.description)}</p>` : ""}</div></div>
    <div class="side-buttons"><button class="action like"><span class="bubble">♡</span><span class="like-count">${video.likes || 0}</span></button><span class="action"><span class="bubble">▤</span><span>${(video.comments || []).length}</span></span></div>
    <div class="comments"><div class="comment-list">${comments || '<span class="comment">Пока нет комментариев — начни первым.</span>'}</div><form class="comment-form"><input name="text" maxlength="240" placeholder="${currentUser ? "Добавить комментарий…" : "Войди, чтобы комментировать"}" ${currentUser ? "required" : "disabled"}><button ${currentUser ? "" : "disabled"}>Отправить</button></form></div>`;
  card.querySelector(".like").addEventListener("click", async () => {
    try { const result = await request(`/api/videos/${video.id}/like`, { method: "POST" }); card.querySelector(".like-count").textContent = result.likes; }
    catch (e) { alert(e.message); }
  });
  card.querySelector(".comment-form").addEventListener("submit", async e => {
    e.preventDefault(); const text = new FormData(e.currentTarget).get("text");
    try { await request(`/api/videos/${video.id}/comments`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text})}); await loadFeed(); }
    catch (err) { alert(err.message); }
  });
  return card;
}
async function loadFeed() {
  try {
    const videos = await request("/api/videos"); feed.replaceChildren();
    if (!videos.length) { feed.innerHTML = '<div class="empty"><strong>Здесь пока тихо</strong>Войди в аккаунт и опубликуй первое видео.</div>'; return; }
    videos.forEach(v => feed.append(renderVideo(v)));
  } catch (e) { feed.innerHTML = `<div class="empty">${escapeHtml(e.message)}</div>`; }
}
form.addEventListener("submit", async e => {
  e.preventDefault();
  const file = form.elements.video.files[0];
  const videoUrl = form.elements.videoUrl.value.trim();
  if (!file && !videoUrl) { statusEl.textContent = "Добавь ссылку или выбери видеофайл."; return; }
  if (file && videoUrl) { statusEl.textContent = "Выбери что-то одно: ссылку или файл."; return; }
  statusEl.textContent = "Публикуем…";
  try {
    if (videoUrl) {
      await request("/api/videos/link", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:videoUrl,title:form.elements.title.value,description:form.elements.description.value})});
    } else {
      const data = new FormData(); data.append("video",file); data.append("title",form.elements.title.value); data.append("description",form.elements.description.value);
      await request("/api/videos", {method:"POST",body:data});
    }
    form.reset(); statusEl.textContent = "Опубликовано!"; await loadFeed();
    setTimeout(() => { dialog.close(); statusEl.textContent = ""; }, 650);
  } catch (err) { statusEl.textContent = err.message; }
});
(async () => { try { await refreshUser(); } catch {} await loadFeed(); })();
