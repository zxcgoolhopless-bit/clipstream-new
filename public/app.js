const feed = document.querySelector("#feed");
const dialog = document.querySelector("#uploadDialog");
const form = document.querySelector("#uploadForm");
const statusEl = document.querySelector("#uploadStatus");
document.querySelector("#openUpload").addEventListener("click", () => dialog.showModal());
document.querySelector("#closeUpload").addEventListener("click", () => dialog.close());
async function request(url, options={}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Что-то пошло не так.");
  return data;
}
function escapeHtml(value="") {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function renderVideo(video) {
  const card = document.createElement("article");
  card.className = "video-card";
  const comments = (video.comments || []).map(c => `<div class="comment"><b>${escapeHtml(c.author)}</b>${escapeHtml(c.text)}</div>`).join("");
  card.innerHTML = `
    <div><div class="video-wrap"><video src="${encodeURI(video.url)}" controls playsinline preload="metadata"></video></div>
      <div class="video-meta"><p class="video-title">${escapeHtml(video.title)}</p><span class="author">@${escapeHtml(video.author)}</span>
      ${video.description ? `<p class="description">${escapeHtml(video.description)}</p>` : ""}</div></div>
    <div class="side-buttons"><button class="action like"><span class="bubble">♡</span><span class="like-count">${video.likes || 0}</span></button>
      <span class="action"><span class="bubble">▤</span><span>${(video.comments || []).length}</span></span></div>
    <div class="comments"><div class="comment-list">${comments || '<span class="comment">Пока нет комментариев — начни первым.</span>'}</div>
      <form class="comment-form"><input name="text" maxlength="240" placeholder="Добавить комментарий…" required><button>Отправить</button></form></div>`;
  card.querySelector(".like").addEventListener("click", async () => {
    try { const result = await request(`/api/videos/${video.id}/like`, { method: "POST" }); card.querySelector(".like-count").textContent = result.likes; }
    catch (e) { alert(e.message); }
  });
  card.querySelector(".comment-form").addEventListener("submit", async e => {
    e.preventDefault();
    const text = new FormData(e.currentTarget).get("text");
    try {
      await request(`/api/videos/${video.id}/comments`, { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ author: "Гость", text }) });
      await loadFeed();
    } catch (err) { alert(err.message); }
  });
  return card;
}
async function loadFeed() {
  try {
    const videos = await request("/api/videos");
    feed.replaceChildren();
    if (!videos.length) { feed.innerHTML = '<div class="empty"><strong>Здесь пока тихо</strong>Загрузи первое видео и открой ленту.</div>'; return; }
    videos.forEach(v => feed.append(renderVideo(v)));
  } catch (e) { feed.innerHTML = `<div class="empty">${escapeHtml(e.message)}</div>`; }
}
form.addEventListener("submit", async e => {
  e.preventDefault();
  if (!form.elements.video.files[0]) return;
  statusEl.textContent = "Загружаем… не закрывай страницу.";
  try {
    await request("/api/videos", { method: "POST", body: new FormData(form) });
    form.reset(); statusEl.textContent = "Видео опубликовано!";
    await loadFeed();
    setTimeout(() => { dialog.close(); statusEl.textContent = ""; }, 650);
  } catch (err) { statusEl.textContent = err.message; }
});
loadFeed();