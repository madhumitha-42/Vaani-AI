"use strict";
/* Vaani AI - frontend logic
   - Chat history is saved in YOUR browser (localStorage). Nothing is stored on the server.
   - Voice input uses the browser's Speech Recognition (works best in Chrome / Edge).
   - Voice output uses the browser's Speech Synthesis. */

const $ = (s) => document.querySelector(s);
const els = {
  sidebar: $("#sidebar"), overlay: $("#overlay"), chatList: $("#chatList"), messages: $("#messages"),
  input: $("#input"), send: $("#sendBtn"), mic: $("#micBtn"), banner: $("#banner"), toast: $("#toast"),
  searchToggle: $("#searchToggle"), speakToggle: $("#speakToggle"),
};

const CHATS_KEY = "vaani_chats_v1";
const SETTINGS_KEY = "vaani_settings_v1";

const TEXT = {
  en: {
    placeholder: "Ask me anything…",
    title: "Hi, I'm Vaani 👋",
    sub: "Type your question, or tap the mic and speak. I explain things in simple words.",
    suggestions: ["What is artificial intelligence?", "Latest news from India today", "Explain how rain is formed", "Simple tips to learn coding"],
  },
  ta: {
    placeholder: "எதையும் கேளுங்கள்…",
    title: "வணக்கம், நான் வாணி 👋",
    sub: "தட்டச்சு செய்யுங்கள், அல்லது மைக்கை அழுத்திப் பேசுங்கள். எளிய வார்த்தைகளில் விளக்குவேன்.",
    suggestions: ["செயற்கை நுண்ணறிவு என்றால் என்ன?", "இன்றைய முக்கிய செய்திகள்", "மழை எப்படி உருவாகிறது?", "கோடிங் கற்றுக்கொள்ள எளிய குறிப்புகள்"],
  },
};

/* ---------- storage helpers ---------- */
function loadJSON(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

/* ---------- state ---------- */
let chats = loadJSON(CHATS_KEY, []);
let settings = Object.assign({ language: "en", search: true, speak: true }, loadJSON(SETTINGS_KEY, {}));
let currentId = null;
let busy = false;

const persist = () => saveJSON(CHATS_KEY, chats);
const persistSettings = () => saveJSON(SETTINGS_KEY, settings);
const current = () => chats.find((c) => c.id === currentId);

/* ---------- small utilities ---------- */
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function inline(s) {
  return s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
}
// Very small, safe markdown: paragraphs, bullet lists, **bold**, `code`. Text is escaped first.
function renderMd(text) {
  const lines = esc(text).split("\n");
  let html = "", inList = false;
  for (const line of lines) {
    const m = line.match(/^\s*[-*•]\s+(.*)/);
    if (m) {
      if (!inList) { html += "<ul>"; inList = true; }
      html += "<li>" + inline(m[1]) + "</li>";
    } else {
      if (inList) { html += "</ul>"; inList = false; }
      if (line.trim()) html += "<p>" + inline(line) + "</p>";
    }
  }
  if (inList) html += "</ul>";
  return html;
}
let toastTimer;
function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("show"), 3800);
}
function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } }
function scrollDown() { els.messages.scrollTop = els.messages.scrollHeight; }

/* ---------- chats ---------- */
function newChat() {
  const cur = current();
  if (cur && cur.messages.length === 0) { closeSidebar(); renderAll(); return; } // reuse empty chat
  const c = { id: String(Date.now()), title: "New chat", updated: Date.now(), messages: [] };
  chats.unshift(c);
  currentId = c.id;
  persist(); renderAll(); closeSidebar();
}
function deleteChat(id) {
  chats = chats.filter((c) => c.id !== id);
  if (chats.length === 0) { newChat(); return; }
  if (currentId === id) currentId = chats[0].id;
  persist(); renderAll();
}
function renderChatList() {
  els.chatList.innerHTML = "";
  for (const c of chats) {
    const row = document.createElement("div");
    row.className = "chat-item" + (c.id === currentId ? " active" : "");
    const name = document.createElement("button");
    name.className = "name"; name.textContent = c.title;
    name.onclick = () => { currentId = c.id; renderAll(); closeSidebar(); };
    const del = document.createElement("button");
    del.className = "del"; del.textContent = "✕"; del.setAttribute("aria-label", "Delete chat");
    del.onclick = () => deleteChat(c.id);
    row.append(name, del);
    els.chatList.appendChild(row);
  }
}

/* ---------- rendering messages ---------- */
function messageEl(m) {
  const wrap = document.createElement("div");
  wrap.className = "msg " + m.role + (m.error ? " error" : "");

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (m.role === "assistant") bubble.innerHTML = renderMd(m.content);
  else bubble.textContent = m.content;
  wrap.appendChild(bubble);

  if (m.role === "assistant" && !m.error) {
    if (m.notice) {
      const n = document.createElement("div");
      n.className = "notice"; n.textContent = "⚠ " + m.notice;
      wrap.appendChild(n);
    }
    if (m.sources && m.sources.length) {
      const box = document.createElement("div");
      box.className = "sources";
      const label = document.createElement("div");
      label.className = "label"; label.textContent = "Sources";
      box.appendChild(label);
      m.sources.forEach((s, i) => {
        if (!/^https?:\/\//i.test(s.url)) return;
        const a = document.createElement("a");
        a.className = "source"; a.href = s.url; a.target = "_blank"; a.rel = "noopener noreferrer";
        const t = document.createElement("span"); t.className = "s-title"; t.textContent = `[${i + 1}] ${s.title}`;
        const h = document.createElement("span"); h.className = "s-host"; h.textContent = hostOf(s.url);
        a.append(t, h);
        box.appendChild(a);
      });
      wrap.appendChild(box);
    }
    const actions = document.createElement("div");
    actions.className = "actions";
    const sp = document.createElement("button");
    sp.textContent = "🔊 Listen";
    sp.onclick = () => speak(m.content);
    actions.appendChild(sp);
    wrap.appendChild(actions);
  }
  return wrap;
}

function renderMessages() {
  const chat = current();
  els.messages.innerHTML = "";
  if (!chat || chat.messages.length === 0) {
    const t = TEXT[settings.language];
    const w = document.createElement("div");
    w.className = "welcome";
    const h = document.createElement("h1"); h.textContent = t.title;
    const p = document.createElement("p"); p.textContent = t.sub;
    const box = document.createElement("div"); box.className = "suggestions";
    t.suggestions.forEach((q) => {
      const b = document.createElement("button");
      b.textContent = q; b.onclick = () => send(q);
      box.appendChild(b);
    });
    w.append(h, p, box);
    els.messages.appendChild(w);
    return;
  }
  chat.messages.forEach((m) => els.messages.appendChild(messageEl(m)));
  scrollDown();
}

function renderControls() {
  document.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("on", b.dataset.lang === settings.language));
  els.searchToggle.classList.toggle("on", settings.search);
  els.speakToggle.classList.toggle("on", settings.speak);
  els.input.placeholder = TEXT[settings.language].placeholder;
}
function renderAll() { renderChatList(); renderMessages(); renderControls(); }

/* ---------- sidebar (mobile) ---------- */
function openSidebar() { els.sidebar.classList.add("open"); els.overlay.classList.add("show"); }
function closeSidebar() { els.sidebar.classList.remove("open"); els.overlay.classList.remove("show"); }

/* ---------- typing indicator ---------- */
function showTyping() {
  const w = document.createElement("div");
  w.className = "msg assistant typing"; w.id = "typing";
  w.innerHTML = '<div class="bubble"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>';
  els.messages.appendChild(w); scrollDown();
}
function hideTyping() { const t = $("#typing"); if (t) t.remove(); }
function showError(text) {
  const w = messageEl({ role: "assistant", content: text, error: true });
  els.messages.appendChild(w); scrollDown();
}

/* ---------- sending a message ---------- */
async function send(textOverride) {
  const text = (typeof textOverride === "string" ? textOverride : els.input.value).trim();
  if (!text || busy) return;

  const chat = current();
  // Earlier messages give the AI context (errors are never sent).
  const history = chat.messages.filter((m) => !m.error).slice(-12).map((m) => ({ role: m.role, content: m.content }));

  chat.messages.push({ role: "user", content: text });
  if (chat.title === "New chat") chat.title = text.slice(0, 40);
  chat.updated = Date.now();
  els.input.value = ""; autoGrow();
  persist(); renderChatList(); renderMessages();

  stopSpeaking();
  setBusy(true); showTyping();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, history, language: settings.language, use_search: settings.search }),
    });
    let data = {};
    try { data = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) {
      const detail = typeof data.detail === "string" ? data.detail : `The server returned an error (${res.status}).`;
      throw new Error(detail);
    }
    hideTyping();
    chat.messages.push({ role: "assistant", content: data.answer, sources: data.sources || [], notice: data.notice || "" });
    persist(); renderMessages();
    if (settings.speak) speak(data.answer);
  } catch (err) {
    hideTyping();
    const msg = err instanceof TypeError ? "Cannot reach the server. Is the app still running in your terminal?" : err.message;
    showError(msg);
  } finally {
    setBusy(false);
  }
}
function setBusy(v) { busy = v; els.send.disabled = v; }

/* ---------- voice output ---------- */
const ttsOK = "speechSynthesis" in window;
if (ttsOK) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); }

function stopSpeaking() { if (ttsOK) speechSynthesis.cancel(); }
function speak(text) {
  if (!ttsOK) { toast("Your browser cannot speak answers."); return; }
  speechSynthesis.cancel();
  const clean = text.replace(/\*\*/g, "").replace(/`/g, "").replace(/\[\d+\]/g, "").replace(/^\s*[-*•]\s+/gm, "");
  const lang = settings.language === "ta" ? "ta-IN" : "en-IN";
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = lang;
  const voices = speechSynthesis.getVoices();
  const norm = (v) => v.lang.replace("_", "-").toLowerCase();
  const voice = voices.find((v) => norm(v) === lang.toLowerCase()) || voices.find((v) => norm(v).startsWith(lang.slice(0, 2)));
  if (voice) u.voice = voice;
  else if (settings.language === "ta") toast("No Tamil voice found on this device. Install a Tamil voice in your system settings.");
  speechSynthesis.speak(u);
}

/* ---------- voice input ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let recog = null, listening = false;

function toggleMic() {
  if (!SR) { toast("Voice input needs Google Chrome or Microsoft Edge."); return; }
  if (listening) { recog.stop(); return; }
  if (busy) return;
  stopSpeaking();

  recog = new SR();
  recog.lang = settings.language === "ta" ? "ta-IN" : "en-IN";
  recog.interimResults = true;
  recog.continuous = false;
  let heard = "";

  recog.onstart = () => { listening = true; els.mic.classList.add("listening"); };
  recog.onresult = (e) => {
    let t = "";
    for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
    heard = t; els.input.value = t; autoGrow();
  };
  recog.onerror = (e) => {
    const map = {
      "not-allowed": "Microphone permission is blocked. Click the lock icon in the address bar and allow the microphone.",
      "service-not-allowed": "Microphone permission is blocked. Click the lock icon in the address bar and allow the microphone.",
      "no-speech": "I did not hear anything. Tap the mic and try again.",
      "audio-capture": "No microphone was found.",
      "network": "Voice recognition needs an internet connection.",
      "language-not-supported": "This language is not supported for voice input in your browser.",
    };
    toast(map[e.error] || "Voice input problem: " + e.error);
  };
  recog.onend = () => {
    listening = false; els.mic.classList.remove("listening");
    if (heard.trim()) send(); // send automatically after you stop talking
  };
  try { recog.start(); } catch { toast("Could not start the microphone. Try again."); }
}

/* ---------- input box ---------- */
function autoGrow() {
  els.input.style.height = "auto";
  els.input.style.height = Math.min(els.input.scrollHeight, 140) + "px";
}

/* ---------- check that the backend is ready ---------- */
async function checkHealth() {
  try {
    const r = await fetch("/api/health");
    const h = await r.json();
    const problems = [];
    if (!h.ai_ready) problems.push("GEMINI_API_KEY is missing in your .env file, so I cannot answer yet.");
    if (!h.search_ready) problems.push("TAVILY_API_KEY is missing, so web search with sources is off.");
    if (problems.length) {
      els.banner.textContent = problems.join(" ");
      els.banner.className = "banner" + (h.ai_ready ? "" : " error");
    }
  } catch {
    els.banner.textContent = "Cannot reach the backend. Start it with: python -m uvicorn app:app --reload";
    els.banner.className = "banner error";
  }
}

/* ---------- events ---------- */
$("#newChatBtn").onclick = newChat;
$("#menuBtn").onclick = openSidebar;
els.overlay.onclick = closeSidebar;
$("#clearAllBtn").onclick = () => {
  if (!confirm("Delete all chats from this browser?")) return;
  chats = []; newChat();
};
els.send.onclick = () => send();
els.mic.onclick = toggleMic;
els.input.addEventListener("input", autoGrow);
els.input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
});
document.querySelectorAll(".seg button").forEach((b) => {
  b.onclick = () => {
    settings.language = b.dataset.lang; persistSettings();
    if (listening) recog.stop();
    renderControls();
    const c = current(); if (c && c.messages.length === 0) renderMessages();
  };
});
els.searchToggle.onclick = () => {
  settings.search = !settings.search; persistSettings(); renderControls();
  toast(settings.search ? "Web search is ON (answers show sources)" : "Web search is OFF");
};
els.speakToggle.onclick = () => {
  settings.speak = !settings.speak; persistSettings(); renderControls();
  if (!settings.speak) stopSpeaking();
  toast(settings.speak ? "Answers will be spoken aloud" : "Spoken answers are OFF");
};

/* ---------- start ---------- */
if (chats.length === 0) {
  chats.push({ id: String(Date.now()), title: "New chat", updated: Date.now(), messages: [] });
  persist();
}
currentId = chats[0].id;
renderAll();
checkHealth();
