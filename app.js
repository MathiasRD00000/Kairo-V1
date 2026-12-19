const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const state = {
  conversationId: null,
  conversations: [],
  isStreaming: false,
  controller: null,
  speechRecognition: null,
  voiceOutput: false,
  selectedFile: null,
  selectedFileText: "",
  editingNoteId: null,
  health: null,
  currentView: "chat",
  reduceMotion: false
};

const elements = {
  chatLayout: $(".chat-layout"),
  chatMessages: $("#chatMessages"),
  userInput: $("#userInput"),
  composerForm: $("#composerForm"),
  sendBtn: $("#sendBtn"),
  stopBtn: $("#stopBtn"),
  orb: $("#orb"),
  orbWrap: $("#orbWrap"),
  orbLines: $("#orbLines"),
  orbStateText: $("#orbStateText"),
  heroTitle: $("#heroTitle"),
  heroSubtitle: $("#heroSubtitle"),
  conversationList: $("#conversationList"),
  toastRegion: $("#toastRegion"),
  fileInput: $("#fileInput"),
  attachmentChip: $("#attachmentChip"),
  attachmentName: $("#attachmentName"),
  sidebar: $("#sidebar")
};

const viewLabels = {
  chat: "ASSISTANT", memory: "MEMORY", notes: "NOTES", tasks: "TASKS", settings: "SETTINGS"
};

function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast ${type === "error" ? "error" : ""}`;
  toast.textContent = message;
  elements.toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 3800);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) }
  });
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
  return payload;
}

function setOrbState(nextState, label) {
  elements.orb.dataset.state = nextState;
  elements.orbWrap.dataset.state = nextState;
  elements.orb.classList.remove("voice-beat");
  elements.orb.setAttribute("aria-label", `KAIRO is ${label.toLowerCase()}`);
  elements.orbStateText.textContent = label.toUpperCase();
}

let lastTokenPulseAt = 0;
let orbActivityAnimation = null;
let voiceBeatTimer = null;

function pulseOrbFromLiveEvent(kind, strength = 1) {
  if (!elements.orbLines?.animate || state.reduceMotion) return;
  const now = performance.now();
  const minInterval = kind === "token" ? 85 : 45;
  if (kind === "token" && now - lastTokenPulseAt < minInterval) return;
  if (kind === "token") lastTokenPulseAt = now;

  const intensity = Math.max(0.55, Math.min(1.25, Number(strength) || 1));
  const peak = Math.round(5 + intensity * (kind === "speech" ? 8 : 5));
  const duration = kind === "speech" ? 430 : 285;
  try {
    orbActivityAnimation?.cancel();
    orbActivityAnimation = elements.orbLines.animate([
      { filter: "drop-shadow(0 0 2px rgba(255,103,126,.2))", opacity: .78 },
      { filter: `drop-shadow(0 0 ${peak}px rgba(255,166,181,.88))`, opacity: 1 },
      { filter: "drop-shadow(0 0 3px rgba(255,103,126,.28))", opacity: .82 }
    ], { duration, easing: "ease-out" });
  } catch { /* The steady state animation remains available without Web Animations support. */ }
}

function pulseOrbForSpeechBoundary(event) {
  if (elements.orb.dataset.state !== "speaking") return;
  elements.orb.classList.add("voice-beat");
  if (voiceBeatTimer) window.clearTimeout(voiceBeatTimer);
  voiceBeatTimer = window.setTimeout(() => elements.orb.classList.remove("voice-beat"), 210);
  const charLength = Number(event?.charLength) || 3;
  pulseOrbFromLiveEvent("speech", 0.65 + Math.min(charLength, 12) / 18);
}

function setBusy(busy) {
  state.isStreaming = busy;
  elements.sendBtn.hidden = busy;
  elements.stopBtn.hidden = !busy;
  elements.userInput.disabled = false;
  $("#attachBtn").disabled = busy;
  $("#micBtn").disabled = busy;
  elements.userInput.placeholder = busy ? "KAIRO is thinking…" : "Message KAIRO…";
}

function addMessage(role, content, options = {}) {
  const message = document.createElement("article");
  message.className = `message ${role}${options.error ? " error-message" : ""}`;
  const label = document.createElement("span");
  label.className = "message-label";
  label.textContent = role === "user" ? "YOU" : "KAIRO";
  const text = document.createElement("div");
  text.className = "message-content";
  text.textContent = content;
  message.append(label, text);
  elements.chatMessages.append(message);
  elements.chatLayout.classList.add("has-messages");
  const hint = $("#welcomeHint");
  if (hint) hint.hidden = true;
  elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
  return { message, text };
}

function renderConversation(conversation) {
  elements.chatMessages.replaceChildren();
  if (!conversation?.messages?.length) {
    elements.chatLayout.classList.remove("has-messages");
    elements.heroTitle.innerHTML = 'A little more <em>intelligence.</em>';
    elements.heroSubtitle.textContent = "Your private assistant. Your space. Your pace.";
    const hint = document.createElement("div");
    hint.className = "welcome-hint";
    hint.id = "welcomeHint";
    hint.innerHTML = '<span class="hint-spark">✳</span><span>Ask a question, think something through, or give KAIRO a task.</span>';
    elements.chatMessages.append(hint);
    return;
  }
  elements.chatLayout.classList.add("has-messages");
  elements.heroTitle.innerHTML = 'Pick up where <em>you left off.</em>';
  elements.heroSubtitle.textContent = "Your conversation is ready to continue.";
  for (const item of conversation.messages) {
    if (item.role === "user" || item.role === "assistant") addMessage(item.role, item.content);
  }
}

function renderConversationList() {
  elements.conversationList.replaceChildren();
  if (!state.conversations.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.style.padding = "14px 8px";
    empty.style.border = "0";
    empty.textContent = "No conversations yet";
    elements.conversationList.append(empty);
    return;
  }

  for (const conversation of state.conversations) {
    const row = document.createElement("div");
    row.className = `conversation-item${conversation.id === state.conversationId ? " active" : ""}`;
    const open = document.createElement("button");
    open.type = "button";
    open.className = "conversation-item";
    open.style.flex = "1";
    open.style.minWidth = "0";
    open.innerHTML = '<span class="conversation-glyph">◌</span>';
    const name = document.createElement("span");
    name.className = "conversation-name";
    name.textContent = conversation.title || "New conversation";
    open.append(name);
    open.addEventListener("click", () => loadConversation(conversation.id));
    const remove = document.createElement("button");
    remove.className = "conversation-delete";
    remove.type = "button";
    remove.textContent = "×";
    remove.title = "Delete conversation";
    remove.setAttribute("aria-label", `Delete ${conversation.title || "conversation"}`);
    remove.addEventListener("click", async (event) => {
      event.stopPropagation();
      if (!window.confirm("Delete this conversation from this device?")) return;
      try {
        await api(`/api/conversations/${encodeURIComponent(conversation.id)}`, { method: "DELETE" });
        if (state.conversationId === conversation.id) startNewConversation(false);
        await fetchConversations();
        showToast("Conversation deleted.");
      } catch (error) { showToast(error.message, "error"); }
    });
    row.append(open, remove);
    elements.conversationList.append(row);
  }
}

async function fetchConversations() {
  try {
    const result = await api("/api/conversations");
    state.conversations = result.conversations || [];
    renderConversationList();
    return true;
  } catch (error) {
    console.error("[KAIRO] Could not load conversations:", error);
    showToast("Could not load conversation history.", "error");
    return false;
  }
}

async function loadConversation(id) {
  try {
    if (state.controller) {
      state.controller.abort();
      state.controller = null;
      setBusy(false);
    }
    stopListening();
    const result = await api(`/api/conversations/${encodeURIComponent(id)}`);
    state.conversationId = id;
    renderConversation(result.conversation);
    setOrbState("idle", "Conversation loaded");
    renderConversationList();
    showView("chat");
    elements.sidebar.classList.remove("open");
  } catch (error) { showToast(error.message, "error"); }
}

function startNewConversation(focus = true) {
  if (state.controller) state.controller.abort();
  state.controller = null;
  stopListening();
  window.speechSynthesis?.cancel();
  setBusy(false);
  state.conversationId = null;
  renderConversation(null);
  setOrbState("idle", "Ready when you are");
  elements.heroTitle.innerHTML = 'A little more <em>intelligence.</em>';
  elements.heroSubtitle.textContent = "Your private assistant. Your space. Your pace.";
  renderConversationList();
  showView("chat");
  if (focus) elements.userInput.focus();
  elements.sidebar.classList.remove("open");
}

function showView(name) {
  if (!viewLabels[name]) return;
  stopListening();
  state.currentView = name;
  $$('[data-panel]').forEach((panel) => {
    const active = panel.dataset.panel === name;
    panel.hidden = !active;
    panel.classList.toggle("active", active);
  });
  $$(".nav-item[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === name));
  $("#currentViewLabel").textContent = viewLabels[name];
  elements.sidebar.classList.remove("open");
  if (name === "memory") loadMemories();
  if (name === "notes") loadNotes();
  if (name === "tasks") loadTasks();
  if (name === "settings") refreshHealth();
}

function parseSseEvent(block) {
  const event = { type: "message", data: "" };
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) event.type = line.slice(6).trim();
    else if (line.startsWith("data:")) event.data += (event.data ? "\n" : "") + line.slice(5).trimStart();
  }
  return event;
}

async function streamChat(message) {
  const assistant = addMessage("assistant", "");
  const cursor = document.createElement("span");
  cursor.className = "message-cursor";
  assistant.text.append(cursor);
  let reply = "";
  let gotDone = false;
  const controller = new AbortController();
  state.controller = controller;

  try {
    const response = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, conversationId: state.conversationId }),
      signal: controller.signal
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || `KAIRO returned HTTP ${response.status}`);
    }
    if (!response.body) throw new Error("Your browser could not read the response stream.");

    setOrbState("thinking", "Thinking");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const separator = buffer.slice(boundary).match(/^\r?\n\r?\n/)[0];
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + separator.length);
        const event = parseSseEvent(block);
        if (!event.data) continue;
        let payload;
        try { payload = JSON.parse(event.data); } catch { continue; }

        if (event.type === "start") {
          state.conversationId = payload.conversationId;
          setOrbState("responding", "Responding");
          renderConversationList();
        } else if (event.type === "token") {
          reply += payload.token || "";
          pulseOrbFromLiveEvent("token", Math.min(1.2, 0.65 + (String(payload.token || "").length / 18)));
          assistant.text.textContent = reply;
          assistant.text.append(cursor);
          elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
          setOrbState("responding", "Responding");
        } else if (event.type === "done") {
          gotDone = true;
        } else if (event.type === "error") {
          throw new Error(payload.error || "KAIRO could not finish the response.");
        }
      }
    }
    cursor.remove();
    if (!gotDone) throw new Error(reply.trim()
      ? "The connection closed before KAIRO finished replying. Your partial response may be saved in history."
      : "KAIRO ended the stream without a response.");
    if (!reply.trim()) throw new Error("Ollama returned an empty response. Check that the selected model supports chat.");
    elements.heroSubtitle.textContent = state.voiceOutput ? "KAIRO is preparing your spoken reply." : "Ready for what’s next.";
    if (state.voiceOutput) speak(reply);
    await refreshHealth(false);
  } catch (error) {
    cursor.remove();
    const requestIsCurrent = state.controller === controller;
    if (error.name === "AbortError") {
      if (requestIsCurrent) {
        if (reply.trim()) assistant.text.textContent = `${reply}\n\n[Response stopped]`;
        else assistant.message.remove();
        elements.heroSubtitle.textContent = "You stopped this response. The conversation is ready to continue.";
        setOrbState("idle", "Response stopped");
      }
    } else if (requestIsCurrent) {
      assistant.message.classList.add("error-message");
      assistant.text.textContent = reply.trim() ? `${reply}\n\n${error.message}` : error.message;
      elements.heroSubtitle.textContent = "Check the local engine connection and try again.";
      setOrbState("error", "Connection issue");
      showToast(error.message, "error");
    }
  } finally {
    // A stopped conversation can finish after a new one has already started.
    // Only the active request is allowed to reset the shared controls/state.
    if (state.controller === controller) {
      setBusy(false);
      state.controller = null;
      if (elements.orb.dataset.state !== "error" && elements.orb.dataset.state !== "speaking") setOrbState("idle", "Ready when you are");
    }
    // Interrupted streams can still be saved by the server after the browser closes them.
    await fetchConversations();
  }
}

async function handleSend(event) {
  event?.preventDefault();
  if (state.isStreaming) return;
  const typedText = elements.userInput.value.trim();
  if (!typedText && !state.selectedFileText) return;
  const fileContext = state.selectedFileText ? `\n\n[Attached file: ${state.selectedFile.name}]\n${state.selectedFileText}` : "";
  const message = `${typedText}${fileContext}`.trim();
  if (message.length > 8000) {
    showToast("That message and attachment are too long. Shorten the text or choose a smaller file.", "error");
    return;
  }

  const visibleMessage = state.selectedFile ? `${typedText || "Please review this file."}\n\nAttached: ${state.selectedFile.name}` : typedText;
  elements.userInput.value = "";
  resizeComposer();
  addMessage("user", visibleMessage);
  clearAttachment();
  setBusy(true);
  setOrbState("thinking", "Thinking");
  elements.heroTitle.innerHTML = 'Ideas into <em>action.</em>';
  elements.heroSubtitle.textContent = "KAIRO is working through your request.";
  await streamChat(message);
}

function resizeComposer() {
  elements.userInput.style.height = "auto";
  elements.userInput.style.height = `${Math.min(elements.userInput.scrollHeight, 140)}px`;
}

function clearAttachment() {
  state.selectedFile = null;
  state.selectedFileText = "";
  elements.fileInput.value = "";
  elements.attachmentChip.hidden = true;
}

async function handleFileSelection(file) {
  if (!file) return;
  if (file.size > 64 * 1024) {
    showToast("For now, text attachments must be under 64 KB.", "error");
    return;
  }
  try {
    const content = await file.text();
    if (content.length > 6500) {
      showToast("That text file is too long. Keep it under 6,500 characters for one request.", "error");
      return;
    }
    state.selectedFile = file;
    state.selectedFileText = content;
    elements.attachmentName.textContent = file.name;
    elements.attachmentChip.hidden = false;
    elements.userInput.focus();
  } catch {
    showToast("KAIRO could not read that file as text.", "error");
  }
}

async function refreshHealth(showFeedback = true) {
  const label = $("#connectionLabel");
  const dot = $("#connectionDot");
  const sideDot = $("#sidebarStatusDot");
  const sideText = $("#sidebarStatusText");
  try {
    const health = await api("/api/health");
    state.health = health;
    const connected = health.ollama?.connected;
    const modelAvailable = health.ollama?.modelAvailable;
    const fullReady = connected && modelAvailable && health.localOnly;
    label.textContent = !health.localOnly ? "REMOTE ENDPOINT BLOCKED" : fullReady ? "LOCAL ENGINE READY" : connected ? "MODEL NOT FOUND" : "OLLAMA OFFLINE";
    dot.className = `status-dot ${fullReady ? "online" : "offline"}`;
    sideDot.className = `local-indicator ${fullReady ? "online" : "offline"}`;
    sideText.textContent = !health.localOnly ? "Remote endpoint blocked" : fullReady ? "Local engine ready" : connected ? "Model not found" : "Ollama unavailable";
    $("#sidebarModelText").textContent = `Ollama · ${health.model || "model unknown"}`;
    $("#settingsEndpoint").textContent = health.baseUrl;
    $("#settingsModel").textContent = health.model;
    $("#settingsConnection").textContent = !health.localOnly ? "Blocked · local Ollama only" : fullReady ? "Connected · model ready" : connected ? "Connected · model missing" : "Not connected";
    $("#footerModel").textContent = `OLLAMA / ${(health.model || "MODEL").toUpperCase()}`;
    if (showFeedback) showToast(!health.localOnly ? "Remote AI endpoints are blocked. KAIRO only uses local Ollama." : fullReady ? "Ollama and the selected model are ready." : connected ? "Ollama is running, but the selected model was not found." : "Could not reach local Ollama. Start Ollama and try again.", fullReady ? "success" : "error");
    return health;
  } catch (error) {
    label.textContent = "SERVER UNAVAILABLE";
    dot.className = "status-dot offline";
    sideDot.className = "local-indicator offline";
    sideText.textContent = "KAIRO server unavailable";
    $("#settingsConnection").textContent = "Server unavailable";
    if (showFeedback) showToast(error.message, "error");
    return null;
  }
}

async function loadMemories() {
  try {
    const { memories } = await api("/api/memory");
    $("#memoryCount").textContent = memories.length;
    $("#memorySummary").textContent = `${memories.length} saved ${memories.length === 1 ? "detail" : "details"}`;
    const list = $("#memoryList");
    list.replaceChildren();
    if (!memories.length) return appendEmpty(list, "No memories yet. Add something KAIRO should remember.");
    for (const memory of memories) {
      const item = document.createElement("div");
      item.className = "memory-item";
      const mark = document.createElement("span");
      mark.className = "memory-mark";
      mark.textContent = "⌘";
      const content = document.createElement("div");
      content.className = "memory-content";
      content.textContent = memory.content;
      const meta = document.createElement("span");
      meta.className = "item-meta";
      meta.textContent = new Date(memory.createdAt).toLocaleDateString();
      const remove = makeDeleteButton("Delete memory", async () => {
        await api(`/api/memory/${encodeURIComponent(memory.id)}`, { method: "DELETE" });
        await loadMemories();
        showToast("Memory deleted.");
      });
      item.append(mark, content, meta, remove);
      list.append(item);
    }
  } catch (error) { showToast(error.message, "error"); }
}

async function createMemory(event) {
  event.preventDefault();
  const input = $("#memoryInput");
  const content = input.value.trim();
  if (!content) return;
  try {
    await api("/api/memory", { method: "POST", body: JSON.stringify({ content }) });
    input.value = "";
    await loadMemories();
    showToast("Memory saved for future conversations.");
  } catch (error) { showToast(error.message, "error"); }
}

function appendEmpty(container, text) {
  const empty = document.createElement("div");
  empty.className = "empty-state";
  empty.textContent = text;
  container.append(empty);
}

function makeDeleteButton(label, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "delete-item";
  button.textContent = "×";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", async () => {
    try { await handler(); } catch (error) { showToast(error.message, "error"); }
  });
  return button;
}

async function loadNotes() {
  try {
    const { notes } = await api("/api/notes");
    $("#notesSummary").textContent = `${notes.length} ${notes.length === 1 ? "note" : "notes"}`;
    const list = $("#notesList");
    list.replaceChildren();
    if (!notes.length) return appendEmpty(list, "Your saved notes will appear here.");
    for (const note of notes) {
      const card = document.createElement("article");
      card.className = "note-card";
      const title = document.createElement("h3");
      title.textContent = note.title;
      const body = document.createElement("p");
      body.textContent = note.content;
      const footer = document.createElement("footer");
      const date = document.createElement("span");
      date.textContent = new Date(note.updatedAt).toLocaleDateString();
      const actions = document.createElement("span");
      actions.className = "note-actions";
      const edit = document.createElement("button");
      edit.className = "text-action";
      edit.type = "button";
      edit.textContent = "Edit";
      edit.addEventListener("click", () => {
        state.editingNoteId = note.id;
        $("#noteTitle").value = note.title;
        $("#noteContent").value = note.content;
        $("#noteModeLabel").textContent = "EDITING NOTE";
        $("#saveNoteBtn").innerHTML = 'Update note <span>↗</span>';
        $("#noteTitle").focus();
        $("#notesPanel").scrollTo({ top: 0, behavior: state.reduceMotion ? "auto" : "smooth" });
      });
      const remove = makeDeleteButton("Delete note", async () => {
        await api(`/api/notes/${encodeURIComponent(note.id)}`, { method: "DELETE" });
        if (state.editingNoteId === note.id) resetNoteEditor();
        await loadNotes();
        showToast("Note deleted.");
      });
      actions.append(edit, remove);
      footer.append(date, actions);
      card.append(title, body, footer);
      list.append(card);
    }
  } catch (error) { showToast(error.message, "error"); }
}

function resetNoteEditor() {
  state.editingNoteId = null;
  $("#noteTitle").value = "";
  $("#noteContent").value = "";
  $("#noteModeLabel").textContent = "LOCAL DRAFT";
  $("#saveNoteBtn").innerHTML = 'Save note <span>↗</span>';
}

async function saveNote(event) {
  event.preventDefault();
  const title = $("#noteTitle").value.trim() || "Untitled note";
  const content = $("#noteContent").value.trim();
  if (!content) return showToast("Write something before saving the note.", "error");
  try {
    if (state.editingNoteId) {
      await api(`/api/notes/${encodeURIComponent(state.editingNoteId)}`, { method: "PUT", body: JSON.stringify({ title, content }) });
      showToast("Note updated.");
    } else {
      await api("/api/notes", { method: "POST", body: JSON.stringify({ title, content }) });
      showToast("Note saved.");
    }
    resetNoteEditor();
    await loadNotes();
  } catch (error) { showToast(error.message, "error"); }
}

async function loadTasks() {
  try {
    const { tasks } = await api("/api/tasks");
    const openCount = tasks.filter((task) => !task.completed).length;
    $("#taskCount").textContent = openCount;
    $("#tasksSummary").textContent = `${openCount} open · ${tasks.length - openCount} completed`;
    const list = $("#tasksList");
    list.replaceChildren();
    if (!tasks.length) return appendEmpty(list, "Nothing on the list. Enjoy the rare moment.");
    for (const task of tasks) {
      const row = document.createElement("div");
      row.className = `task-item${task.completed ? " completed" : ""}`;
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "task-check";
      checkbox.checked = Boolean(task.completed);
      checkbox.setAttribute("aria-label", `Mark ${task.title} ${task.completed ? "open" : "completed"}`);
      checkbox.addEventListener("change", async () => {
        try { await api(`/api/tasks/${encodeURIComponent(task.id)}`, { method: "PATCH", body: JSON.stringify({ completed: checkbox.checked }) }); await loadTasks(); }
        catch (error) { checkbox.checked = !checkbox.checked; showToast(error.message, "error"); }
      });
      const title = document.createElement("span");
      title.className = "task-title";
      title.textContent = task.title;
      const meta = document.createElement("span");
      meta.className = "item-meta";
      meta.textContent = new Date(task.createdAt).toLocaleDateString();
      const remove = makeDeleteButton("Delete task", async () => {
        await api(`/api/tasks/${encodeURIComponent(task.id)}`, { method: "DELETE" });
        await loadTasks();
        showToast("Task removed.");
      });
      row.append(checkbox, title, meta, remove);
      list.append(row);
    }
  } catch (error) { showToast(error.message, "error"); }
}

async function createTask(event) {
  event.preventDefault();
  const input = $("#taskInput");
  const title = input.value.trim();
  if (!title) return;
  try {
    await api("/api/tasks", { method: "POST", body: JSON.stringify({ title }) });
    input.value = "";
    await loadTasks();
    showToast("Task added.");
  } catch (error) { showToast(error.message, "error"); }
}

async function clearCompletedTasks() {
  try {
    const { tasks } = await api("/api/tasks");
    const completed = tasks.filter((task) => task.completed);
    await Promise.all(completed.map((task) => api(`/api/tasks/${encodeURIComponent(task.id)}`, { method: "DELETE" })));
    await loadTasks();
    showToast(completed.length ? "Completed tasks cleared." : "No completed tasks to clear.");
  } catch (error) { showToast(error.message, "error"); }
}

function stopListening() {
  if (!state.speechRecognition) return;
  const recognition = state.speechRecognition;
  state.speechRecognition = null;
  elements.micBtn.setAttribute("aria-pressed", "false");
  elements.micBtn.title = "Voice input";
  try { recognition.stop(); } catch { /* The recognition session may already have ended. */ }
}

function getSpeechRecognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function toggleMicrophone() {
  if (state.isStreaming) return;
  const Recognition = getSpeechRecognition();
  if (!Recognition) {
    showToast("Voice input is not supported in this browser. Try a Chromium-based browser.", "error");
    return;
  }
  if (state.speechRecognition) {
    state.speechRecognition.stop();
    state.speechRecognition = null;
    return;
  }
  const recognition = new Recognition();
  let finalTranscript = elements.userInput.value.trim();
  recognition.lang = navigator.language || "en-US";
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.onstart = () => {
    elements.micBtn.setAttribute("aria-pressed", "true");
    elements.micBtn.title = "Stop voice input";
    setOrbState("listening", "Listening");
  };
  recognition.onresult = (event) => {
    let finalText = "";
    let interimText = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const part = event.results[index][0].transcript;
      if (event.results[index].isFinal) finalText += part;
      else interimText += part;
    }
    if (finalText) finalTranscript = [finalTranscript, finalText].filter(Boolean).join(" ").trim();
    elements.userInput.value = [finalTranscript, interimText].filter(Boolean).join(" ").trim();
    resizeComposer();
  };
  recognition.onerror = (event) => {
    if (event.error !== "aborted" && event.error !== "no-speech") showToast(`Microphone: ${event.error}. Check browser permissions.`, "error");
  };
  recognition.onend = () => {
    state.speechRecognition = null;
    elements.micBtn.setAttribute("aria-pressed", "false");
    elements.micBtn.title = "Voice input";
    elements.userInput.dataset.beforeVoice = "";
    if (!state.isStreaming) {
      const hasDraft = Boolean(elements.userInput.value.trim());
      setOrbState(hasDraft ? "typing" : "idle", hasDraft ? "Message ready" : "Ready when you are");
    }
  };
  elements.userInput.dataset.beforeVoice = elements.userInput.value.trim();
  state.speechRecognition = recognition;
  try { recognition.start(); }
  catch (error) { state.speechRecognition = null; showToast(error.message, "error"); }
}

function getSelectedVoice() {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const selectedName = $("#voiceSelect").value;
  return voices.find((voice) => voice.name === selectedName) || voices.find((voice) => voice.lang === navigator.language) || null;
}

function speak(text, force = false) {
  if ((!state.voiceOutput && !force) || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text.slice(0, 5000));
  const voice = getSelectedVoice();
  if (voice) utterance.voice = voice;
  utterance.rate = 1;
  utterance.pitch = 0.96;
  utterance.onstart = () => {
    elements.heroSubtitle.textContent = "KAIRO is speaking your reply.";
    setOrbState("speaking", "Speaking");
  };
  // Browser speech synthesis exposes real playback boundaries in supporting browsers,
  // but does not expose its rendered audio waveform or output amplitude.
  utterance.onboundary = (event) => pulseOrbForSpeechBoundary(event);
  utterance.onpause = () => elements.orb.classList.remove("voice-beat");
  utterance.onresume = () => pulseOrbForSpeechBoundary({ charLength: 4 });
  utterance.onend = () => {
    if (!state.isStreaming) {
      elements.heroSubtitle.textContent = "Ready for what’s next.";
      setOrbState("idle", "Ready when you are");
    }
  };
  utterance.onerror = (event) => {
    elements.orb.classList.remove("voice-beat");
    if (event.error !== "interrupted") {
      showToast("Speech output could not start.", "error");
      if (!state.isStreaming) setOrbState("idle", "Ready when you are");
    }
  };
  window.speechSynthesis.speak(utterance);
}

function setVoiceOutput(enabled) {
  state.voiceOutput = enabled;
  $("#voiceOutputBtn").setAttribute("aria-pressed", String(enabled));
  $("#voiceOutputBtn span:last-child").textContent = enabled ? "Voice on" : "Voice off";
  $("#voiceSwitch").setAttribute("aria-checked", String(enabled));
  if (!enabled && window.speechSynthesis) {
    window.speechSynthesis.cancel();
    if (elements.orb.dataset.state === "speaking") {
      elements.heroSubtitle.textContent = "Ready for what’s next.";
      setOrbState("idle", "Ready when you are");
    }
  }
  try { localStorage.setItem("kairo.voiceOutput", String(enabled)); } catch { /* Storage may be disabled. */ }
}

function populateVoices() {
  if (!window.speechSynthesis) return;
  const select = $("#voiceSelect");
  let previous = select.value;
  try { previous = previous || localStorage.getItem("kairo.voiceName") || ""; } catch { /* Keep the system default. */ }
  const voices = window.speechSynthesis.getVoices();
  select.replaceChildren(new Option("System default", ""));
  for (const voice of voices) {
    if (!voice.lang) continue;
    select.add(new Option(`${voice.name} · ${voice.lang}`, voice.name));
  }
  if (voices.some((voice) => voice.name === previous)) select.value = previous;
}

function setReducedMotion(enabled) {
  state.reduceMotion = enabled;
  document.documentElement.classList.toggle("reduce-motion", enabled);
  $("#motionSwitch").setAttribute("aria-checked", String(enabled));
  try { localStorage.setItem("kairo.reduceMotion", String(enabled)); } catch { /* Storage may be disabled. */ }
}

function bindEvents() {
  elements.composerForm.addEventListener("submit", handleSend);
  elements.userInput.addEventListener("input", () => {
    resizeComposer();
    if (state.isStreaming || state.speechRecognition) return;
    setOrbState(elements.userInput.value.trim() ? "typing" : "idle", elements.userInput.value.trim() ? "Message ready" : "Ready when you are");
  });
  elements.userInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSend(event);
    }
  });
  $("#newChatBtn").addEventListener("click", () => startNewConversation());
  $$(".nav-item[data-view]").forEach((button) => button.addEventListener("click", () => showView(button.dataset.view)));
  $("#refreshConversations").addEventListener("click", fetchConversations);
  $("#refreshHealthBtn").addEventListener("click", () => refreshHealth(true));
  $("#settingsHealthBtn").addEventListener("click", () => refreshHealth(true));
  $("#stopBtn").addEventListener("click", () => state.controller?.abort());
  $("#attachBtn").addEventListener("click", () => elements.fileInput.click());
  elements.fileInput.addEventListener("change", () => handleFileSelection(elements.fileInput.files?.[0]));
  $("#removeAttachmentBtn").addEventListener("click", clearAttachment);
  $("#micBtn").addEventListener("click", toggleMicrophone);
  $("#voiceOutputBtn").addEventListener("click", () => setVoiceOutput(!state.voiceOutput));
  $("#voiceSwitch").addEventListener("click", () => setVoiceOutput(!state.voiceOutput));
  $("#voiceSelect").addEventListener("change", (event) => {
    try { localStorage.setItem("kairo.voiceName", event.target.value); } catch { /* The voice still works for this session. */ }
  });
  $("#motionSwitch").addEventListener("click", () => setReducedMotion(!state.reduceMotion));
  $("#memoryForm").addEventListener("submit", createMemory);
  $("#noteForm").addEventListener("submit", saveNote);
  $("#taskForm").addEventListener("submit", createTask);
  $("#clearCompletedBtn").addEventListener("click", clearCompletedTasks);
  $("#mobileMenuBtn").addEventListener("click", () => elements.sidebar.classList.toggle("open"));
  $("#aboutBtn").addEventListener("click", () => $("#aboutDialog").showModal());
  $("#closeAboutBtn").addEventListener("click", () => $("#aboutDialog").close());
  $("#aboutDialog").addEventListener("click", (event) => { if (event.target === $("#aboutDialog")) $("#aboutDialog").close(); });
  $("#testVoiceBtn").addEventListener("click", () => {
    if (!window.speechSynthesis) return showToast("Speech output is not supported in this browser.", "error");
    speak("KAIRO voice output is ready.", true);
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      startNewConversation();
    }
    if (event.key === "Escape") elements.sidebar.classList.remove("open");
  });
}

async function init() {
  bindEvents();
  try {
    state.voiceOutput = localStorage.getItem("kairo.voiceOutput") === "true";
    state.reduceMotion = localStorage.getItem("kairo.reduceMotion") === "true";
  } catch { /* Continue with in-memory defaults. */ }
  setVoiceOutput(state.voiceOutput);
  setReducedMotion(state.reduceMotion);
  if (!getSpeechRecognition()) $("#micBtn").title = "Voice input is not supported in this browser";
  if (!window.speechSynthesis) $("#testVoiceBtn").disabled = true;
  if (window.speechSynthesis) {
    populateVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", populateVoices);
  }

  await Promise.all([fetchConversations(), refreshHealth(false)]);
  if (state.conversations.length) await loadConversation(state.conversations[0].id);
  else renderConversation(null);
  await Promise.all([loadMemories(), loadTasks()]);
}

init().catch((error) => {
  console.error("[KAIRO] Startup failed:", error);
  showToast("KAIRO could not finish loading. Check the server terminal.", "error");
});
