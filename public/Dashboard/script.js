"use strict";
/* ==========================================================================
   SOHIFY — WEB PLAYER
    1. Helpers                 7. Router
    2. Session & API           8. Player engine
    3. State & settings        9. Player UI sync
    4. Toasts, menus, dialogs 10. Queue & now playing
    5. Data & actions         11. Speed & sleep timer
    6. Rendering & Admin Hub  12. Song, playlist & account dialogs
                              13. Events, keyboard & start-up
   ========================================================================== */

/* ==========================================================================
   1. HELPERS
   ========================================================================== */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function parseDur(str) {
    if (!str || !/^\d+(:\d{1,2}){1,2}$/.test(str)) return 0;
    return str.split(":").map(Number).reduce((acc, n) => acc * 60 + n, 0);
}

function fmtTotal(sec) {
    if (!sec) return "";
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h) return `${h} hr ${m} min`;
    if (m) return `${m} min`;
    return `${Math.round(sec)} sec`;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function debounce(fn, ms) {
    let t;
    return (...args) => {
        clearTimeout(t);
        t = setTimeout(() => fn(...args), ms);
    };
}

function shuffled(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function initials(name) {
    return String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
}

function greetingText() {
    const h = new Date().getHours();
    return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

const DEFAULT_COVER =
    "data:image/svg+xml," +
    encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a2540"/><stop offset="1" stop-color="#1a1726"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><path d="M42 30v30.5a9 9 0 1 0 5 8V42l18-4v15.5a9 9 0 1 0 5 8V25z" fill="#6f6890"/></svg>`
    );

const coverOf = (song) => (song && song.cover) || DEFAULT_COVER;

async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            /* fall back to execCommand */
        }
    }
    try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
    } catch {
        return false;
    }
}

/* ==========================================================================
   2. SESSION & API
   ========================================================================== */
const SESSION_KEYS = [
    "sohify_token",
    "sohify_user",
    "sohify_username",
    "sohify_user_id",
    "sohify_is_admin",
    "sohify_is_artist",
    "sohify_avatar",
    "sohify_remember_me",
    "sohify_remember_expires_at",
    "sohify_remember_email"
];

const sessionStore = () => (localStorage.getItem("sohify_token") ? localStorage : sessionStorage);
const sessionGet = (key) => sessionStorage.getItem(key) || localStorage.getItem(key) || "";
const sessionSet = (key, value) => {
    sessionStorage.setItem(key, value);
    if (localStorage.getItem("sohify_remember_me") === "true" || localStorage.getItem("sohify_token")) {
        localStorage.setItem(key, value);
    }
};

function clearSession() {
    SESSION_KEYS.forEach((k) => {
        localStorage.removeItem(k);
        sessionStorage.removeItem(k);
    });
}

function purgeExpiredRememberedSession() {
    const expiresRaw = localStorage.getItem("sohify_remember_expires_at");
    if (!expiresRaw) return false;
    const expiresAt = Number(expiresRaw);
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
        clearSession();
        return true;
    }
    return false;
}

function goToLogin(expired, restrictedMessage = "") {
    if (restrictedMessage) {
        try {
            sessionStorage.setItem("sohify_auth_notice", restrictedMessage);
        } catch {}
    }
    const next = encodeURIComponent(location.pathname + location.hash);
    const flags = `${expired ? "expired=1&" : ""}${restrictedMessage ? "restricted=1&" : ""}`;
    location.href = `/Login?${flags}next=${next}`;
}

async function verifyAndSyncSession() {
    const token = sessionGet("sohify_token");
    const hadSession = Boolean(localStorage.getItem("sohify_remember_me") === "true" || (token && token.includes(".")));

    try {
        const res = await fetch("/api/users/session", {
            credentials: "same-origin",
            headers: token && token.includes(".") ? { Authorization: `Bearer ${token}` } : {}
        });

        if (res.ok) {
            const payload = await res.json().catch(() => ({}));
            if (payload.authenticated && payload.data) {
                const u = payload.data;
                const name = u.name || u.email.split("@")[0];
                state.user = {
                    id: String(u.id),
                    name,
                    email: u.email,
                    isAdmin: Boolean(u.isAdmin),
                    isArtist: Boolean(u.isArtist),
                    avatar: u.avatarUrl || sessionGet("sohify_avatar") || ""
                };

                sessionStorage.setItem("sohify_user", u.email);
                sessionStorage.setItem("sohify_username", name);
                sessionStorage.setItem("sohify_user_id", String(u.id));
                sessionStorage.setItem("sohify_is_admin", String(Boolean(u.isAdmin)));
                sessionStorage.setItem("sohify_is_artist", String(Boolean(u.isArtist)));
                if (u.avatarUrl) sessionStorage.setItem("sohify_avatar", u.avatarUrl);

                if (payload.rememberMe) {
                    localStorage.setItem("sohify_user", u.email);
                    localStorage.setItem("sohify_username", name);
                    localStorage.setItem("sohify_user_id", String(u.id));
                    localStorage.setItem("sohify_is_admin", String(Boolean(u.isAdmin)));
                    localStorage.setItem("sohify_is_artist", String(Boolean(u.isArtist)));
                    if (u.avatarUrl) localStorage.setItem("sohify_avatar", u.avatarUrl);
                    localStorage.setItem("sohify_remember_me", "true");
                    localStorage.setItem("sohify_remember_email", u.email);
                    if (payload.expiresAt) localStorage.setItem("sohify_remember_expires_at", String(payload.expiresAt));
                }
            }
        } else if (res.status === 401 || res.status === 403) {
            const errData = await res.json().catch(() => ({}));
            if (hadSession || errData.restricted) {
                clearSession();
                state.user = null;
                if (errData.restricted) {
                    goToLogin(false, errData.message || "Your account has been restricted.");
                } else {
                    toast("Session expired. Please sign in again.");
                }
            }
        }
    } catch {
        /* keep offline/cached client user gracefully */
    }
}

async function api(path, { method = "GET", json, body } = {}) {
    const headers = {};
    const token = sessionGet("sohify_token");
    if (token && token.includes(".")) headers.Authorization = `Bearer ${token}`;
    if (json !== undefined) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(json);
    }

    let res;
    try {
        res = await fetch(`/api${path}`, { method, credentials: "same-origin", headers, body });
    } catch {
        throw Object.assign(new Error("Can't reach the server. Check your connection."), { network: true });
    }
    const data = await res.json().catch(() => ({}));
    if ((res.status === 401 || res.status === 403) && data.authError) {
        clearSession();
        goToLogin(!data.restricted, data.restricted ? data.message : "");
        throw new Error(data.message);
    }
    if (!res.ok) throw Object.assign(new Error(data.message || `Request failed (${res.status})`), { field: data.field, status: res.status });
    return data;
}

function apiUpload(method, path, formData, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, `/api${path}`);
        xhr.withCredentials = true;
        const token = sessionGet("sohify_token");
        if (token && token.includes(".")) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
        xhr.onload = () => {
            let data = {};
            try {
                data = JSON.parse(xhr.responseText);
            } catch {}
            if ((xhr.status === 401 || xhr.status === 403) && data.authError) {
                clearSession();
                goToLogin(!data.restricted, data.restricted ? data.message : "");
                return reject(new Error(data.message));
            }
            if (xhr.status >= 200 && xhr.status < 300) resolve(data);
            else reject(new Error(data.message || `Upload failed (${xhr.status})`));
        };
        xhr.onerror = () => reject(new Error("Upload failed. Check your connection."));
        xhr.send(formData);
    });
}

/* ==========================================================================
   3. STATE & SETTINGS
   ========================================================================== */
const state = {
    user: null,
    songs: new Map(),
    catalog: [],
    likedOrder: [],
    liked: new Set(),
    recent: [],
    localIds: new Set(),
    playlists: [],
    external: new Map(),
    route: { name: "home" },
    activeMood: "all",
    lists: {},
    loaded: false
};

const adminState = {
    stats: null,
    songs: [],
    users: [],
    tab: "songs",
    songFilter: "all",
    userFilter: "all",
    songQuery: "",
    userQuery: "",
    loading: false,
    loaded: false
};

const SETTINGS_KEY = "sohify_player";
const settings = Object.assign(
    { volume: 0.8, muted: false, shuffle: false, repeat: "off", speed: 1, lastId: null },
    (() => {
        try {
            return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
        } catch {
            return {};
        }
    })()
);
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

const isLoggedIn = () => !!state.user;
const isPublicCatalogSong = (s) => !!(s && !s.isPrivate && s.verificationStatus === "approved");
const canDeletePrivateSong = (song) => !!(state.user && song && song.isPrivate && (song.uploadedBy === state.user.id || state.localIds.has(song.id)));
const canDeleteSong = (song) => !!(state.user && song && (canDeletePrivateSong(song) || (!song.isPrivate && state.user.isAdmin)));
const canEditPublicSong = (song) => !!(state.user && state.user.isAdmin && song && !song.isPrivate);
const myUploads = () => (state.user ? state.catalog.filter((id) => {
    const s = state.songs.get(id);
    return s && (s.uploadedBy === state.user.id || state.localIds.has(id) || (s.isPrivate && !s.uploadedBy));
}) : []);

function mapSong(s) {
    const priv = !!s.isPrivate;
    return {
        id: String(s._id || s.id),
        title: s.title || "Untitled",
        artist: s.artist || "Unknown artist",
        album: s.album || "",
        duration: s.duration && s.duration !== "--:--" ? s.duration : "",
        cover: s.coverUrl || "",
        src: s.audioUrl,
        isPrivate: priv,
        verificationStatus: priv ? "approved" : (s.verificationStatus || "approved"),
        rejectionReason: s.rejectionReason || "",
        uploadedBy: s.uploadedBy ? String(s.uploadedBy._id || s.uploadedBy.id || s.uploadedBy) : null
    };
}

function mapPlaylist(p, owner) {
    return {
        id: String(p._id),
        name: p.name,
        description: p.description || "",
        isPrivate: p.isPrivate !== false,
        coverUrl: p.coverUrl || "",
        songs: (p.songs || []).map((s) => String(s._id || s)),
        owner: owner || null
    };
}

/* ==========================================================================
   4. TOASTS, MENUS, DIALOGS
   ========================================================================== */
function toast(message, { type = "info", action } = {}) {
    const el = document.createElement("div");
    el.className = `toast ${type === "error" ? "error" : ""}`;
    el.setAttribute("role", type === "error" ? "alert" : "status");
    el.innerHTML = `<span>${esc(message)}</span>`;
    if (action) {
        const btn = document.createElement("button");
        btn.className = "toast-action";
        btn.textContent = action.label;
        btn.addEventListener("click", () => {
            action.onClick();
            el.remove();
        });
        el.appendChild(btn);
    }
    const box = $("#toasts");
    $$(".toast", box).forEach((t) => t.textContent.startsWith(message) && t.remove());
    while (box.children.length >= 2) box.firstElementChild.remove();
    box.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    setTimeout(() => {
        el.classList.remove("show");
        setTimeout(() => el.remove(), 250);
    }, action ? 5000 : 3000);
}

function requireLogin(reason = "Log in to do that") {
    if (isLoggedIn()) return true;
    toast(reason, { action: { label: "Log in", onClick: () => goToLogin(false) } });
    return false;
}

/* ---- Popover menu -------------------------------------------------------- */
const menuEl = $("#menu");
let menuState = null;

function openMenu(items, anchor, { onClose, align = "end" } = {}) {
    closeMenu();
    menuEl.innerHTML = items
        .map((it, i) => {
            if (it === "sep") return `<div class="menu-sep" role="separator"></div>`;
            if (it.title) return `<div class="menu-title">${esc(it.title)}</div>`;
            if (it.html) return it.html;
            const cls = ["menu-item", it.danger && "danger", it.checked && "is-checked"].filter(Boolean).join(" ");
            const icon = it.icon ? `<i class="fa-solid ${it.icon}"></i>` : "";
            return it.href
                ? `<a class="${cls}" role="menuitem" href="${esc(it.href)}" ${it.external ? 'target="_blank" rel="noopener"' : ""} data-i="${i}">${icon}<span>${esc(it.label)}</span></a>`
                : `<button class="${cls}" role="menuitem" data-i="${i}">${icon}<span>${esc(it.label)}</span></button>`;
        })
        .join("");
    menuEl.hidden = false;

    const mw = menuEl.offsetWidth;
    const mh = menuEl.offsetHeight;
    let x, y;
    if (anchor instanceof Element) {
        const r = anchor.getBoundingClientRect();
        x = align === "end" ? r.right - mw : r.left;
        y = r.bottom + 6;
        if (y + mh > innerHeight - 8) y = r.top - mh - 6;
        anchor.setAttribute("aria-expanded", "true");
    } else {
        x = anchor.x;
        y = anchor.y;
        if (y + mh > innerHeight - 8) y = anchor.y - mh;
    }
    menuEl.style.left = `${Math.max(8, Math.min(x, innerWidth - mw - 8))}px`;
    menuEl.style.top = `${Math.max(8, Math.min(y, innerHeight - mh - 8))}px`;

    menuState = { items, anchor, onClose };
    menuEl.querySelector(".menu-item")?.focus({ preventScroll: true });
}

function closeMenu() {
    if (!menuState) return;
    const { anchor, onClose } = menuState;
    menuState = null;
    menuEl.hidden = true;
    if (anchor instanceof Element) anchor.setAttribute("aria-expanded", "false");
    onClose?.();
}

menuEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-i]");
    if (!btn || !menuState) return;
    const item = menuState.items[Number(btn.dataset.i)];
    if (item.href) return closeMenu();
    closeMenu();
    item.onSelect?.();
});

menuEl.addEventListener("keydown", (e) => {
    const items = $$(".menu-item", menuEl);
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") items[(i + 1) % items.length]?.focus();
    else if (e.key === "ArrowUp") items[(i - 1 + items.length) % items.length]?.focus();
    else if (e.key === "Tab") closeMenu();
    else return;
    e.preventDefault();
});

document.addEventListener("pointerdown", (e) => {
    if (menuState && !menuEl.contains(e.target) && !(menuState.anchor instanceof Element && menuState.anchor.contains(e.target))) closeMenu();
});
window.addEventListener("resize", closeMenu);
document.addEventListener("scroll", closeMenu, true);

/* ---- Dialogs -------------------------------------------------------------- */
function openDialog(dlg) {
    closeMenu();
    if (!dlg.open) dlg.showModal();
}
function closeDialog(dlg) {
    if (dlg.open) dlg.close();
}

$$("dialog.modal").forEach((dlg) => {
    dlg.addEventListener("click", (e) => {
        if (e.target === dlg) closeDialog(dlg);
        if (e.target.closest("[data-close]")) closeDialog(dlg);
    });
});

function confirmDialog({ title, message, confirmText = "Confirm", danger = false }) {
    const dlg = $("#confirmDialog");
    $("#confirmTitle").textContent = title;
    $("#confirmText").textContent = message || "";
    const ok = $("#confirmOk");
    ok.textContent = confirmText;
    ok.className = `btn ${danger ? "btn-danger" : "btn-primary"}`;
    dlg.returnValue = "";
    openDialog(dlg);
    ok.focus();
    return new Promise((resolve) => dlg.addEventListener("close", () => resolve(dlg.returnValue === "ok"), { once: true }));
}

/* ==========================================================================
   5. DATA & ACTIONS
   ========================================================================== */
async function loadData() {
    const songQuery = isLoggedIn() ? `?userId=${encodeURIComponent(state.user.id)}` : "";
    const songs = await api(`/songs${songQuery}`);
    state.songs.clear();
    state.catalog = [];
    songs.forEach((s) => {
        const song = mapSong(s);
        state.songs.set(song.id, song);
        state.catalog.push(song.id);
    });

    if (isLoggedIn()) {
        const lib = await api(`/users/${state.user.id}/library`);
        state.likedOrder = (lib.likedSongs || []).map(String);
        state.liked = new Set(state.likedOrder);
        state.recent = (lib.recentSongs || []).map(String);
        const localSet = new Set((lib.localSongs || []).map(String));
        state.localIds = localSet;
        state.songs.forEach((s) => {
            if (localSet.has(s.id)) s.isPrivate = true;
        });
        state.playlists = (lib.playlists || []).filter(Boolean).map((p) =>
            mapPlaylist(p, { name: state.user.name, avatar: lib.avatarUrl || state.user.avatar, isMe: true })
        );
        if (lib.avatarUrl && lib.avatarUrl !== state.user.avatar) {
            state.user.avatar = lib.avatarUrl;
            sessionSet("sohify_avatar", lib.avatarUrl);
            renderAccount();
        }
    }
    state.loaded = true;
}

const findPlaylist = (id) => state.playlists.find((p) => p.id === id) || state.external.get(id) || null;
const isMyPlaylist = (pl) => !!pl && state.playlists.includes(pl);
const playlistSongs = (pl) => pl.songs.filter((id) => state.songs.has(id));
const totalDuration = (ids) => ids.reduce((sum, id) => sum + parseDur(state.songs.get(id)?.duration), 0);

function playlistCover(pl) {
    if (pl.coverUrl) return pl.coverUrl;
    const first = playlistSongs(pl)[0];
    return first ? coverOf(state.songs.get(first)) : DEFAULT_COVER;
}

async function toggleLike(id) {
    if (!requireLogin("Log in to save songs you like")) return;
    const wasLiked = state.liked.has(id);
    setLiked(id, !wasLiked);
    try {
        const res = await api(`/users/${state.user.id}/like`, { method: "POST", json: { songId: id } });
        if (res.liked !== !wasLiked) setLiked(id, res.liked);
        toast(res.liked ? "Added to Liked songs" : "Removed from Liked songs");
    } catch (err) {
        setLiked(id, wasLiked);
        toast(err.message, { type: "error" });
    }
}

function setLiked(id, liked) {
    if (liked) {
        state.liked.add(id);
        if (!state.likedOrder.includes(id)) state.likedOrder.push(id);
    } else {
        state.liked.delete(id);
        state.likedOrder = state.likedOrder.filter((x) => x !== id);
    }
    syncLikes();
    renderSidebar();
    if (state.route.name === "liked" || state.route.name === "home") renderView({ keepScroll: true });
}

async function togglePlaylistSong(plId, songId, { silent = false } = {}) {
    if (!requireLogin("Log in to edit playlists")) return null;
    const pl = findPlaylist(plId);
    if (!pl) return null;
    try {
        const res = await api(`/playlists/${plId}/toggle-song`, {
            method: "PUT",
            json: { songId, userId: state.user.id }
        });
        pl.songs = (res.songs || []).map(String);
        if (!silent) toast(res.added ? `Added to ${pl.name}` : `Removed from ${pl.name}`);
        renderSidebar();
        if (state.route.name === "playlist" && state.route.id === plId) renderView({ keepScroll: true });
        return res.added;
    } catch (err) {
        toast(err.message, { type: "error" });
        return null;
    }
}

async function createPlaylist(name) {
    const raw = await api(`/users/${state.user.id}/playlists`, { method: "POST", json: { name } });
    const pl = mapPlaylist(raw, { name: state.user.name, avatar: state.user.avatar, isMe: true });
    state.playlists.push(pl);
    renderSidebar();
    return pl;
}

async function deletePlaylist(pl) {
    const ok = await confirmDialog({
        title: `Delete "${pl.name}"?`,
        message: "This removes the playlist for good. The songs themselves stay in Sohify.",
        confirmText: "Delete",
        danger: true
    });
    if (!ok) return;
    try {
        await api(`/playlists/${pl.id}?userId=${encodeURIComponent(state.user.id)}`, { method: "DELETE" });
        state.playlists = state.playlists.filter((p) => p !== pl);
        renderSidebar();
        toast("Playlist deleted");
        if (state.route.name === "playlist" && state.route.id === pl.id) navigate("#/");
    } catch (err) {
        toast(err.message, { type: "error" });
    }
}

async function setPlaylistPrivacy(pl, isPrivate) {
    const fd = new FormData();
    fd.append("userId", state.user.id);
    fd.append("isPrivate", String(isPrivate));
    const raw = await api(`/playlists/${pl.id}`, { method: "PUT", body: fd });
    pl.isPrivate = raw.isPrivate !== false;
    renderSidebar();
    if (state.route.name === "playlist" && state.route.id === pl.id) renderView({ keepScroll: true });
}

async function sharePlaylist(pl) {
    if (pl.isPrivate) {
        const ok = await confirmDialog({
            title: "Make this playlist public?",
            message: "Sharing makes this playlist easy for anyone with the link to view and play.",
            confirmText: "Make public & copy link"
        });
        if (!ok) return;
        try {
            await setPlaylistPrivacy(pl, false);
        } catch (err) {
            return toast(err.message, { type: "error" });
        }
    }
    const link = `${location.origin}/Dashboard?playlist=${pl.id}`;
    toast((await copyText(link)) ? "Playlist link copied to clipboard" : "Couldn't copy the link");
}

const delSongDlg = $("#deleteSongDialog");
let pendingDeleteSong = null;

function openDeleteSongDialog(song) {
    if (!state.user) return requireLogin("Log in to manage songs");
    if (!song) return;
    if (!canDeleteSong(song)) {
        return toast(
            song.isPrivate
                ? "Private vault songs can only be deleted by their owner."
                : "Access restricted to administrators",
            { type: "error" }
        );
    }

    pendingDeleteSong = song;
    $("#delSongCover").src = coverOf(song);
    $("#delSongTitle").textContent = song.title || "Untitled";
    $("#delSongArtist").textContent = song.artist || "Unknown artist";
    $("#delSongType").textContent = song.isPrivate ? "Private vault" : "Public catalog";
    $("#delSongConfirmText").textContent = song.isPrivate
        ? "Are you sure you want to permanently delete this private song from your vault and playlists?"
        : "Are you sure you want to permanently delete this song? It will be removed from the catalog, storage, and all user playlists.";
    openDialog(delSongDlg);
    $("#delSongConfirmBtn").focus();
}

$("#delSongConfirmBtn").addEventListener("click", async () => {
    if (!pendingDeleteSong) return;
    const song = pendingDeleteSong;
    const btn = $("#delSongConfirmBtn");
    btn.disabled = true;
    btn.textContent = "Deleting…";
    try {
        const res = await api(`/songs/${song.id}?userId=${encodeURIComponent(state.user.id)}`, { method: "DELETE" });
        closeDialog(delSongDlg);
        state.localIds.delete(song.id);
        removeSongLocally(song.id);
        adminState.songs = adminState.songs.filter((s) => s.id !== song.id);
        if (state.route.name === "admin") {
            renderView({ keepScroll: true });
            loadAdminStats();
        }
        toast(res.message || "Song permanently deleted");
    } catch (err) {
        toast(err.message, { type: "error" });
    } finally {
        btn.disabled = false;
        btn.textContent = "Delete permanently";
        pendingDeleteSong = null;
    }
});

function removeSongLocally(id) {
    if (P.currentId === id) {
        audio.pause();
        audio.removeAttribute("src");
        P.currentId = null;
        syncNowPlaying();
    }
    state.songs.delete(id);
    state.catalog = state.catalog.filter((x) => x !== id);
    state.likedOrder = state.likedOrder.filter((x) => x !== id);
    state.liked.delete(id);
    state.recent = state.recent.filter((x) => x !== id);
    state.playlists.forEach((p) => (p.songs = p.songs.filter((x) => x !== id)));
    P.upNext = P.upNext.filter((x) => x !== id);
    const idx = P.order.indexOf(id);
    if (idx !== -1) {
        P.order.splice(idx, 1);
        if (idx <= P.pos) P.pos--;
    }
    P.base = P.base.filter((x) => x !== id);
    renderSidebar();
    renderView({ keepScroll: true });
    renderQueue();
}

async function downloadSong(song) {
    toast("Preparing download…");
    try {
        const res = await fetch(song.src);
        if (!res.ok) throw new Error();
        const blob = await res.blob();
        const ext = (song.src.split("?")[0].match(/\.(\w{2,4})$/) || [, "mp3"])[1];
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${song.artist} - ${song.title}.${ext}`.replace(/[\\/:*?"<>|]/g, "_");
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch {
        window.open(song.src, "_blank", "noopener");
    }
}

function recordRecent(id) {
    state.recent = [id, ...state.recent.filter((x) => x !== id)].slice(0, 10);
    if (isLoggedIn()) api(`/users/${state.user.id}/recent`, { method: "POST", json: { songId: id } }).catch(() => {});
}

/* ---- Track & playlist option menus --------------------------------------- */
function openTrackMenu(songId, anchor, { playlistId } = {}) {
    const song = state.songs.get(songId);
    if (!song) return;
    const pl = playlistId ? findPlaylist(playlistId) : null;
    const liked = state.liked.has(songId);
    const items = [
        { icon: "fa-play", label: P.currentId === songId && !audio.paused ? "Pause" : "Play", onSelect: () => playFromView(songId) },
        { icon: "fa-angles-right", label: "Play next", onSelect: () => queueSong(songId, true) },
        { icon: "fa-list", label: "Add to queue", onSelect: () => queueSong(songId, false) },
        "sep",
        { icon: liked ? "fa-heart-crack" : "fa-heart", label: liked ? "Remove from Liked songs" : "Add to Liked songs", onSelect: () => toggleLike(songId) },
        { icon: "fa-folder-plus", label: "Add to playlist…", onSelect: () => openAddToPlaylist(songId) }
    ];
    if (pl && isMyPlaylist(pl)) items.push({ icon: "fa-minus", label: "Remove from this playlist", onSelect: () => togglePlaylistSong(pl.id, songId) });
    items.push(
        "sep",
        { icon: "fa-download", label: "Download audio", onSelect: () => downloadSong(song) },
        { icon: "fa-link", label: "Copy audio link", onSelect: async () => toast((await copyText(song.src)) ? "Audio link copied" : "Couldn't copy link") }
    );
    if (canEditPublicSong(song) || canDeleteSong(song)) {
        items.push("sep");
        if (canEditPublicSong(song)) {
            items.push({ icon: "fa-pen", label: "Edit song details (Admin)", onSelect: () => openEditSongDialog(song) });
        }
        if (canDeleteSong(song)) {
            items.push({
                icon: "fa-trash-can",
                label: song.isPrivate ? "Delete private song" : "Delete song (Admin)",
                danger: true,
                onSelect: () => openDeleteSongDialog(song)
            });
        }
    }

    const row = anchor instanceof Element ? anchor.closest(".row") : null;
    row?.classList.add("is-menu");
    openMenu(items, anchor, { onClose: () => row?.classList.remove("is-menu") });
}

function openPlaylistMenu(pl, anchor) {
    openMenu(
        [
            { icon: "fa-pen", label: "Edit details", onSelect: () => openPlaylistDialog(pl) },
            { icon: "fa-plus", label: "Add songs", onSelect: () => openAddSongs(pl) },
            {
                icon: pl.isPrivate ? "fa-globe" : "fa-lock",
                label: pl.isPrivate ? "Make public" : "Make private",
                onSelect: () =>
                    setPlaylistPrivacy(pl, !pl.isPrivate)
                        .then(() => toast(pl.isPrivate ? "Playlist is now private" : "Playlist is now public"))
                        .catch((err) => toast(err.message, { type: "error" }))
            },
            { icon: "fa-link", label: "Copy link", onSelect: () => sharePlaylist(pl) },
            "sep",
            { icon: "fa-trash-can", label: "Delete playlist", danger: true, onSelect: () => deletePlaylist(pl) }
        ],
        anchor,
        { align: "start" }
    );
}

/* ==========================================================================
   6. RENDERING & ADMIN HUB
   ========================================================================== */
const contentEl = $("#content");

function renderAccount() {
    const u = state.user;
    $("#guestActions").hidden = !!u;
    $("#profile").hidden = !u;
    const isAdm = !!(u && u.isAdmin);
    $("#adminNavLink").hidden = !isAdm;
    $("#adminTopBtn").hidden = !isAdm;
    if (!u) return;
    $("#profileName").textContent = u.name;
    const av = $("#avatarSmall");
    if (u.avatar) {
        av.style.backgroundImage = `url("${u.avatar.replace(/"/g, "%22")}")`;
        av.textContent = "";
    } else {
        av.style.backgroundImage = "";
        av.textContent = initials(u.name);
    }
}

function avatarHTML(user, cls = "") {
    if (user?.avatar) return `<span class="avatar ${cls}" style="background-image:url(&quot;${esc(user.avatar)}&quot;)"></span>`;
    return `<span class="avatar ${cls}">${esc(initials(user?.name))}</span>`;
}

function renderSidebar() {
    const n = state.liked.size;
    $("#likedCount").textContent = isLoggedIn() && n ? n : "";
    const u = myUploads().length;
    $("#uploadsCount").textContent = isLoggedIn() && u ? u : "";

    const list = $("#sidebarPlaylists");
    if (!isLoggedIn()) {
        list.innerHTML = `<li class="side-empty">Log in to create playlists.</li>`;
    } else if (!state.playlists.length) {
        list.innerHTML = `<li class="side-empty">No playlists yet. <button type="button" data-act="new-playlist">Create one</button></li>`;
    } else {
        list.innerHTML = state.playlists
            .map((pl) => {
                const active = state.route.name === "playlist" && state.route.id === pl.id;
                return `<li><a href="#/playlist/${pl.id}" class="side-pl ${active ? "is-active" : ""}">
                    <img class="thumb" src="${esc(playlistCover(pl))}" alt="" loading="lazy">
                    <span class="side-pl-text"><strong>${esc(pl.name)}</strong><span>${pl.isPrivate ? "Private" : "Public"} · ${plural(playlistSongs(pl).length, "song")}</span></span>
                </a></li>`;
            })
            .join("");
    }

    $$(".side-link").forEach((a) => {
        const active = a.dataset.route === state.route.name || (state.route.name === "mood" && a.dataset.route === "home");
        a.classList.toggle("is-active", active);
    });
}

/* ---- Pieces ---------------------------------------------------------------- */
function songStatusTagHTML(song) {
    if (song.isPrivate) {
        return `<em class="tag" title="Only you can see this"><i class="fa-solid fa-lock"></i> Private</em>`;
    }
    if (song.verificationStatus === "pending") {
        return `<em class="tag tag-pending" title="Waiting for admin verification"><i class="fa-solid fa-clock"></i> Pending review</em>`;
    }
    if (song.verificationStatus === "rejected") {
        const reasonTip = song.rejectionReason ? `Rejected: ${song.rejectionReason}` : "Rejected by admin";
        return `<em class="tag tag-rejected" title="${esc(reasonTip)}"><i class="fa-solid fa-ban"></i> Rejected</em>`;
    }
    return "";
}

function rowHTML(song, i, { showLike = true, allowPrivateDelete = false } = {}) {
    const liked = state.liked.has(song.id);
    const current = P.currentId === song.id;
    const showDelBtn = allowPrivateDelete && canDeletePrivateSong(song);
    return `<div class="row ${current ? "is-current" : ""}" data-id="${song.id}" role="button" tabindex="0" aria-label="Play ${esc(song.title)} by ${esc(song.artist)}">
        <div class="c-num"><span class="num">${i + 1}</span><i class="fa-solid fa-play"></i><i class="fa-solid fa-pause"></i><i class="fa-solid fa-volume-high"></i></div>
        <div class="c-title">
            <img class="thumb" src="${esc(coverOf(song))}" alt="" loading="lazy">
            <div class="c-title-text">
                <div class="t-name"><span>${esc(song.title)}</span>${songStatusTagHTML(song)}</div>
                <div class="t-artist">${esc(song.artist)}</div>
            </div>
        </div>
        <div class="c-album">${esc(song.album) || "—"}</div>
        <div class="c-like">${showLike ? `<button class="icon-btn sm like-btn ${liked ? "is-on" : ""}" data-act="like" aria-label="${liked ? "Remove from" : "Add to"} Liked songs" aria-pressed="${liked}"><i class="fa-${liked ? "solid" : "regular"} fa-heart"></i></button>` : ""}</div>
        <div class="c-dur">${esc(song.duration) || "–:––"}</div>
        <div class="c-more">
            ${showDelBtn ? `<button class="icon-btn sm del-own-btn" data-act="delete-song" title="Delete private song" aria-label="Delete ${esc(song.title)}"><i class="fa-regular fa-trash-can"></i></button>` : ""}
            <button class="icon-btn sm" data-act="track-menu" aria-label="More options for ${esc(song.title)}" aria-haspopup="menu"><i class="fa-solid fa-ellipsis"></i></button>
        </div>
    </div>`;
}

function tracklistHTML(ids, { allowPrivateDelete = false } = {}) {
    const hasDel = allowPrivateDelete && ids.some((id) => canDeletePrivateSong(state.songs.get(id)));
    return `<div class="tracklist ${hasDel ? "has-del" : ""}" role="list">
        <div class="tl-head" aria-hidden="true">
            <span class="c-num">#</span><span>Title</span><span class="c-album">Album</span><span></span><span class="c-dur"><i class="fa-regular fa-clock"></i></span><span></span>
        </div>
        ${ids.map((id, i) => rowHTML(state.songs.get(id), i, { showLike: isLoggedIn(), allowPrivateDelete: hasDel })).join("")}
    </div>`;
}

function songCardHTML(song, listKey) {
    const current = P.currentId === song.id;
    const statusSuffix = song.isPrivate
        ? " · Private"
        : song.verificationStatus === "pending"
        ? " · Pending review"
        : song.verificationStatus === "rejected"
        ? " · Rejected"
        : "";
    return `<div class="card ${current ? "is-current" : ""}" data-song="${song.id}" data-list="${listKey}" role="button" tabindex="0" aria-label="Play ${esc(song.title)}">
        <div class="card-art">
            <img src="${esc(coverOf(song))}" alt="" loading="lazy">
            <span class="card-play" aria-hidden="true"><i class="fa-solid ${current && !audio.paused ? "fa-pause" : "fa-play"}"></i></span>
        </div>
        <div class="card-title">${esc(song.title)}</div>
        <div class="card-sub">${esc(song.artist)}${statusSuffix}</div>
    </div>`;
}

function playlistCardHTML(pl) {
    return `<a class="card" href="#/playlist/${pl.id}">
        <div class="card-art"><img src="${esc(playlistCover(pl))}" alt="" loading="lazy"></div>
        <div class="card-title">${esc(pl.name)}</div>
        <div class="card-sub">${plural(playlistSongs(pl).length, "song")}</div>
    </a>`;
}

function sectionHTML(title, body, link, idAttr = "") {
    return `<section class="section" ${idAttr ? `id="${idAttr}"` : ""}>
        <div class="section-head"><h2>${esc(title)}</h2>${link ? `<a class="text-link" href="${link}">Show all</a>` : ""}</div>
        ${body}
    </section>`;
}

function emptyHTML(icon, title, text, button = "") {
    return `<div class="empty"><i class="fa-solid ${icon}"></i><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ""}${button}</div>`;
}

/* ---- Moods & Curated mixes ------------------------------------------------ */
const MOODS = [
    { key: "all", label: "All sounds", icon: "fa-layer-group", heading: "New on Sohify" },
    { key: "trending", label: "Trending", icon: "fa-fire", heading: "Trending right now" },
    { key: "synth", label: "Synth & Electronic", icon: "fa-bolt", heading: "Synth & Electronic" },
    { key: "chill", label: "Chill & Lofi", icon: "fa-mug-hot", heading: "Chill & Lofi" },
    { key: "acoustic", label: "Acoustic", icon: "fa-guitar", heading: "Acoustic" },
    { key: "favorites", label: "Liked", icon: "fa-heart", heading: "Your liked songs" },
    { key: "local", label: "Private vault", icon: "fa-lock", heading: "Your private vault" }
];

const CURATED_MIXES = [
    {
        id: "mix-cyberpunk",
        title: "Night Drive Synth",
        tag: "Darksynth",
        subtitle: "Futuristic basslines & electronic tracks",
        bg: "linear-gradient(135deg, #4c1d95 0%, #8b5cf6 100%)",
        icon: "fa-bolt",
        mood: "synth"
    },
    {
        id: "mix-lofi",
        title: "Midnight Lofi Study",
        tag: "Chill Vibe",
        subtitle: "Soft chords & calm focus beats",
        bg: "linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)",
        icon: "fa-mug-hot",
        mood: "chill"
    },
    {
        id: "mix-workout",
        title: "High Voltage Power",
        tag: "Top Streams",
        subtitle: "High energy picks & trending tracks",
        bg: "linear-gradient(135deg, #134e4a 0%, #0d9488 100%)",
        icon: "fa-fire",
        mood: "trending"
    },
    {
        id: "mix-focus",
        title: "Deep Spatial Flow",
        tag: "Smart Mix",
        subtitle: "Acoustic depth & atmospheric listening",
        bg: "linear-gradient(135deg, #3b0764 0%, #7c3aed 100%)",
        icon: "fa-headphones",
        mood: "all"
    }
];

function getMoodIds(moodKey) {
    const publicIds = state.catalog.filter((id) => isPublicCatalogSong(state.songs.get(id)));
    const matchRegex = (re) =>
        publicIds.filter((id) => {
            const s = state.songs.get(id);
            return re.test(`${s.title} ${s.artist} ${s.album}`);
        });

    if (moodKey === "trending") return publicIds.slice(0, 12);
    if (moodKey === "synth") {
        const m = matchRegex(/synth|cyber|electro|edm|neon|club|dance|beat/i);
        return m.length ? m : publicIds.slice(0, 8);
    }
    if (moodKey === "chill") {
        const m = matchRegex(/chill|lofi|relax|soft|ambient|night|flow|sleep/i);
        return m.length ? m : publicIds.slice(0, 8);
    }
    if (moodKey === "acoustic") {
        const m = matchRegex(/acoustic|guitar|folk|piano|unplugged/i);
        return m.length ? m : publicIds.slice(0, 8);
    }
    if (moodKey === "favorites") return state.likedOrder.filter((id) => state.songs.has(id)).reverse();
    if (moodKey === "local") return myUploads();
    return publicIds;
}

function playCuratedMix(mixId) {
    const mix = CURATED_MIXES.find((m) => m.id === mixId);
    if (!mix) return;
    const ids = getMoodIds(mix.mood);
    if (!ids.length) return toast("Upload or add songs to play this mix");
    playList(ids, ids[0], `mix:${mix.id}`, mix.title);
    toast(`Playing "${mix.title}"`);
}

/* ---- Home & list views ----------------------------------------------------- */
function homeHTML() {
    state.lists = {};
    const parts = [];
    const name = state.user ? state.user.name.split(" ")[0] : "";
    parts.push(`<h1 class="greeting">${greetingText()}${name ? `, ${esc(name)}` : ""}</h1>`);

    if (isLoggedIn()) {
        const tiles = [
            `<a class="quick-tile" href="#/liked"><span class="thumb tile-icon liked"><i class="fa-solid fa-heart"></i></span><span>Liked songs</span></a>`,
            `<a class="quick-tile" href="#/uploads"><span class="thumb tile-icon uploads"><i class="fa-solid fa-cloud-arrow-up"></i></span><span>My uploads</span></a>`,
            ...state.playlists.slice(0, 4).map(
                (pl) => `<a class="quick-tile" href="#/playlist/${pl.id}"><img class="thumb" src="${esc(playlistCover(pl))}" alt=""><span>${esc(pl.name)}</span></a>`
            )
        ];
        parts.push(`<div class="quick-grid">${tiles.join("")}</div>`);
    } else {
        parts.push(`<div class="notice">
            <div><h3>Make Sohify yours</h3><p>Create a free account to like songs, build playlists and upload your own music.</p></div>
            <div class="notice-actions"><a class="btn btn-ghost" href="/Login?next=/Dashboard">Log in</a><a class="btn btn-primary" href="/Sign-Up">Sign up free</a></div>
        </div>`);
    }

    const recent = state.recent.filter((id) => state.songs.has(id));
    if (recent.length) {
        state.lists.recent = { ids: recent, label: "Recently played", key: "recent" };
        parts.push(sectionHTML("Recently played", `<div class="card-row one-line">${recent.slice(0, 10).map((id) => songCardHTML(state.songs.get(id), "recent")).join("")}</div>`, "#/recent"));
    }

    const moodMeta = MOODS.find((m) => m.key === state.activeMood) || MOODS[0];
    const moodIds = getMoodIds(moodMeta.key);
    const pillsHTML = `<div class="mood-bar" role="tablist" aria-label="Filter by mood">${MOODS.filter((m) => isLoggedIn() || (m.key !== "favorites" && m.key !== "local"))
        .map(
            (m) =>
                `<button type="button" class="mood-pill ${m.key === moodMeta.key ? "is-active" : ""}" data-mood="${m.key}"><i class="fa-solid ${m.icon}"></i><span>${esc(m.label)}</span></button>`
        )
        .join("")}</div>`;

    const publicCatalogIds = state.catalog.filter((id) => isPublicCatalogSong(state.songs.get(id)));

    if (publicCatalogIds.length > 0 || (isLoggedIn() && moodMeta.key === "local" && state.catalog.length > 0)) {
        state.lists.fresh = { ids: moodIds, label: moodMeta.heading, key: moodMeta.key === "local" ? "uploads" : "home" };
        const gridBody = moodIds.length
            ? `<div class="card-row one-line">${moodIds.slice(0, 12).map((id) => songCardHTML(state.songs.get(id), "fresh")).join("")}</div>`
            : emptyHTML("fa-music", "No tracks in this view yet", moodMeta.key === "local" ? "Upload a track to see it here." : "Try another mood filter.");
        parts.push(sectionHTML(moodMeta.heading, pillsHTML + gridBody, moodMeta.key === "favorites" ? "#/liked" : moodMeta.key === "local" ? "#/uploads" : "", "moodCatalogSection"));
    }

    if (state.playlists.length) {
        parts.push(sectionHTML("Your playlists", `<div class="card-row">${state.playlists.map(playlistCardHTML).join("")}</div>`));
    }

    const uploads = myUploads();
    if (uploads.length && moodMeta.key !== "local") {
        state.lists.uploads = { ids: uploads, label: "My uploads", key: "uploads" };
        parts.push(sectionHTML("Your uploads", `<div class="card-row one-line">${uploads.slice(0, 12).map((id) => songCardHTML(state.songs.get(id), "uploads")).join("")}</div>`, "#/uploads"));
    }

    if (publicCatalogIds.length > 0) {
        const mixesHTML = `<div class="card-row">${CURATED_MIXES.map(
            (mix) => `<div class="card" data-mix="${mix.id}" role="button" tabindex="0" aria-label="Play ${esc(mix.title)}">
                <div class="card-art">
                    <div class="mix-art" style="background:${mix.bg}">
                        <span class="mix-tag">${esc(mix.tag)}</span>
                        <i class="fa-solid ${mix.icon} mix-icon"></i>
                    </div>
                    <span class="card-play" aria-hidden="true"><i class="fa-solid fa-play"></i></span>
                </div>
                <div class="card-title">${esc(mix.title)}</div>
                <div class="card-sub">${esc(mix.subtitle)}</div>
            </div>`
        ).join("")}</div>`;
        parts.push(sectionHTML("Curated mixes", mixesHTML));
    }

    if (!state.catalog.length) {
        parts.push(
            emptyHTML(
                "fa-music",
                "No music here yet",
                "Upload your first song to start listening.",
                `<button class="btn btn-primary" data-act="upload"><i class="fa-solid fa-arrow-up-from-bracket"></i> Upload a song</button>`
            )
        );
    }
    return parts.join("");
}

function listView(route) {
    const loginNeeded = (icon, title) => ({
        key: route.name,
        guest: true,
        head: { type: "Collection", title, icon, iconClass: route.name },
        ids: [],
        empty: emptyHTML(
            "fa-lock",
            "Log in to see this",
            "Your library is saved to your account.",
            `<a class="btn btn-primary" href="/Login?next=${encodeURIComponent("/Dashboard#/" + route.name)}">Log in</a>`
        )
    });

    switch (route.name) {
        case "liked":
            if (!isLoggedIn()) return loginNeeded("fa-heart", "Liked songs");
            return {
                key: "liked",
                label: "Liked songs",
                head: { type: "Collection", title: "Liked songs", icon: "fa-heart", iconClass: "liked", owner: true },
                ids: state.likedOrder.filter((id) => state.songs.has(id)).reverse(),
                empty: emptyHTML("fa-heart", "Songs you like will appear here", "Tap the heart on any song to save it.", `<a class="btn btn-secondary" href="#/">Back to home</a>`)
            };
        case "uploads":
            if (!isLoggedIn()) return loginNeeded("fa-cloud-arrow-up", "My uploads");
            return {
                key: "uploads",
                label: "My uploads",
                head: { type: "Collection", title: "My uploads", icon: "fa-cloud-arrow-up", iconClass: "uploads", owner: true, desc: "Songs you uploaded. Private songs are only visible to you; artist uploads for everyone require admin verification." },
                ids: myUploads(),
                empty: emptyHTML(
                    "fa-cloud-arrow-up",
                    "Upload your own music",
                    "Add MP3, WAV, FLAC, M4A or OGG files. They stay private unless you choose otherwise.",
                    `<button class="btn btn-primary" data-act="upload"><i class="fa-solid fa-arrow-up-from-bracket"></i> Upload a song</button>`
                )
            };
        case "recent":
            if (!isLoggedIn()) return loginNeeded("fa-clock-rotate-left", "Recently played");
            return {
                key: "recent",
                label: "Recently played",
                head: { type: "Collection", title: "Recently played", icon: "fa-clock-rotate-left", iconClass: "recent", hideTotal: true },
                ids: state.recent.filter((id) => state.songs.has(id)),
                empty: emptyHTML("fa-clock-rotate-left", "Nothing played yet", "Songs you play will show up here.", `<a class="btn btn-secondary" href="#/">Back to home</a>`)
            };
        case "search": {
            const q = route.q.toLowerCase();
            const words = q.split(/\s+/).filter(Boolean);
            const ids = Array.from(state.songs.values())
                .filter((s) => {
                    if (!isPublicCatalogSong(s) && !(state.user && s.uploadedBy === state.user.id)) return false;
                    const hay = `${s.title} ${s.artist} ${s.album}`.toLowerCase();
                    return words.every((w) => hay.includes(w));
                })
                .map((s) => s.id);
            return {
                key: `search:${q}`,
                label: `Search: ${route.q}`,
                head: { type: "Search", title: `“${route.q}”`, icon: "fa-magnifying-glass", iconClass: "search", hideTotal: true, compact: true },
                ids,
                empty: emptyHTML("fa-magnifying-glass", `No results for “${route.q}”`, "Check the spelling or try a different song, artist or album.")
            };
        }
        case "playlist": {
            const pl = findPlaylist(route.id);
            if (!pl) return null;
            const mine = isMyPlaylist(pl);
            return {
                key: `pl:${pl.id}`,
                label: pl.name,
                playlist: pl,
                head: {
                    type: `${pl.isPrivate ? "Private" : "Public"} playlist`,
                    title: pl.name,
                    image: playlistCover(pl),
                    desc: pl.description,
                    ownerUser: pl.owner,
                    mine
                },
                ids: playlistSongs(pl),
                empty: mine
                    ? emptyHTML("fa-list", "This playlist is empty", "Find songs to add to it.", `<button class="btn btn-primary" data-act="add-songs"><i class="fa-solid fa-plus"></i> Add songs</button>`)
                    : emptyHTML("fa-list", "This playlist is empty", "")
            };
        }
    }
    return null;
}

function listHTML(view) {
    const h = view.head;
    const count = view.ids.length;
    const total = totalDuration(view.ids);
    const art = h.image
        ? `<div class="view-art"><img src="${esc(h.image)}" alt=""></div>`
        : `<div class="view-art icon ${h.iconClass}"><i class="fa-solid ${h.icon}"></i></div>`;

    const meta = [];
    if (h.ownerUser) meta.push(`${avatarHTML(h.ownerUser)}<strong>${esc(h.ownerUser.isMe ? "You" : h.ownerUser.name || "Someone")}</strong>`);
    else if (h.owner && state.user) meta.push(`${avatarHTML(state.user)}<strong>${esc(state.user.name)}</strong>`);
    if (!view.guest) meta.push(`<span>${plural(count, "song")}${total && !h.hideTotal ? `, ${fmtTotal(total)}` : ""}</span>`);

    const playingThis = P.contextKey === view.key && !audio.paused;
    const actions = view.guest
        ? ""
        : `<div class="view-actions">
            <button class="play-xl" data-act="play-all" ${count ? "" : "disabled"} aria-label="${playingThis ? "Pause" : "Play"}">
                <i class="fa-solid ${playingThis ? "fa-pause" : "fa-play"}"></i>
            </button>
            <button class="icon-btn lg" data-act="shuffle-all" ${count ? "" : "disabled"} title="Shuffle play" aria-label="Shuffle play"><i class="fa-solid fa-shuffle"></i></button>
            ${
                h.mine
                    ? `<button class="btn btn-secondary" data-act="add-songs"><i class="fa-solid fa-plus"></i> Add songs</button>
                       <button class="icon-btn lg" data-act="share-playlist" title="Share playlist" aria-label="Share playlist"><i class="fa-solid fa-share-nodes"></i></button>
                       <button class="icon-btn lg" data-act="playlist-menu" title="More options" aria-label="Playlist options" aria-haspopup="menu"><i class="fa-solid fa-ellipsis"></i></button>`
                    : ""
            }
           </div>`;

    return `<header class="view-head" ${h.compact ? 'style="padding-bottom:12px"' : ""}>
            ${h.compact ? "" : art}
            <div class="view-info">
                <span class="view-type">${esc(h.type)}</span>
                <h1 class="view-title">${esc(h.title)}</h1>
                ${h.desc ? `<p class="view-desc">${esc(h.desc)}</p>` : ""}
                ${meta.length ? `<div class="view-meta">${meta.join('<span class="dot">•</span>')}</div>` : ""}
            </div>
        </header>
        ${actions}
        ${count ? tracklistHTML(view.ids, { allowPrivateDelete: view.key === "uploads" }) : view.empty}`;
}

/* ---- Admin Hub ------------------------------------------------------------- */
async function loadAdminStats() {
    if (!state.user?.isAdmin) return;
    try {
        const res = await api(`/admin/stats?userId=${encodeURIComponent(state.user.id)}`);
        if (res?.stats) adminState.stats = res.stats;
        if (state.route.name === "admin") renderView({ keepScroll: true });
    } catch (err) {
        toast(err.message || "Failed to load admin stats", { type: "error" });
    }
}

async function loadAdminAll() {
    if (!state.user?.isAdmin) return;
    adminState.loading = true;
    if (state.route.name === "admin") renderView({ keepScroll: true });
    try {
        const uid = encodeURIComponent(state.user.id);
        const [statsRes, songsRes, usersRes] = await Promise.all([
            api(`/admin/stats?userId=${uid}`),
            api(`/admin/songs?userId=${uid}`),
            api(`/admin/users?userId=${uid}`)
        ]);
        adminState.stats = statsRes?.stats || null;
        adminState.songs = Array.isArray(songsRes?.songs) ? songsRes.songs : [];
        adminState.users = Array.isArray(usersRes?.users) ? usersRes.users : [];
        adminState.loaded = true;
    } catch (err) {
        toast(err.message || "Failed to load Admin Hub", { type: "error" });
    } finally {
        adminState.loading = false;
        if (state.route.name === "admin") renderView({ keepScroll: true });
    }
}

function previewAdminSong(songId) {
    const s = adminState.songs.find((item) => item.id === songId);
    if (!s || !s.audioUrl) return toast("Audio unavailable for preview", { type: "error" });
    if (!state.songs.has(s.id)) {
        state.songs.set(s.id, mapSong(s));
    }
    if (P.currentId === s.id) {
        togglePlay();
    } else {
        playList([s.id], s.id, "admin", "Admin Hub");
    }
    if (state.route.name === "admin") renderAdminTableBody();
}

function filteredAdminSongs() {
    let list = adminState.songs;
    if (adminState.songFilter === "pending") list = list.filter((s) => !s.isPrivate && s.verificationStatus === "pending");
    else if (adminState.songFilter === "public") list = list.filter((s) => !s.isPrivate && s.verificationStatus === "approved");
    else if (adminState.songFilter === "rejected") list = list.filter((s) => !s.isPrivate && s.verificationStatus === "rejected");
    else if (adminState.songFilter === "private") list = list.filter((s) => s.isPrivate);

    const q = adminState.songQuery.trim().toLowerCase();
    if (q) {
        list = list.filter((s) => {
            const hay = `${s.title || ""} ${s.artist || ""} ${s.album || ""} ${s.uploadedBy?.name || ""} ${s.uploadedBy?.email || ""} ${s.verificationStatus || ""}`.toLowerCase();
            return hay.includes(q);
        });
    }
    return list;
}

function filteredAdminUsers() {
    let list = adminState.users;
    if (adminState.userFilter === "listener") list = list.filter((u) => !u.isAdmin && !u.isArtist);
    else if (adminState.userFilter === "artist") list = list.filter((u) => !u.isAdmin && u.isArtist);
    else if (adminState.userFilter === "admin") list = list.filter((u) => u.isAdmin);
    else if (adminState.userFilter === "suspended") list = list.filter((u) => u.accountStatus === "suspended");
    else if (adminState.userFilter === "blocked") list = list.filter((u) => u.accountStatus === "blocked");

    const q = adminState.userQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((u) => {
        const role = u.isAdmin ? "admin" : u.isArtist ? "artist" : "listener";
        const hay = `${u.name || ""} ${u.email || ""} ${role} ${u.accountStatus || "active"}`.toLowerCase();
        return hay.includes(q);
    });
}

function adminSongBadgeHTML(s) {
    if (s.isPrivate) {
        return `<span class="admin-badge private"><i class="fa-solid fa-lock"></i> Private</span>`;
    }
    if (s.verificationStatus === "pending") {
        return `<span class="admin-badge pending"><i class="fa-solid fa-clock"></i> Pending review</span>`;
    }
    if (s.verificationStatus === "rejected") {
        return `<span class="admin-badge rejected" title="${esc(s.rejectionReason || "Rejected by admin")}"><i class="fa-solid fa-ban"></i> Rejected</span>` +
            (s.rejectionReason ? `<div class="admin-subnote" title="${esc(s.rejectionReason)}">${esc(s.rejectionReason)}</div>` : "");
    }
    return `<span class="admin-badge public"><i class="fa-solid fa-circle-check"></i> Verified</span>`;
}

function adminSongActionsHTML(s) {
    if (s.isPrivate) {
        return `<span class="admin-badge protected" title="Private vault songs are protected"><i class="fa-solid fa-lock"></i> Protected</span>`;
    }
    const buttons = [];
    buttons.push(`<button type="button" class="admin-act-btn" data-admin-edit="${esc(s.id)}" title="Edit song details"><i class="fa-solid fa-pen"></i> Edit</button>`);
    if (s.verificationStatus === "pending" || s.verificationStatus === "rejected") {
        buttons.push(`<button type="button" class="admin-act-btn approve" data-admin-verify="${esc(s.id)}" title="Verify and publish to everyone"><i class="fa-solid fa-check"></i> Verify</button>`);
    }
    if (s.verificationStatus === "pending") {
        buttons.push(`<button type="button" class="admin-act-btn warn" data-admin-reject="${esc(s.id)}" title="Reject submission"><i class="fa-solid fa-xmark"></i> Reject</button>`);
    }
    buttons.push(`<button type="button" class="admin-del-btn" data-admin-delete="${esc(s.id)}" title="Delete permanently"><i class="fa-solid fa-trash-can"></i> Delete</button>`);
    return `<div class="admin-actions">${buttons.join("")}</div>`;
}

function adminSongsRowsHTML() {
    if (adminState.loading && !adminState.loaded) {
        return emptyHTML("fa-spinner fa-spin", "Loading songs…", "");
    }
    const songs = filteredAdminSongs();
    if (!songs.length) {
        return emptyHTML("fa-music", "No songs match", "Try clearing your search or switching filters.");
    }
    return `<div class="admin-table">
        <div class="admin-thead admin-songs-cols">
            <span>Cover</span>
            <span>Title &amp; Artist</span>
            <span class="col-album">Album</span>
            <span class="col-dur">Time</span>
            <span>Status</span>
            <span class="col-uploader">Uploader</span>
            <span>Actions</span>
        </div>
        ${songs
            .map((s) => {
                const playing = P.currentId === s.id && !audio.paused;
                const roleTag = s.uploadedBy?.isAdmin ? " (Admin)" : s.uploadedBy?.isArtist ? " (Artist)" : "";
                const uploader = s.uploadedBy ? `${esc(s.uploadedBy.name)}${roleTag}` : "Platform catalog";
                return `<div class="admin-row admin-songs-cols ${P.currentId === s.id ? "is-current" : ""}" data-admin-song="${esc(s.id)}">
                    <div class="admin-cover-wrap">
                        <img src="${esc(s.coverUrl || DEFAULT_COVER)}" alt="" loading="lazy">
                        <button type="button" class="admin-preview-btn" data-admin-preview="${esc(s.id)}" aria-label="${playing ? "Pause" : "Play"} ${esc(s.title)}">
                            <i class="fa-solid ${playing ? "fa-pause" : "fa-play"}"></i>
                        </button>
                    </div>
                    <div class="admin-cell-main">
                        <button type="button" class="admin-song-title-btn" data-admin-preview="${esc(s.id)}">${esc(s.title)}</button>
                        <span>${esc(s.artist)}</span>
                    </div>
                    <div class="admin-ellipsis col-album">${esc(s.album || "—")}</div>
                    <div class="admin-ellipsis col-dur">${esc(s.duration || "--:--")}</div>
                    <div>${adminSongBadgeHTML(s)}</div>
                    <div class="admin-ellipsis col-uploader">${uploader}</div>
                    <div>${adminSongActionsHTML(s)}</div>
                </div>`;
            })
            .join("")}
    </div>`;
}

function adminUserRoleBadgeHTML(u) {
    if (u.isAdmin) return `<span class="admin-badge admin"><i class="fa-solid fa-shield-halved"></i> Admin</span>`;
    if (u.isArtist) return `<span class="admin-badge artist"><i class="fa-solid fa-microphone-lines"></i> Artist</span>`;
    return `<span class="admin-badge listener"><i class="fa-solid fa-headphones"></i> Listener</span>`;
}

function adminUserStatusBadgeHTML(u) {
    const status = u.accountStatus || "active";
    if (status === "blocked") {
        return `<span class="admin-badge blocked"><i class="fa-solid fa-ban"></i> Blocked</span>` +
            (u.statusReason ? `<div class="admin-subnote" title="${esc(u.statusReason)}">${esc(u.statusReason)}</div>` : "");
    }
    if (status === "suspended") {
        let note = u.statusReason || "";
        if (u.suspendedUntil) {
            const untilStr = new Date(u.suspendedUntil).toLocaleDateString(undefined, { month: "short", day: "numeric" });
            note = `Until ${untilStr}${note ? ` · ${note}` : ""}`;
        }
        return `<span class="admin-badge suspended"><i class="fa-solid fa-clock"></i> Suspended</span>` +
            (note ? `<div class="admin-subnote" title="${esc(note)}">${esc(note)}</div>` : "");
    }
    return `<span class="admin-badge ${u.isEmailVerified ? "public" : "private"}">
        <i class="fa-solid ${u.isEmailVerified ? "fa-circle-check" : "fa-clock"}"></i> ${u.isEmailVerified ? "Active" : "Unverified"}
    </span>`;
}

function adminUserActionsHTML(u) {
    if (u.isAdmin || u.id === state.user?.id) {
        return `<span class="admin-badge protected"><i class="fa-solid fa-shield-halved"></i> Protected</span>`;
    }
    const roleBtn = `<button type="button" class="admin-act-btn ${u.isArtist ? "" : "approve"}" data-admin-role="${esc(u.id)}" title="${u.isArtist ? "Change back to Listener" : "Promote user to Artist"}">
        <i class="fa-solid ${u.isArtist ? "fa-user-minus" : "fa-microphone-lines"}"></i> ${u.isArtist ? "Remove Artist" : "Make Artist"}
    </button>`;

    const status = u.accountStatus || "active";
    if (status === "blocked") {
        return `<div class="admin-actions">
            ${roleBtn}
            <button type="button" class="admin-act-btn approve" data-admin-activate="${esc(u.id)}"><i class="fa-solid fa-lock-open"></i> Unblock</button>
        </div>`;
    }
    if (status === "suspended") {
        return `<div class="admin-actions">
            ${roleBtn}
            <button type="button" class="admin-act-btn approve" data-admin-activate="${esc(u.id)}"><i class="fa-solid fa-rotate-left"></i> Unsuspend</button>
            <button type="button" class="admin-act-btn danger" data-admin-block="${esc(u.id)}"><i class="fa-solid fa-ban"></i> Block</button>
        </div>`;
    }
    return `<div class="admin-actions">
        ${roleBtn}
        <button type="button" class="admin-act-btn warn" data-admin-suspend="${esc(u.id)}"><i class="fa-solid fa-pause"></i> Suspend</button>
        <button type="button" class="admin-act-btn danger" data-admin-block="${esc(u.id)}"><i class="fa-solid fa-ban"></i> Block</button>
    </div>`;
}

function adminUsersRowsHTML() {
    if (adminState.loading && !adminState.loaded) {
        return emptyHTML("fa-spinner fa-spin", "Loading users…", "");
    }
    const users = filteredAdminUsers();
    if (!users.length) {
        return emptyHTML("fa-users", "No users match", "Try a different filter or search query.");
    }
    return `<div class="admin-table">
        <div class="admin-thead admin-users-cols">
            <span>User</span>
            <span>Name</span>
            <span class="col-email">Email</span>
            <span>Role</span>
            <span class="col-status">Status</span>
            <span class="col-joined">Joined</span>
            <span>Actions</span>
        </div>
        ${users
            .map((u) => {
                const joined = u.createdAt ? new Date(u.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—";
                return `<div class="admin-row admin-users-cols" data-admin-user="${esc(u.id)}">
                    <div>${avatarHTML({ name: u.name, avatar: u.avatarUrl })}</div>
                    <div class="admin-cell-main"><strong>${esc(u.name)}</strong></div>
                    <div class="admin-ellipsis col-email">${esc(u.email)}</div>
                    <div>${adminUserRoleBadgeHTML(u)}</div>
                    <div class="col-status">${adminUserStatusBadgeHTML(u)}</div>
                    <div class="admin-ellipsis col-joined">${esc(joined)}</div>
                    <div>${adminUserActionsHTML(u)}</div>
                </div>`;
            })
            .join("")}
    </div>`;
}

function renderAdminTableBody() {
    const body = $("#adminPaneBody");
    if (!body) return;
    body.innerHTML = adminState.tab === "songs" ? adminSongsRowsHTML() : adminUsersRowsHTML();
}

function adminHTML() {
    const st = adminState.stats || {
        totalSongs: adminState.songs.length,
        publicSongs: adminState.songs.filter((s) => !s.isPrivate && s.verificationStatus === "approved").length,
        pendingSongs: adminState.songs.filter((s) => !s.isPrivate && s.verificationStatus === "pending").length,
        rejectedSongs: adminState.songs.filter((s) => !s.isPrivate && s.verificationStatus === "rejected").length,
        privateSongs: adminState.songs.filter((s) => s.isPrivate).length,
        totalUsers: adminState.users.length,
        adminUsers: adminState.users.filter((u) => u.isAdmin).length,
        artistUsers: adminState.users.filter((u) => !u.isAdmin && u.isArtist).length,
        regularUsers: adminState.users.filter((u) => !u.isAdmin && !u.isArtist).length,
        suspendedUsers: adminState.users.filter((u) => u.accountStatus === "suspended").length,
        blockedUsers: adminState.users.filter((u) => u.accountStatus === "blocked").length
    };

    const allCount = adminState.songs.length;
    const pendCount = adminState.songs.filter((s) => !s.isPrivate && s.verificationStatus === "pending").length;
    const pubCount = adminState.songs.filter((s) => !s.isPrivate && s.verificationStatus === "approved").length;
    const rejCount = adminState.songs.filter((s) => !s.isPrivate && s.verificationStatus === "rejected").length;
    const privCount = adminState.songs.filter((s) => s.isPrivate).length;

    const uAllCount = adminState.users.length;
    const uListenerCount = adminState.users.filter((u) => !u.isAdmin && !u.isArtist).length;
    const uArtistCount = adminState.users.filter((u) => !u.isAdmin && u.isArtist).length;
    const uAdminCount = adminState.users.filter((u) => u.isAdmin).length;
    const uSuspendedCount = adminState.users.filter((u) => u.accountStatus === "suspended").length;
    const uBlockedCount = adminState.users.filter((u) => u.accountStatus === "blocked").length;

    return `<header class="admin-head">
        <div>
            <h1>Admin Hub</h1>
            <p>Verify artist uploads, assign artist roles, and moderate accounts</p>
        </div>
        <button type="button" class="btn btn-secondary" data-admin-refresh ${adminState.loading ? "disabled" : ""}>
            <i class="fa-solid fa-rotate ${adminState.loading ? "fa-spin" : ""}"></i> Refresh
        </button>
    </header>

    <div class="admin-stats">
        <div class="admin-stat">
            <div class="admin-stat-icon"><i class="fa-solid fa-music"></i></div>
            <div>
                <div class="admin-stat-label">Total songs</div>
                <div class="admin-stat-num">${Number(st.totalSongs).toLocaleString()}</div>
                <div class="admin-subpills">
                    <button type="button" class="admin-subpill" data-admin-jump="pending">${Number(st.pendingSongs || 0).toLocaleString()} Pending verification</button>
                    <button type="button" class="admin-subpill" data-admin-jump="public">${Number(st.publicSongs).toLocaleString()} Verified public</button>
                    <button type="button" class="admin-subpill" data-admin-jump="private">${Number(st.privateSongs).toLocaleString()} Private vault</button>
                    ${Number(st.rejectedSongs || 0) > 0 ? `<button type="button" class="admin-subpill" data-admin-jump="rejected">${Number(st.rejectedSongs).toLocaleString()} Rejected</button>` : ""}
                </div>
            </div>
        </div>
        <div class="admin-stat">
            <div class="admin-stat-icon users"><i class="fa-solid fa-users"></i></div>
            <div>
                <div class="admin-stat-label">Total users</div>
                <div class="admin-stat-num">${Number(st.totalUsers).toLocaleString()}</div>
                <div class="admin-subpills">
                    <button type="button" class="admin-subpill" data-admin-jump="users:artist">${Number(st.artistUsers || 0).toLocaleString()} Artists</button>
                    <button type="button" class="admin-subpill" data-admin-jump="users:listener">${Number(st.regularUsers).toLocaleString()} Listeners</button>
                    <button type="button" class="admin-subpill" data-admin-jump="users:admin">${Number(st.adminUsers).toLocaleString()} Admins</button>
                    ${Number(st.suspendedUsers || 0) > 0 ? `<button type="button" class="admin-subpill" data-admin-jump="users:suspended">${Number(st.suspendedUsers).toLocaleString()} Suspended</button>` : ""}
                    ${Number(st.blockedUsers || 0) > 0 ? `<button type="button" class="admin-subpill" data-admin-jump="users:blocked">${Number(st.blockedUsers).toLocaleString()} Blocked</button>` : ""}
                </div>
            </div>
        </div>
    </div>

    <div class="admin-tabs" role="tablist">
        <button type="button" class="admin-tab ${adminState.tab === "songs" ? "is-active" : ""}" data-admin-tab="songs">
            <i class="fa-solid fa-sliders"></i> Manage songs
            <span class="admin-tab-count ${Number(st.pendingSongs || 0) > 0 ? "is-alert" : ""}">${Number(st.pendingSongs || 0) > 0 ? `${st.pendingSongs} pending` : st.totalSongs}</span>
        </button>
        <button type="button" class="admin-tab ${adminState.tab === "users" ? "is-active" : ""}" data-admin-tab="users">
            <i class="fa-solid fa-user-group"></i> Manage users <span class="admin-tab-count">${st.totalUsers}</span>
        </button>
    </div>

    <div class="admin-toolbar">
        <label class="search">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input type="search" id="adminSearchInput" value="${esc(adminState.tab === "songs" ? adminState.songQuery : adminState.userQuery)}" placeholder="${
                adminState.tab === "songs" ? "Search songs by title, artist, album or uploader" : "Search users by name, email, role or status"
            }" autocomplete="off">
        </label>
        ${
            adminState.tab === "songs"
                ? `<div class="admin-filters">
                    <button type="button" class="mood-pill ${adminState.songFilter === "all" ? "is-active" : ""}" data-admin-filter="all">All (${allCount})</button>
                    <button type="button" class="mood-pill ${adminState.songFilter === "pending" ? "is-active" : ""}" data-admin-filter="pending"><i class="fa-solid fa-clock"></i> Pending (${pendCount})</button>
                    <button type="button" class="mood-pill ${adminState.songFilter === "public" ? "is-active" : ""}" data-admin-filter="public"><i class="fa-solid fa-globe"></i> Public (${pubCount})</button>
                    <button type="button" class="mood-pill ${adminState.songFilter === "rejected" ? "is-active" : ""}" data-admin-filter="rejected"><i class="fa-solid fa-ban"></i> Rejected (${rejCount})</button>
                    <button type="button" class="mood-pill ${adminState.songFilter === "private" ? "is-active" : ""}" data-admin-filter="private"><i class="fa-solid fa-lock"></i> Private (${privCount})</button>
                   </div>`
                : `<div class="admin-filters">
                    <button type="button" class="mood-pill ${adminState.userFilter === "all" ? "is-active" : ""}" data-admin-user-filter="all">All (${uAllCount})</button>
                    <button type="button" class="mood-pill ${adminState.userFilter === "artist" ? "is-active" : ""}" data-admin-user-filter="artist"><i class="fa-solid fa-microphone-lines"></i> Artists (${uArtistCount})</button>
                    <button type="button" class="mood-pill ${adminState.userFilter === "listener" ? "is-active" : ""}" data-admin-user-filter="listener"><i class="fa-solid fa-headphones"></i> Listeners (${uListenerCount})</button>
                    <button type="button" class="mood-pill ${adminState.userFilter === "admin" ? "is-active" : ""}" data-admin-user-filter="admin"><i class="fa-solid fa-shield-halved"></i> Admins (${uAdminCount})</button>
                    <button type="button" class="mood-pill ${adminState.userFilter === "suspended" ? "is-active" : ""}" data-admin-user-filter="suspended"><i class="fa-solid fa-pause"></i> Suspended (${uSuspendedCount})</button>
                    <button type="button" class="mood-pill ${adminState.userFilter === "blocked" ? "is-active" : ""}" data-admin-user-filter="blocked"><i class="fa-solid fa-ban"></i> Blocked (${uBlockedCount})</button>
                   </div>`
        }
    </div>

    <div id="adminPaneBody">
        ${adminState.tab === "songs" ? adminSongsRowsHTML() : adminUsersRowsHTML()}
    </div>`;
}

/* ---- Admin Moderation Actions & Dialogs ----------------------------------- */
const rejectSongDlg = $("#rejectSongDialog");
let pendingRejectSong = null;

function openRejectSongDialog(song) {
    if (!state.user?.isAdmin || !song) return;
    pendingRejectSong = song;
    $("#rejectSongCover").src = song.coverUrl || coverOf(mapSong(song));
    $("#rejectSongTitle").textContent = song.title || "Untitled";
    $("#rejectSongArtist").textContent = song.artist || "Unknown artist";
    $("#rejectReasonInput").value = "";
    openDialog(rejectSongDlg);
    $("#rejectReasonInput").focus();
}

$("#rejectSongForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!pendingRejectSong) return;
    const btn = $("#rejectSongConfirmBtn");
    const reason = $("#rejectReasonInput").value.trim();
    const ok = await verifyAdminSong(pendingRejectSong.id, "reject", reason, btn);
    if (ok) {
        pendingRejectSong = null;
        closeDialog(rejectSongDlg);
    }
});

const userModDlg = $("#userModerationDialog");
let pendingUserMod = null;

function openUserModerationDialog(user, mode) {
    if (!state.user?.isAdmin || !user) return;
    pendingUserMod = { user, mode };
    const isBlock = mode === "block";
    $("#modUserTitle").textContent = isBlock ? `Block ${user.name}` : `Suspend ${user.name}`;
    $("#modUserSubtitle").textContent = isBlock
        ? `${user.name} (${user.email}) will be signed out and permanently blocked until an admin unblocks them.`
        : `${user.name} (${user.email}) will be signed out and suspended from signing in for the chosen duration.`;
    $("#modDurationGroup").hidden = isBlock;
    $("#modReasonInput").value = "";
    $("#modUserError").textContent = "";
    $("#modConfirmBtn").textContent = isBlock ? "Block user" : "Suspend user";
    openDialog(userModDlg);
    (isBlock ? $("#modReasonInput") : $("#modDurationSelect")).focus();
}

$("#userModerationForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!pendingUserMod) return;
    const { user, mode } = pendingUserMod;
    const btn = $("#modConfirmBtn");
    const err = $("#modUserError");
    err.textContent = "";
    const durationRaw = $("#modDurationSelect").value;
    const reason = $("#modReasonInput").value.trim();
    const payload = {
        status: mode === "block" ? "blocked" : "suspended",
        reason,
        ...(mode === "suspend" && durationRaw ? { durationHours: Number(durationRaw) } : {})
    };
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = mode === "block" ? "Blocking…" : "Suspending…";
    try {
        const res = await api(`/admin/users/${encodeURIComponent(user.id)}/status`, {
            method: "PATCH",
            json: { ...payload, userId: state.user.id }
        });
        if (res?.user) {
            adminState.users = adminState.users.map((item) => (item.id === res.user.id ? res.user : item));
        }
        pendingUserMod = null;
        closeDialog(userModDlg);
        renderView({ keepScroll: true });
        loadAdminStats();
        toast(res.message || "User status updated");
    } catch (ex) {
        err.textContent = ex.message || "Failed to update status.";
    } finally {
        btn.disabled = false;
        btn.textContent = orig;
    }
});

async function toggleUserArtistRole(userId, btn) {
    const u = adminState.users.find((item) => item.id === userId);
    if (!u || !state.user?.isAdmin) return;
    const nextArtist = !u.isArtist;
    if (btn) btn.disabled = true;
    try {
        const res = await api(`/admin/users/${encodeURIComponent(userId)}/role`, {
            method: "PATCH",
            json: { isArtist: nextArtist, userId: state.user.id }
        });
        if (res?.user) {
            adminState.users = adminState.users.map((item) => (item.id === res.user.id ? res.user : item));
        }
        renderView({ keepScroll: true });
        loadAdminStats();
        toast(res.message || "User role updated");
    } catch (err) {
        toast(err.message || "Failed to update role", { type: "error" });
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function activateAdminUser(userId, btn) {
    if (!state.user?.isAdmin) return;
    if (btn) btn.disabled = true;
    try {
        const res = await api(`/admin/users/${encodeURIComponent(userId)}/status`, {
            method: "PATCH",
            json: { status: "active", userId: state.user.id }
        });
        if (res?.user) {
            adminState.users = adminState.users.map((item) => (item.id === res.user.id ? res.user : item));
        }
        renderView({ keepScroll: true });
        loadAdminStats();
        toast(res.message || "User account restored");
    } catch (err) {
        toast(err.message || "Failed to activate user", { type: "error" });
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function verifyAdminSong(songId, decision, reason = "", btn = null) {
    if (!state.user?.isAdmin) return false;
    const orig = btn ? btn.textContent : "";
    if (btn) {
        btn.disabled = true;
        btn.textContent = decision === "approve" ? "Verifying…" : "Rejecting…";
    }
    try {
        const res = await api(`/admin/songs/${encodeURIComponent(songId)}/verify`, {
            method: "PATCH",
            json: { action: decision, reason, userId: state.user.id }
        });
        if (res?.song) {
            adminState.songs = adminState.songs.map((item) => (item.id === res.song.id ? res.song : item));
            const mapped = mapSong(res.song);
            if (decision === "approve") {
                state.songs.set(mapped.id, mapped);
                if (!state.catalog.includes(mapped.id)) state.catalog.unshift(mapped.id);
            } else if (state.songs.has(mapped.id)) {
                state.songs.set(mapped.id, mapped);
            }
        }
        renderView({ keepScroll: true });
        loadAdminStats();
        toast(res.message || "Song moderation updated");
        return true;
    } catch (err) {
        toast(err.message || "Failed to update song status", { type: "error" });
        return false;
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = orig;
        }
    }
}

let currentView = null;

function renderView({ keepScroll = false } = {}) {
    const top = contentEl.scrollTop;
    const r = state.route;

    if (!state.loaded) {
        contentEl.innerHTML = emptyHTML("fa-spinner fa-spin", "Loading your music…", "");
        return;
    }

    if (r.name === "admin") {
        if (!state.user?.isAdmin) {
            toast("Access restricted to administrators", { type: "error" });
            return navigate("#/", true);
        }
        currentView = null;
        state.lists = {};
        contentEl.innerHTML = adminHTML();
        document.title = "Admin Hub – Sohify";
        if (!adminState.loaded && !adminState.loading) loadAdminAll();
        contentEl.scrollTop = keepScroll ? top : 0;
        return;
    }

    if (r.name === "home" || r.name === "mood") {
        currentView = null;
        contentEl.innerHTML = homeHTML();
        document.title = "Sohify – Web Player";
        if (r.name === "mood" && !keepScroll) {
            const sec = $("#moodCatalogSection");
            if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
            return;
        }
    } else if (r.name === "playlist" && !findPlaylist(r.id)) {
        currentView = null;
        contentEl.innerHTML = emptyHTML("fa-spinner fa-spin", "Opening playlist…", "");
        loadExternalPlaylist(r.id);
        return;
    } else {
        currentView = listView(r);
        if (!currentView) return navigate("#/", true);
        state.lists = {};
        contentEl.innerHTML = listHTML(currentView);
        document.title = `${currentView.head.title.replace(/[“”]/g, "")} – Sohify`;
    }
    contentEl.scrollTop = keepScroll ? top : 0;
}

async function loadExternalPlaylist(id) {
    try {
        const data = await api(`/playlists/${id}`);
        (data.songs || []).forEach((s) => {
            if (s && !state.songs.has(String(s._id))) state.songs.set(String(s._id), mapSong(s));
        });
        const owner = data.user ? { name: data.user.name, avatar: data.user.avatarUrl } : null;
        const mineAlready = state.playlists.find((p) => p.id === id);
        if (!mineAlready) state.external.set(id, mapPlaylist(data, owner));
    } catch (err) {
        contentEl.innerHTML = emptyHTML("fa-lock", "Can't open this playlist", err.message || "It may be private or deleted.", `<a class="btn btn-secondary" href="#/">Go home</a>`);
        return;
    }
    if (state.route.name === "playlist" && state.route.id === id) renderView();
}

/* ==========================================================================
   7. ROUTER  (#/  #/liked  #/uploads  #/recent  #/admin  #/mood/:m  #/playlist/:id  #/search/:q)
   ========================================================================== */
let lastBrowseHash = "#/";

function parseHash() {
    const parts = location.hash.replace(/^#\/?/, "").split("/");
    const [name, arg] = [parts[0], parts.slice(1).join("/")];
    if (name === "playlist" && arg) return { name: "playlist", id: arg };
    if (name === "mood" && MOODS.some((m) => m.key === arg)) {
        state.activeMood = arg;
        return { name: "mood", mood: arg };
    }
    if (name === "search") {
        const q = decodeURIComponent(arg || "").trim();
        return q ? { name: "search", q } : { name: "home" };
    }
    if (["liked", "uploads", "recent", "admin"].includes(name)) return { name };
    return { name: "home" };
}

function navigate(hash, replace = false) {
    if (replace) {
        history.replaceState(null, "", hash);
        onRoute();
    } else if (location.hash === hash) {
        onRoute();
    } else {
        location.hash = hash;
    }
}

function onRoute() {
    state.route = parseHash();
    const input = $("#searchInput");
    if (state.route.name !== "search") {
        lastBrowseHash = location.hash || "#/";
        if (document.activeElement !== input) input.value = "";
    } else if (document.activeElement !== input) {
        input.value = state.route.q;
    }
    closeSidebar();
    closeMenu();
    renderSidebar();
    renderView();
}

window.addEventListener("hashchange", onRoute);

const searchInput = $("#searchInput");
searchInput.addEventListener(
    "input",
    debounce(() => {
        const q = searchInput.value.trim();
        if (!q) return navigate(lastBrowseHash, true);
        const hash = `#/search/${encodeURIComponent(q)}`;
        navigate(hash, state.route.name === "search");
    }, 200)
);
searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        searchInput.value = "";
        searchInput.blur();
        if (state.route.name === "search") navigate(lastBrowseHash, true);
    }
});

/* ==========================================================================
   8. PLAYER ENGINE
   ========================================================================== */
const audio = $("#audio");
const P = {
    base: [],
    order: [],
    pos: -1,
    upNext: [],
    currentId: null,
    contextKey: null,
    contextLabel: "",
    shuffle: !!settings.shuffle,
    repeat: ["off", "all", "one"].includes(settings.repeat) ? settings.repeat : "off",
    seeking: false,
    counted: false
};

function buildOrder(anchorId) {
    const inBase = P.base.includes(anchorId);
    if (P.shuffle) {
        const rest = shuffled(P.base.filter((id) => id !== anchorId));
        P.order = inBase ? [anchorId, ...rest] : rest;
        P.pos = inBase ? 0 : -1;
    } else {
        P.order = P.base.slice();
        P.pos = inBase ? P.order.indexOf(anchorId) : -1;
    }
}

function playList(ids, startId, key, label) {
    ids = ids.filter((id) => state.songs.has(id));
    if (!ids.length) return;
    P.base = ids.slice();
    P.contextKey = key;
    P.contextLabel = label;
    const first = startId ?? (P.shuffle ? ids[Math.floor(Math.random() * ids.length)] : ids[0]);
    buildOrder(first);
    loadSong(first, true);
}

function loadSong(id, autoplay = true) {
    const song = state.songs.get(id);
    if (!song) return;
    P.currentId = id;
    P.counted = false;
    audio.src = song.src;
    audio.defaultPlaybackRate = settings.speed;
    audio.playbackRate = settings.speed;
    settings.lastId = id;
    saveSettings();
    syncNowPlaying();
    syncRows();
    renderQueue();
    if (autoplay) {
        audio.play().catch((err) => {
            if (err.name !== "AbortError") toast("Press play to start listening");
        });
    }
}

function togglePlay() {
    if (!P.currentId) {
        const ids = currentView?.ids?.length ? currentView.ids : state.catalog;
        if (!ids.length) return toast("No songs to play yet");
        return playList(ids, null, currentView?.key || "home", currentView?.label || "Home");
    }
    if (audio.paused) audio.play().catch(() => toast("Couldn't play this song", { type: "error" }));
    else audio.pause();
}

function next(auto = false) {
    if (auto && P.repeat === "one") {
        audio.currentTime = 0;
        audio.play();
        return;
    }
    if (P.upNext.length) return loadSong(P.upNext.shift(), true);
    if (P.pos + 1 < P.order.length) {
        P.pos++;
        return loadSong(P.order[P.pos], true);
    }
    if (!P.order.length) return;
    if (P.repeat === "all") {
        if (P.shuffle) P.order = shuffled(P.base);
        P.pos = 0;
        loadSong(P.order[0], true);
    } else {
        P.pos = 0;
        loadSong(P.order[0], false);
        if (auto) toast("End of the list");
    }
}

function prev() {
    if (audio.currentTime > 3 || P.pos <= 0) {
        audio.currentTime = 0;
        return;
    }
    P.pos--;
    loadSong(P.order[P.pos], true);
}

function setShuffle(on) {
    P.shuffle = on;
    settings.shuffle = on;
    saveSettings();
    if (P.currentId) buildOrder(P.currentId);
    syncModes();
    renderQueue();
}

function cycleRepeat() {
    P.repeat = { off: "all", all: "one", one: "off" }[P.repeat];
    settings.repeat = P.repeat;
    saveSettings();
    syncModes();
    toast({ off: "Repeat off", all: "Repeating the list", one: "Repeating this song" }[P.repeat]);
}

function queueSong(id, playNext) {
    if (!P.currentId) {
        P.base = [id];
        P.contextKey = null;
        P.contextLabel = "Queue";
        buildOrder(id);
        return loadSong(id, true);
    }
    if (playNext) P.upNext.unshift(id);
    else P.upNext.push(id);
    renderQueue();
    toast(playNext ? "Will play next" : "Added to queue");
}

function playFromView(id, listKey) {
    if (P.currentId === id) return togglePlay();
    const list = listKey ? state.lists[listKey] : currentView;
    if (list && list.ids?.includes(id)) playList(list.ids, id, list.key, list.label);
    else playList([id], id, null, state.songs.get(id)?.title || "");
}

function applyVolume() {
    audio.volume = settings.muted ? 0 : settings.volume;
    syncVolume();
}

function setVolume(v) {
    settings.volume = Math.max(0, Math.min(1, v));
    settings.muted = settings.volume === 0;
    saveSettings();
    applyVolume();
}

function toggleMute() {
    if (settings.muted && settings.volume === 0) settings.volume = 0.5;
    settings.muted = !settings.muted;
    saveSettings();
    applyVolume();
}

/* ---- Audio element events ------------------------------------------------- */
audio.addEventListener("play", syncPlayState);
audio.addEventListener("pause", syncPlayState);
audio.addEventListener("ended", () => {
    if (sleep.endOfSong) {
        clearSleep();
        toast("Sleep timer ended");
        return;
    }
    next(true);
});
audio.addEventListener("timeupdate", () => {
    syncProgress();
    if (!P.counted && audio.currentTime > 5 && P.currentId) {
        P.counted = true;
        recordRecent(P.currentId);
    }
});
audio.addEventListener("loadedmetadata", () => {
    const song = state.songs.get(P.currentId);
    if (song && !song.duration && Number.isFinite(audio.duration)) {
        song.duration = fmtTime(audio.duration);
        $$(`.row[data-id="${song.id}"] .c-dur`, contentEl).forEach((el) => (el.textContent = song.duration));
    }
    syncProgress();
});
audio.addEventListener("error", () => {
    if (!audio.getAttribute("src")) return;
    toast("This song couldn't be loaded", { type: "error" });
});

if ("mediaSession" in navigator) {
    const ms = navigator.mediaSession;
    ms.setActionHandler("play", () => audio.play());
    ms.setActionHandler("pause", () => audio.pause());
    ms.setActionHandler("previoustrack", prev);
    ms.setActionHandler("nexttrack", () => next());
    try {
        ms.setActionHandler("seekto", (d) => (audio.currentTime = d.seekTime));
    } catch {}
}

/* ==========================================================================
   9. PLAYER UI SYNC
   ========================================================================== */
function syncNowPlaying() {
    const song = state.songs.get(P.currentId);
    $$('[data-np="title"]').forEach((el) => (el.textContent = song ? song.title : "Nothing playing"));
    $$('[data-np="artist"]').forEach((el) => (el.textContent = song ? song.artist : "Pick a song to start"));
    $$('[data-np="cover"]').forEach((el) => (el.src = song ? coverOf(song) : DEFAULT_COVER));
    $$('[data-np="context"]').forEach((el) => (el.textContent = P.contextLabel || "—"));
    $("#npBackdrop").style.backgroundImage = song?.cover ? `url("${song.cover.replace(/"/g, "%22")}")` : "";
    if (song && state.route.name !== "admin") document.title = `${song.title} · ${song.artist} – Sohify`;

    if ("mediaSession" in navigator && song) {
        navigator.mediaSession.metadata = new MediaMetadata({
            title: song.title,
            artist: song.artist,
            album: song.album || "Sohify",
            artwork: song.cover ? [{ src: song.cover, sizes: "512x512" }] : []
        });
    }
    syncLikes();
    syncProgress();
}

function syncPlayState() {
    const playing = !audio.paused && !!P.currentId;
    document.body.classList.toggle("is-playing", playing);
    $$('[data-cmd="toggle"]').forEach((b) => {
        b.innerHTML = `<i class="fa-solid ${playing ? "fa-pause" : "fa-play"}"></i>`;
        b.setAttribute("aria-label", playing ? "Pause" : "Play");
        b.title = playing ? "Pause (Space)" : "Play (Space)";
    });
    const playAll = $('[data-act="play-all"]', contentEl);
    if (playAll && currentView) {
        const mine = P.contextKey === currentView.key && playing;
        playAll.innerHTML = `<i class="fa-solid ${mine ? "fa-pause" : "fa-play"}"></i>`;
        playAll.setAttribute("aria-label", mine ? "Pause" : "Play");
    }
    $$(".card[data-song]", contentEl).forEach((c) => {
        const icon = $(".card-play i", c);
        if (icon) icon.className = `fa-solid ${c.dataset.song === P.currentId && playing ? "fa-pause" : "fa-play"}`;
    });
    if (state.route.name === "admin") renderAdminTableBody();
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = playing ? "playing" : "paused";
}

function syncRows() {
    $$(".row[data-id]", contentEl).forEach((r) => r.classList.toggle("is-current", r.dataset.id === P.currentId));
    $$(".card[data-song]", contentEl).forEach((c) => c.classList.toggle("is-current", c.dataset.song === P.currentId));
    syncPlayState();
}

function syncProgress() {
    const dur = audio.duration;
    const cur = audio.currentTime;
    const ratio = Number.isFinite(dur) && dur > 0 ? cur / dur : 0;
    if (!P.seeking) {
        $$('[data-bind="seek"]').forEach((r) => {
            r.value = Math.round(ratio * 1000);
            r.style.setProperty("--p", `${ratio * 100}%`);
        });
        $$('[data-np="current"]').forEach((el) => (el.textContent = fmtTime(cur)));
    }
    $$('[data-np="duration"]').forEach((el) => (el.textContent = Number.isFinite(dur) ? fmtTime(dur) : state.songs.get(P.currentId)?.duration || "0:00"));
    $$('[data-np="bar"]').forEach((el) => (el.style.width = `${ratio * 100}%`));
}

function syncLikes() {
    const on = !!P.currentId && state.liked.has(P.currentId);
    $$('[data-cmd="like"]').forEach((b) => {
        b.classList.toggle("is-on", on);
        b.innerHTML = `<i class="fa-${on ? "solid" : "regular"} fa-heart"></i>`;
        b.setAttribute("aria-label", on ? "Remove from Liked songs" : "Add to Liked songs");
        b.setAttribute("aria-pressed", String(on));
        b.disabled = !P.currentId;
    });
    $$(".row[data-id]", contentEl).forEach((r) => {
        const btn = $('[data-act="like"]', r);
        if (!btn) return;
        const liked = state.liked.has(r.dataset.id);
        btn.classList.toggle("is-on", liked);
        btn.innerHTML = `<i class="fa-${liked ? "solid" : "regular"} fa-heart"></i>`;
        btn.setAttribute("aria-pressed", String(liked));
    });
}

function syncModes() {
    $$('[data-cmd="shuffle"]').forEach((b) => {
        b.classList.toggle("is-on", P.shuffle);
        b.setAttribute("aria-pressed", String(P.shuffle));
        b.title = P.shuffle ? "Shuffle on (S)" : "Shuffle off (S)";
    });
    $$('[data-cmd="repeat"]').forEach((b) => {
        b.classList.toggle("is-on", P.repeat !== "off");
        b.innerHTML = P.repeat === "one" ? `<i class="fa-solid fa-repeat"></i><small style="position:absolute;top:4px;right:5px;font-size:8px;font-weight:800">1</small>` : `<i class="fa-solid fa-repeat"></i>`;
        b.title = { off: "Repeat off (R)", all: "Repeat all (R)", one: "Repeat one (R)" }[P.repeat];
    });
    const speedBtn = $("#speedBtn");
    speedBtn.textContent = `${settings.speed}×`;
    speedBtn.classList.toggle("is-on", settings.speed !== 1);
}

function syncVolume() {
    const v = settings.muted ? 0 : settings.volume;
    $$('[data-bind="volume"]').forEach((r) => {
        r.value = Math.round(v * 100);
        r.style.setProperty("--p", `${v * 100}%`);
    });
    const icon = v === 0 ? "fa-volume-xmark" : v < 0.5 ? "fa-volume-low" : "fa-volume-high";
    $$('[data-cmd="mute"]').forEach((b) => {
        b.innerHTML = `<i class="fa-solid ${icon}"></i>`;
        b.setAttribute("aria-label", v === 0 ? "Unmute" : "Mute");
    });
}

$$('[data-bind="seek"]').forEach((r) => {
    r.addEventListener("input", () => {
        P.seeking = true;
        r.style.setProperty("--p", `${r.value / 10}%`);
        if (Number.isFinite(audio.duration)) $$('[data-np="current"]').forEach((el) => (el.textContent = fmtTime((r.value / 1000) * audio.duration)));
    });
    r.addEventListener("change", () => {
        if (Number.isFinite(audio.duration)) audio.currentTime = (r.value / 1000) * audio.duration;
        P.seeking = false;
        syncProgress();
    });
});
$$('[data-bind="volume"]').forEach((r) => r.addEventListener("input", () => setVolume(r.value / 100)));
$$(".volume, .np-volume").forEach((box) =>
    box.addEventListener(
        "wheel",
        (e) => {
            e.preventDefault();
            setVolume((settings.muted ? 0 : settings.volume) + (e.deltaY < 0 ? 0.05 : -0.05));
        },
        { passive: false }
    )
);

document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cmd]");
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    if (cmd === "toggle") togglePlay();
    else if (cmd === "next") next();
    else if (cmd === "prev") prev();
    else if (cmd === "shuffle") setShuffle(!P.shuffle);
    else if (cmd === "repeat") cycleRepeat();
    else if (cmd === "like") P.currentId && toggleLike(P.currentId);
    else if (cmd === "mute") toggleMute();
    else if (cmd === "queue") toggleQueue();
});

/* ==========================================================================
   10. QUEUE DRAWER & NOW PLAYING
   ========================================================================== */
const queueDrawer = $("#queueDrawer");

function toggleQueue(force) {
    const open = force ?? queueDrawer.hidden;
    queueDrawer.hidden = !open;
    $$('[data-cmd="queue"]').forEach((b) => b.classList.toggle("is-on", open));
    if (open) {
        renderQueue();
        $("#queueClose").focus();
    }
}

function queueItemHTML(id, { type, index, current } = {}) {
    const s = state.songs.get(id);
    if (!s) return "";
    return `<div class="q-item ${current ? "is-current" : ""}" role="button" tabindex="0" data-q-type="${type}" data-q-index="${index}">
        <img class="thumb" src="${esc(coverOf(s))}" alt="" loading="lazy">
        <div class="q-item-text"><strong>${esc(s.title)}</strong><span>${esc(s.artist)}</span></div>
        ${type === "up" ? `<button class="icon-btn sm" data-q-remove="${index}" aria-label="Remove from queue" title="Remove"><i class="fa-solid fa-xmark"></i></button>` : ""}
    </div>`;
}

function renderQueue() {
    if (queueDrawer.hidden) return;
    const body = $("#queueBody");
    if (!P.currentId) {
        body.innerHTML = `<div class="empty"><i class="fa-solid fa-list"></i><h3>Your queue is empty</h3><p>Play something, or use “Add to queue” on any song.</p></div>`;
        return;
    }
    const later = P.order.slice(P.pos + 1, P.pos + 51);
    body.innerHTML = `
        <div class="q-label">Now playing</div>
        ${queueItemHTML(P.currentId, { type: "now", current: true })}
        ${P.upNext.length ? `<div class="q-label"><span>Next in queue</span><button class="text-link" data-q-clear>Clear</button></div>${P.upNext.map((id, i) => queueItemHTML(id, { type: "up", index: i })).join("")}` : ""}
        <div class="q-label"><span>Next from: ${esc(P.contextLabel || "—")}</span></div>
        ${later.length ? later.map((id, i) => queueItemHTML(id, { type: "ctx", index: P.pos + 1 + i })).join("") : `<p class="q-empty">${P.repeat === "all" ? "The list will start over." : "Nothing else in this list."}</p>`}`;
}

$("#queueBody").addEventListener("click", (e) => {
    const rm = e.target.closest("[data-q-remove]");
    if (rm) {
        P.upNext.splice(Number(rm.dataset.qRemove), 1);
        return renderQueue();
    }
    if (e.target.closest("[data-q-clear]")) {
        P.upNext = [];
        toast("Queue cleared");
        return renderQueue();
    }
    const item = e.target.closest(".q-item");
    if (!item) return;
    const type = item.dataset.qType;
    const i = Number(item.dataset.qIndex);
    if (type === "now") return togglePlay();
    if (type === "up") loadSong(P.upNext.splice(i, 1)[0], true);
    if (type === "ctx") {
        P.pos = i;
        loadSong(P.order[i], true);
    }
});
$("#queueBody").addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("q-item")) {
        e.preventDefault();
        e.target.click();
    }
});
$("#queueClose").addEventListener("click", () => toggleQueue(false));

const npView = $("#nowPlaying");
function openNowPlaying() {
    if (!P.currentId) return;
    npView.hidden = false;
    document.body.classList.add("np-open");
    $("#npClose").focus();
}
function closeNowPlaying() {
    npView.hidden = true;
    document.body.classList.remove("np-open");
}
$$("[data-open-np]").forEach((el) => el.addEventListener("click", openNowPlaying));
$("#npClose").addEventListener("click", closeNowPlaying);

/* ==========================================================================
   11. SPEED & SLEEP TIMER
   ========================================================================== */
$("#speedBtn").addEventListener("click", (e) => {
    const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
    openMenu(
        [
            { title: "Playback speed" },
            ...speeds.map((s) => ({
                label: s === 1 ? "1× (normal)" : `${s}×`,
                checked: settings.speed === s,
                onSelect: () => {
                    settings.speed = s;
                    audio.defaultPlaybackRate = s;
                    audio.playbackRate = s;
                    saveSettings();
                    syncModes();
                }
            }))
        ],
        e.currentTarget
    );
});

const sleep = { end: 0, endOfSong: false, timer: null };

function setSleep(minutes) {
    clearSleep(true);
    if (minutes === "song") {
        sleep.endOfSong = true;
        $("#sleepBadge").hidden = false;
        $("#sleepBadge").textContent = "♪";
        toast("Music will stop after this song");
    } else {
        sleep.end = Date.now() + minutes * 60000;
        sleep.timer = setInterval(tickSleep, 1000);
        tickSleep();
        toast(`Sleep timer set for ${minutes} minutes`);
    }
    $("#sleepBtn").classList.add("is-on");
}

function tickSleep() {
    const left = (sleep.end - Date.now()) / 1000;
    const badge = $("#sleepBadge");
    badge.hidden = false;
    badge.textContent = left > 60 ? `${Math.ceil(left / 60)}m` : `${Math.max(0, Math.ceil(left))}s`;
    if (left <= 10 && left > 0 && !settings.muted) audio.volume = settings.volume * (left / 10);
    if (left <= 0) {
        audio.pause();
        clearSleep();
        toast("Sleep timer ended");
    }
}

function clearSleep(silent) {
    clearInterval(sleep.timer);
    sleep.timer = null;
    sleep.end = 0;
    sleep.endOfSong = false;
    $("#sleepBadge").hidden = true;
    $("#sleepBtn").classList.remove("is-on");
    applyVolume();
    if (silent === false) toast("Sleep timer off");
}

$("#sleepBtn").addEventListener("click", (e) => {
    const active = sleep.timer || sleep.endOfSong;
    const left = sleep.timer ? Math.ceil((sleep.end - Date.now()) / 60000) : 0;
    openMenu(
        [
            { title: active ? (sleep.endOfSong ? "Stops after this song" : `Stops in ${plural(left, "minute")}`) : "Stop playing in…" },
            ...[15, 30, 45, 60].map((m) => ({ icon: "fa-clock", label: `${m} minutes`, onSelect: () => setSleep(m) })),
            { icon: "fa-forward-step", label: "End of this song", onSelect: () => setSleep("song") },
            ...(active ? ["sep", { icon: "fa-xmark", label: "Turn off timer", onSelect: () => clearSleep(false) }] : [])
        ],
        e.currentTarget
    );
});

/* ==========================================================================
   12. SONG, PLAYLIST & ACCOUNT DIALOGS
   ========================================================================== */

/* ---- Upload song ---------------------------------------------------------- */
const songDlg = $("#songDialog");
const AUDIO_RE = /\.(mp3|wav|ogg|m4a|flac|aac|webm)$/i;
const MAX_BYTES = 50 * 1024 * 1024;
const songForm = {
    mode: "create",
    editingSongId: null,
    originalCover: "",
    removeCover: false,
    audio: null,
    cover: null,
    duration: ""
};

function setPreview(img, file, fallback) {
    if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
    if (file) {
        img.dataset.url = URL.createObjectURL(file);
        img.src = img.dataset.url;
    } else {
        delete img.dataset.url;
        img.src = fallback || DEFAULT_COVER;
    }
}

function openSongDialog({ file = null } = {}) {
    if (!requireLogin("Log in to upload songs")) return;
    Object.assign(songForm, {
        mode: "create",
        editingSongId: null,
        originalCover: "",
        removeCover: false,
        audio: null,
        cover: null,
        duration: ""
    });

    $("#songDialogTitle").textContent = "Upload a song";
    $("#songSubmit").textContent = "Upload";
    $("#songSubmit").disabled = false;
    $("#audioDrop").hidden = false;
    $("#audioDrop").classList.remove("has-file", "is-over");
    $("#audioName").textContent = "Choose an audio file";
    $("#audioHint").textContent = "or drag it here · MP3, WAV, FLAC, M4A, OGG · max 50 MB";
    $("#songTitle").value = "";
    $("#songArtist").value = state.user.name || "";
    $("#songArtistReq").hidden = true;
    $("#songAlbum").value = "";
    $("#songDuration").value = "";
    $("#songDurationField").hidden = true;
    $("#adminSongStatusField").hidden = true;
    $("#removeCoverBtn").hidden = true;

    const canPublish = !!(state.user.isAdmin || state.user.isArtist);
    $("#visibilityField").hidden = !canPublish;
    $("#publicVisibilityHint").textContent = state.user.isAdmin
        ? "Published to the catalog"
        : "Needs admin verification before going public";
    $('#songDialog input[name="visibility"][value="private"]').checked = true;
    $("#uploadProgress").hidden = true;
    $("#songError").textContent = "";
    setPreview($("#coverPreview"), null);

    openDialog(songDlg);
    if (file) setAudioFile(file);
    $("#audioDrop").focus();
}

function openEditSongDialog(song) {
    if (!state.user?.isAdmin) return toast("Access restricted to administrators", { type: "error" });
    if (!song) return;
    if (song.isPrivate) return toast("Private vault songs cannot be edited by administrators", { type: "error" });

    Object.assign(songForm, {
        mode: "edit",
        editingSongId: song.id,
        originalCover: song.cover || "",
        removeCover: false,
        audio: null,
        cover: null,
        duration: song.duration || ""
    });

    $("#songDialogTitle").textContent = "Edit public song";
    $("#songSubmit").textContent = "Save changes";
    $("#songSubmit").disabled = false;
    $("#audioDrop").hidden = false;
    $("#audioDrop").classList.remove("has-file", "is-over");
    $("#audioName").textContent = "Replace audio file (optional)";
    $("#audioHint").textContent = "Leave unchanged to keep current audio · max 50 MB";
    $("#songTitle").value = song.title || "";
    $("#songArtist").value = song.artist || "";
    $("#songArtistReq").hidden = false;
    $("#songAlbum").value = song.album || "";
    $("#songDuration").value = song.duration || "";
    $("#songDurationField").hidden = false;
    $("#visibilityField").hidden = true;
    $("#adminSongStatusField").hidden = false;
    $("#songVerifyStatus").value = song.verificationStatus || "approved";
    $("#removeCoverBtn").hidden = !song.cover;
    $("#uploadProgress").hidden = true;
    $("#songError").textContent = "";
    setPreview($("#coverPreview"), null, song.cover || DEFAULT_COVER);

    openDialog(songDlg);
    $("#songTitle").focus();
}

function setAudioFile(file) {
    $("#songError").textContent = "";
    if (!file.type.startsWith("audio/") && !AUDIO_RE.test(file.name)) {
        $("#songError").textContent = "That isn't an audio file. Choose an MP3, WAV, FLAC, M4A or OGG.";
        return;
    }
    if (file.size > MAX_BYTES) {
        $("#songError").textContent = "That file is over 50 MB.";
        return;
    }
    songForm.audio = file;
    $("#audioDrop").classList.add("has-file");
    $("#audioName").textContent = file.name;
    $("#audioHint").textContent = `${(file.size / 1048576).toFixed(1)} MB · click to change`;

    const base = file.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
    if (!$("#songTitle").value.trim()) {
        if (base.includes(" - ")) {
            const parts = base.split(" - ");
            $("#songArtist").value = parts[0].trim();
            $("#songTitle").value = parts.slice(1).join(" - ").trim();
        } else {
            $("#songTitle").value = base;
        }
    }

    const url = URL.createObjectURL(file);
    const probe = new Audio();
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration)) {
            songForm.duration = fmtTime(probe.duration);
            if (songForm.mode === "edit") $("#songDuration").value = songForm.duration;
        }
        URL.revokeObjectURL(url);
    };
    probe.onerror = () => URL.revokeObjectURL(url);
    probe.src = url;
}

const audioDrop = $("#audioDrop");
audioDrop.addEventListener("click", () => $("#audioInput").click());
audioDrop.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), $("#audioInput").click()));
audioDrop.addEventListener("dragover", (e) => {
    e.preventDefault();
    audioDrop.classList.add("is-over");
});
audioDrop.addEventListener("dragleave", () => audioDrop.classList.remove("is-over"));
audioDrop.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    audioDrop.classList.remove("is-over");
    const f = e.dataTransfer.files[0];
    if (f) setAudioFile(f);
});
$("#audioInput").addEventListener("change", (e) => {
    if (e.target.files[0]) setAudioFile(e.target.files[0]);
    e.target.value = "";
});
$("#coverPick").addEventListener("click", () => $("#coverInput").click());
$("#coverInput").addEventListener("change", (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (!f.type.startsWith("image/") || f.type === "image/svg+xml") return ($("#songError").textContent = "Choose a JPG, PNG, WEBP or GIF image.");
    if (f.size > MAX_BYTES) return ($("#songError").textContent = "That image is over 50 MB.");
    songForm.cover = f;
    songForm.removeCover = false;
    $("#removeCoverBtn").hidden = false;
    setPreview($("#coverPreview"), f);
});
$("#removeCoverBtn").addEventListener("click", () => {
    songForm.cover = null;
    songForm.removeCover = true;
    $("#removeCoverBtn").hidden = true;
    setPreview($("#coverPreview"), null, DEFAULT_COVER);
});

$("#songForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#songError");
    err.textContent = "";
    const title = $("#songTitle").value.trim();
    const artistVal = $("#songArtist").value.trim();

    if (songForm.mode === "edit") {
        if (!title) {
            $("#songTitle").focus();
            return (err.textContent = "Give the song a title.");
        }
        if (!artistVal) {
            $("#songArtist").focus();
            return (err.textContent = "Enter the artist name.");
        }

        const fd = new FormData();
        fd.append("userId", state.user.id);
        fd.append("title", title);
        fd.append("artist", artistVal);
        fd.append("album", $("#songAlbum").value.trim());
        fd.append("duration", $("#songDuration").value.trim());
        fd.append("verificationStatus", $("#songVerifyStatus").value);
        if (songForm.removeCover && !songForm.cover) fd.append("removeCover", "true");
        if (songForm.audio) fd.append("audio", songForm.audio);
        if (songForm.cover) fd.append("cover", songForm.cover);

        const submit = $("#songSubmit");
        const bar = $("#uploadProgress");
        submit.disabled = true;
        submit.textContent = "Saving…";
        bar.hidden = false;
        const fill = bar.firstElementChild;
        fill.style.width = "0%";

        try {
            const res = await apiUpload(
                "PATCH",
                `/admin/songs/${encodeURIComponent(songForm.editingSongId)}?userId=${encodeURIComponent(state.user.id)}`,
                fd,
                (p) => (fill.style.width = `${Math.round(p * 100)}%`)
            );
            const updatedRaw = res?.song;
            if (updatedRaw) {
                adminState.songs = adminState.songs.map((item) => (item.id === updatedRaw.id ? updatedRaw : item));
                const mapped = mapSong(updatedRaw);
                state.songs.set(mapped.id, mapped);
                if (!mapped.isPrivate && mapped.verificationStatus === "approved" && !state.catalog.includes(mapped.id)) {
                    state.catalog.unshift(mapped.id);
                }
                if (P.currentId === mapped.id) {
                    if (res.audioChanged) loadSong(mapped.id, !audio.paused);
                    else syncNowPlaying();
                }
            }
            closeDialog(songDlg);
            renderSidebar();
            renderView({ keepScroll: true });
            if (state.route.name === "admin") loadAdminStats();
            toast(res?.message || `"${title}" updated`);
        } catch (ex) {
            err.textContent = ex.message;
        } finally {
            submit.disabled = false;
            submit.textContent = "Save changes";
            bar.hidden = true;
        }
        return;
    }

    if (!songForm.audio) return (err.textContent = "Choose an audio file first.");
    if (!title) {
        $("#songTitle").focus();
        return (err.textContent = "Give the song a title.");
    }

    const canPublish = !!(state.user.isAdmin || state.user.isArtist);
    const isPublic = canPublish && $('#songDialog input[name="visibility"]:checked').value === "public";
    const artist = artistVal || (isPublic ? (state.user.name || "Sohify Artist") : "Unknown Artist");

    const fd = new FormData();
    fd.append("userId", state.user.id);
    fd.append("title", title);
    fd.append("artist", artist);
    fd.append("album", $("#songAlbum").value.trim());
    fd.append("duration", songForm.duration || "--:--");
    fd.append("isPrivate", String(!isPublic));
    fd.append("audio", songForm.audio);
    if (songForm.cover) fd.append("cover", songForm.cover);

    const submit = $("#songSubmit");
    const bar = $("#uploadProgress");
    submit.disabled = true;
    submit.textContent = "Uploading…";
    bar.hidden = false;
    const fill = bar.firstElementChild;
    fill.style.width = "0%";

    try {
        const raw = await apiUpload("POST", "/songs", fd, (p) => (fill.style.width = `${Math.round(p * 100)}%`));
        const song = mapSong(raw);
        state.songs.set(song.id, song);
        if (song.isPrivate) state.localIds.add(song.id);
        state.catalog.unshift(song.id);
        adminState.loaded = false;
        closeDialog(songDlg);
        if (!song.isPrivate && song.verificationStatus === "pending") {
            toast(`"${song.title}" uploaded — waiting for admin verification`, {
                action: { label: "View uploads", onClick: () => navigate("#/uploads") }
            });
        } else {
            toast(`"${song.title}" uploaded`, {
                action: {
                    label: "Play",
                    onClick: () => playList([song.id], song.id, song.isPrivate ? "uploads" : "home", song.isPrivate ? "My uploads" : "Home")
                }
            });
        }
        renderSidebar();
        renderView({ keepScroll: true });
    } catch (ex) {
        err.textContent = ex.message;
    } finally {
        submit.disabled = false;
        submit.textContent = "Upload";
        bar.hidden = true;
    }
});
songDlg.addEventListener("close", () => setPreview($("#coverPreview"), null));

/* ---- Create / edit playlist ---------------------------------------------- */
const plDlg = $("#playlistDialog");
let plEditing = null;
let plCoverFile = null;

function openPlaylistDialog(pl = null) {
    if (!requireLogin("Log in to create playlists")) return;
    plEditing = pl;
    plCoverFile = null;
    $("#playlistDialogTitle").textContent = pl ? "Edit playlist" : "New playlist";
    $("#plSubmit").textContent = pl ? "Save" : "Create";
    $("#plName").value = pl ? pl.name : `My playlist #${state.playlists.length + 1}`;
    $("#plDesc").value = pl?.description || "";
    $("#plPrivate").checked = pl ? pl.isPrivate : true;
    $("#plError").textContent = "";
    setPreview($("#plCoverPreview"), null, pl ? playlistCover(pl) : DEFAULT_COVER);
    openDialog(plDlg);
    $("#plName").select();
}

$("#plCoverPick").addEventListener("click", () => $("#plCoverInput").click());
$("#plCoverInput").addEventListener("change", (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (!f.type.startsWith("image/") || f.type === "image/svg+xml") return ($("#plError").textContent = "Choose a JPG, PNG, WEBP or GIF image.");
    plCoverFile = f;
    setPreview($("#plCoverPreview"), f);
});

$("#playlistForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("#plName").value.trim();
    const desc = $("#plDesc").value.trim();
    const isPrivate = $("#plPrivate").checked;
    if (!name) {
        $("#plError").textContent = "Give your playlist a name.";
        return $("#plName").focus();
    }
    const btn = $("#plSubmit");
    btn.disabled = true;
    try {
        let pl = plEditing;
        if (!pl) pl = await createPlaylist(name);
        const needsUpdate = plEditing || desc || !isPrivate || plCoverFile;
        if (needsUpdate) {
            const fd = new FormData();
            fd.append("userId", state.user.id);
            fd.append("name", name);
            fd.append("description", desc);
            fd.append("isPrivate", String(isPrivate));
            if (plCoverFile) fd.append("cover", plCoverFile);
            const raw = await apiUpload("PUT", `/playlists/${pl.id}`, fd);
            Object.assign(pl, { name: raw.name, description: raw.description || "", isPrivate: raw.isPrivate !== false, coverUrl: raw.coverUrl || "" });
        }
        closeDialog(plDlg);
        renderSidebar();
        if (plEditing) {
            toast("Playlist updated");
            renderView({ keepScroll: true });
        } else {
            toast("Playlist created");
            navigate(`#/playlist/${pl.id}`);
        }
    } catch (ex) {
        $("#plError").textContent = ex.message;
    } finally {
        btn.disabled = false;
    }
});
plDlg.addEventListener("close", () => setPreview($("#plCoverPreview"), null));

/* ---- Add one song to playlists ------------------------------------------- */
const addToPlDlg = $("#addToPlDialog");
let addToPlSongId = null;

function openAddToPlaylist(songId) {
    if (!requireLogin("Log in to add songs to playlists")) return;
    addToPlSongId = songId;
    const s = state.songs.get(songId);
    $("#addToPlSong").textContent = s ? `${s.title} · ${s.artist}` : "";
    $("#quickPlName").value = "";
    renderAddToPlList();
    openDialog(addToPlDlg);
    (state.playlists.length ? $(".pick-item", addToPlDlg) : $("#quickPlName"))?.focus();
}

function renderAddToPlList() {
    const list = $("#addToPlList");
    if (!state.playlists.length) {
        list.innerHTML = `<li class="pick-empty">You don't have any playlists yet. Create one above.</li>`;
        return;
    }
    list.innerHTML = state.playlists
        .map((pl) => {
            const added = pl.songs.includes(addToPlSongId);
            return `<li><button type="button" class="pick-item ${added ? "is-added" : ""}" data-pl="${pl.id}" aria-pressed="${added}">
                <img class="thumb" src="${esc(playlistCover(pl))}" alt="">
                <span class="pick-item-text"><strong>${esc(pl.name)}</strong><span>${plural(playlistSongs(pl).length, "song")}</span></span>
                <span class="pick-state"><i class="fa-solid ${added ? "fa-check" : "fa-plus"}"></i></span>
            </button></li>`;
        })
        .join("");
}

$("#addToPlList").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-pl]");
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    await togglePlaylistSong(btn.dataset.pl, addToPlSongId);
    renderAddToPlList();
    $(`[data-pl="${btn.dataset.pl}"]`, addToPlDlg)?.focus();
});

$("#quickPlForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("#quickPlName").value.trim();
    if (!name) return $("#quickPlName").focus();
    try {
        const pl = await createPlaylist(name);
        await togglePlaylistSong(pl.id, addToPlSongId);
        $("#quickPlName").value = "";
        renderAddToPlList();
    } catch (ex) {
        toast(ex.message, { type: "error" });
    }
});

/* ---- Add many songs to the open playlist --------------------------------- */
const addSongsDlg = $("#addSongsDialog");
let addSongsPl = null;

function openAddSongs(pl) {
    addSongsPl = pl;
    $("#addSongsPl").textContent = `to ${pl.name}`;
    $("#addSongsSearch").value = "";
    renderAddSongs();
    openDialog(addSongsDlg);
    $("#addSongsSearch").focus();
}

function renderAddSongs() {
    const q = $("#addSongsSearch").value.trim().toLowerCase();
    const ids = state.catalog.filter((id) => {
        const s = state.songs.get(id);
        const typeTag = s.isPrivate ? "private local" : s.verificationStatus === "pending" ? "pending review" : s.verificationStatus === "rejected" ? "rejected" : "public server cloud";
        return !q || `${s.title} ${s.artist} ${s.album} ${typeTag}`.toLowerCase().includes(q);
    });
    $("#addSongsList").innerHTML = ids.length
        ? ids
              .map((id) => {
                  const s = state.songs.get(id);
                  const added = addSongsPl.songs.includes(id);
                  const statusNote = s.isPrivate ? " · Private" : s.verificationStatus === "pending" ? " · Pending review" : s.verificationStatus === "rejected" ? " · Rejected" : "";
                  return `<li><button type="button" class="pick-item ${added ? "is-added" : ""}" data-song-id="${id}" aria-pressed="${added}">
                    <img class="thumb" src="${esc(coverOf(s))}" alt="" loading="lazy">
                    <span class="pick-item-text"><strong>${esc(s.title)}</strong><span>${esc(s.artist)}${statusNote}</span></span>
                    <span class="pick-state"><i class="fa-solid ${added ? "fa-check" : "fa-plus"}"></i></span>
                </button></li>`;
              })
              .join("")
        : `<li class="pick-empty">No songs match “${esc(q)}”.</li>`;
}

$("#addSongsSearch").addEventListener("input", debounce(renderAddSongs, 120));
$("#addSongsList").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-song-id]");
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    const added = await togglePlaylistSong(addSongsPl.id, btn.dataset.songId, { silent: true });
    btn.disabled = false;
    if (added === null) return;
    btn.classList.toggle("is-added", added);
    btn.setAttribute("aria-pressed", String(added));
    $(".pick-state i", btn).className = `fa-solid ${added ? "fa-check" : "fa-plus"}`;
});

/* ---- Account: profile menu, avatar, 2-step password ---------------------- */
$("#profileBtn").addEventListener("click", (e) => {
    const u = state.user;
    const items = [
        {
            html: `<div class="menu-profile">${avatarHTML(u, "lg")}<div><strong>${esc(u.name)}</strong><span>${esc(u.email)}</span><span>${u.isAdmin ? "Admin" : u.isArtist ? "Artist" : "Listener"}</span></div></div>
                   <div class="menu-stats"><span>${state.liked.size} liked</span><span>${myUploads().length} uploads</span><span>${state.playlists.length} playlists</span></div>`
        },
        "sep"
    ];
    if (u.isAdmin) {
        items.push({ icon: "fa-shield-halved", label: "Admin Hub", onSelect: () => navigate("#/admin") });
    }
    items.push(
        { icon: "fa-camera", label: "Change photo", onSelect: () => $("#avatarInput").click() },
        { icon: "fa-key", label: "Change password", onSelect: openPasswordDialog },
        { icon: "fa-keyboard", label: "Keyboard shortcuts", onSelect: () => openDialog($("#shortcutsDialog")) },
        { icon: "fa-file-lines", label: "Terms & Conditions", href: "/Terms", external: true },
        "sep",
        { icon: "fa-right-from-bracket", label: "Sign out", onSelect: signOut }
    );
    openMenu(items, e.currentTarget);
});

async function signOut() {
    audio.pause();
    try {
        await fetch("/api/users/logout", { method: "POST", credentials: "same-origin" });
    } catch {}
    clearSession();
    location.href = "/Login";
}

$("#avatarInput").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast("Choose a valid image file", { type: "error" });
    if (f.size > 5 * 1024 * 1024) return toast("Please choose an image under 5 MB", { type: "error" });
    const fd = new FormData();
    fd.append("avatar", f);
    toast("Updating photo…");
    try {
        const res = await api(`/users/${state.user.id}/avatar`, { method: "POST", body: fd });
        state.user.avatar = res.avatarUrl;
        sessionSet("sohify_avatar", res.avatarUrl);
        state.playlists.forEach((p) => p.owner && (p.owner.avatar = res.avatarUrl));
        renderAccount();
        renderView({ keepScroll: true });
        toast("Profile photo updated");
    } catch (err) {
        toast(err.message, { type: "error" });
    }
});

/* ---- 2-Step Change Password ---------------------------------------------- */
const pwDlg = $("#passwordDialog");
let verifiedOldPassword = "";

function setPasswordStep(step) {
    const isStep2 = step === 2 && !!verifiedOldPassword;
    $("#pwStep1").hidden = isStep2;
    $("#pwStep2").hidden = !isStep2;
    $("#pwFoot1").hidden = isStep2;
    $("#pwFoot2").hidden = !isStep2;
    $("#pwModalSub").textContent = isStep2 ? "Step 2 of 2 · Choose your new password" : "Step 1 of 2 · Confirm your identity";
    $("#pwStepBadge1").className = `pw-step ${isStep2 ? "is-done" : "is-active"}`;
    $("#pwStepBadge2").className = `pw-step ${isStep2 ? "is-active" : ""}`;
    $("#pwVerifiedEmail").textContent = state.user?.email || "";
    setTimeout(() => (isStep2 ? $("#pwNew") : $("#pwCurrent")).focus(), 40);
}

function openPasswordDialog() {
    verifiedOldPassword = "";
    ["#pwCurrent", "#pwNew", "#pwConfirm"].forEach((s) => {
        $(s).value = "";
        $(s).type = "password";
    });
    ["#pwCurrentErr", "#pwNewErr", "#pwConfirmErr"].forEach((s) => ($(s).textContent = ""));
    $("#pwShow1").checked = false;
    $("#pwShow").checked = false;
    $("#pwUsername").value = state.user.email;
    updateStrength("");
    setPasswordStep(1);
    openDialog(pwDlg);
}

function updateStrength(v) {
    let score = 0;
    if (v.length >= 8) score++;
    if (/[a-z]/.test(v) && /[A-Z]/.test(v)) score++;
    if (/\d/.test(v)) score++;
    if (/[^A-Za-z0-9]/.test(v)) score++;
    const level = score <= 1 ? "weak" : score <= 3 ? "medium" : "strong";
    $$("#pwStrength i").forEach((bar, i) => (bar.className = v && i < Math.max(score, 1) ? level : ""));
}

async function verifyCurrentPassword() {
    $("#pwCurrentErr").textContent = "";
    const cur = $("#pwCurrent").value;
    if (!cur) {
        $("#pwCurrentErr").textContent = "Enter your current password.";
        return $("#pwCurrent").focus();
    }
    const btn = $("#pwVerifyBtn");
    btn.disabled = true;
    btn.textContent = "Verifying…";
    try {
        await api(`/users/${state.user.id}/verify-password`, {
            method: "POST",
            json: { oldPassword: cur, email: state.user.email }
        });
        verifiedOldPassword = cur;
        setPasswordStep(2);
    } catch (err) {
        $("#pwCurrentErr").textContent = err.message || "Incorrect current password.";
        $("#pwCurrent").focus();
        $("#pwCurrent").select();
    } finally {
        btn.disabled = false;
        btn.textContent = "Confirm identity";
    }
}

$("#pwVerifyBtn").addEventListener("click", verifyCurrentPassword);
$("#pwCurrent").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !$("#pwStep1").hidden) {
        e.preventDefault();
        verifyCurrentPassword();
    }
});
$("#pwBackBtn").addEventListener("click", () => {
    verifiedOldPassword = "";
    $("#pwNew").value = "";
    $("#pwConfirm").value = "";
    $("#pwNewErr").textContent = "";
    $("#pwConfirmErr").textContent = "";
    updateStrength("");
    setPasswordStep(1);
});

$("#pwNew").addEventListener("input", (e) => {
    updateStrength(e.target.value);
    $("#pwNewErr").textContent = "";
});
$("#pwCurrent").addEventListener("input", () => ($("#pwCurrentErr").textContent = ""));
$("#pwConfirm").addEventListener("input", () => ($("#pwConfirmErr").textContent = ""));
$("#pwShow1").addEventListener("change", (e) => ($("#pwCurrent").type = e.target.checked ? "text" : "password"));
$("#pwShow").addEventListener("change", (e) => ["#pwNew", "#pwConfirm"].forEach((s) => ($(s).type = e.target.checked ? "text" : "password")));
$("#pwForgot").addEventListener("click", (e) => {
    e.preventDefault();
    location.href = `/Login?forgot=1&email=${encodeURIComponent(state.user.email)}`;
});

$("#passwordForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!verifiedOldPassword) return setPasswordStep(1);

    const nw = $("#pwNew").value;
    const conf = $("#pwConfirm").value;
    if (nw.length < 8) return ($("#pwNewErr").textContent = "Use at least 8 characters."), $("#pwNew").focus();
    if (nw === verifiedOldPassword) return ($("#pwNewErr").textContent = "Choose a different password from your current one."), $("#pwNew").focus();
    if (nw !== conf) return ($("#pwConfirmErr").textContent = "Passwords don't match."), $("#pwConfirm").focus();

    const btn = $("#pwSubmit");
    btn.disabled = true;
    btn.textContent = "Updating…";
    try {
        const res = await api(`/users/${state.user.id}/change-password`, {
            method: "POST",
            json: {
                oldPassword: verifiedOldPassword,
                newPassword: nw,
                confirmPassword: conf,
                email: state.user.email
            }
        });
        if (res.token) {
            sessionSet("sohify_token", res.token);
            if (res.expiresAt && localStorage.getItem("sohify_remember_me") === "true") {
                localStorage.setItem("sohify_remember_expires_at", String(res.expiresAt));
            }
        }
        verifiedOldPassword = "";
        closeDialog(pwDlg);
        toast("Password updated successfully!");
    } catch (err) {
        if (err.field === "oldPassword") {
            verifiedOldPassword = "";
            setPasswordStep(1);
            $("#pwCurrentErr").textContent = err.message;
        } else if (err.field === "newPassword") {
            $("#pwNewErr").textContent = err.message;
        } else if (err.field === "confirmPassword") {
            $("#pwConfirmErr").textContent = err.message;
        } else {
            toast(err.message, { type: "error" });
        }
    } finally {
        btn.disabled = false;
        btn.textContent = "Update password";
    }
});

/* ==========================================================================
   13. EVENTS, KEYBOARD & START-UP
   ========================================================================== */
contentEl.addEventListener("click", (e) => {
    const moodBtn = e.target.closest("[data-mood]");
    if (moodBtn) {
        state.activeMood = moodBtn.dataset.mood;
        renderView({ keepScroll: true });
        return;
    }

    const mixCard = e.target.closest(".card[data-mix]");
    if (mixCard) return playCuratedMix(mixCard.dataset.mix);

    if (e.target.closest("[data-admin-refresh]")) return loadAdminAll();
    const adminTab = e.target.closest("[data-admin-tab]");
    if (adminTab) {
        adminState.tab = adminTab.dataset.adminTab;
        return renderView({ keepScroll: true });
    }
    const adminJump = e.target.closest("[data-admin-jump]");
    if (adminJump) {
        const dest = adminJump.dataset.adminJump;
        if (dest === "users" || dest.startsWith("users:")) {
            adminState.tab = "users";
            adminState.userFilter = dest.includes(":") ? dest.split(":")[1] : "all";
        } else {
            adminState.tab = "songs";
            adminState.songFilter = dest;
        }
        return renderView({ keepScroll: true });
    }
    const adminFilter = e.target.closest("[data-admin-filter]");
    if (adminFilter) {
        adminState.songFilter = adminFilter.dataset.adminFilter;
        return renderView({ keepScroll: true });
    }
    const adminUserFilter = e.target.closest("[data-admin-user-filter]");
    if (adminUserFilter) {
        adminState.userFilter = adminUserFilter.dataset.adminUserFilter;
        return renderView({ keepScroll: true });
    }
    const adminPreview = e.target.closest("[data-admin-preview]");
    if (adminPreview) return previewAdminSong(adminPreview.dataset.adminPreview);
    const adminEdit = e.target.closest("[data-admin-edit]");
    if (adminEdit) {
        const s = adminState.songs.find((item) => item.id === adminEdit.dataset.adminEdit);
        return openEditSongDialog(s ? mapSong(s) : null);
    }
    const adminVerify = e.target.closest("[data-admin-verify]");
    if (adminVerify) return verifyAdminSong(adminVerify.dataset.adminVerify, "approve", "", adminVerify);
    const adminReject = e.target.closest("[data-admin-reject]");
    if (adminReject) {
        const s = adminState.songs.find((item) => item.id === adminReject.dataset.adminReject);
        return openRejectSongDialog(s);
    }
    const adminDel = e.target.closest("[data-admin-delete]");
    if (adminDel) {
        const s = adminState.songs.find((item) => item.id === adminDel.dataset.adminDelete);
        return openDeleteSongDialog(s ? mapSong(s) : null);
    }
    const adminRoleBtn = e.target.closest("[data-admin-role]");
    if (adminRoleBtn) return toggleUserArtistRole(adminRoleBtn.dataset.adminRole, adminRoleBtn);
    const adminSuspendBtn = e.target.closest("[data-admin-suspend]");
    if (adminSuspendBtn) {
        const u = adminState.users.find((item) => item.id === adminSuspendBtn.dataset.adminSuspend);
        return openUserModerationDialog(u, "suspend");
    }
    const adminBlockBtn = e.target.closest("[data-admin-block]");
    if (adminBlockBtn) {
        const u = adminState.users.find((item) => item.id === adminBlockBtn.dataset.adminBlock);
        return openUserModerationDialog(u, "block");
    }
    const adminActivateBtn = e.target.closest("[data-admin-activate]");
    if (adminActivateBtn) return activateAdminUser(adminActivateBtn.dataset.adminActivate, adminActivateBtn);

    const act = e.target.closest("[data-act]");
    if (act) {
        const action = act.dataset.act;
        const row = act.closest(".row");
        const pl = currentView?.playlist;
        if (action === "like" && row) return toggleLike(row.dataset.id);
        if (action === "delete-song" && row) return openDeleteSongDialog(state.songs.get(row.dataset.id));
        if (action === "track-menu" && row) return openTrackMenu(row.dataset.id, act, { playlistId: pl?.id });
        if (action === "play-all") {
            if (P.contextKey === currentView.key && P.currentId) return togglePlay();
            return playList(currentView.ids, null, currentView.key, currentView.label);
        }
        if (action === "shuffle-all") {
            setShuffle(true);
            return playList(currentView.ids, null, currentView.key, currentView.label);
        }
        if (action === "add-songs" && pl) return openAddSongs(pl);
        if (action === "share-playlist" && pl) return sharePlaylist(pl);
        if (action === "playlist-menu" && pl) return openPlaylistMenu(pl, act);
        if (action === "upload") return openSongDialog();
        return;
    }
    const row = e.target.closest(".row[data-id]");
    if (row) return playFromView(row.dataset.id);
    const card = e.target.closest(".card[data-song]");
    if (card) return playFromView(card.dataset.song, card.dataset.list);
});

contentEl.addEventListener("input", (e) => {
    if (e.target.id === "adminSearchInput") {
        if (adminState.tab === "songs") adminState.songQuery = e.target.value;
        else adminState.userQuery = e.target.value;
        renderAdminTableBody();
    }
});

contentEl.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const el = e.target;
    if (el.matches(".row[data-id], .card[data-song], .card[data-mix]")) {
        e.preventDefault();
        el.click();
    }
});

contentEl.addEventListener("contextmenu", (e) => {
    const row = e.target.closest(".row[data-id]");
    if (!row) return;
    e.preventDefault();
    row.classList.add("is-menu");
    openTrackMenu(row.dataset.id, { x: e.clientX, y: e.clientY }, { playlistId: currentView?.playlist?.id });
    menuState.onClose = () => row.classList.remove("is-menu");
});

/* Sidebar & top bar */
const sidebar = $("#sidebar");
const scrim = $("#scrim");
function openSidebar() {
    sidebar.classList.add("is-open");
    scrim.hidden = false;
}
function closeSidebar() {
    sidebar.classList.remove("is-open");
    scrim.hidden = true;
}
$("#menuBtn").addEventListener("click", openSidebar);
$("#sidebarClose").addEventListener("click", closeSidebar);
scrim.addEventListener("click", closeSidebar);
sidebar.addEventListener("click", (e) => {
    if (e.target.closest('[data-act="new-playlist"]')) openPlaylistDialog();
});
$("#newPlaylistBtn").addEventListener("click", () => openPlaylistDialog());
$("#uploadBtn").addEventListener("click", () => openSongDialog());

/* Drag & drop an audio file anywhere to upload */
let dragDepth = 0;
const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes("Files");
window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e) || songDlg.open) return;
    dragDepth++;
    $("#dropOverlay").hidden = false;
});
window.addEventListener("dragleave", (e) => {
    if (!hasFiles(e) || songDlg.open) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $("#dropOverlay").hidden = true;
});
window.addEventListener("dragover", (e) => hasFiles(e) && e.preventDefault());
window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    $("#dropOverlay").hidden = true;
    if (songDlg.open) return;
    const f = e.dataTransfer.files[0];
    if (f) openSongDialog({ file: f });
});

/* Fallback image when a cover URL is broken */
document.addEventListener(
    "error",
    (e) => {
        const img = e.target;
        if (img.tagName === "IMG" && img.src !== DEFAULT_COVER && !img.dataset.fallback) {
            img.dataset.fallback = "1";
            img.src = DEFAULT_COVER;
        }
    },
    true
);

/* Keyboard shortcuts */
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        if (menuState) return closeMenu();
        if ($("dialog[open]")) return;
        if (!npView.hidden) return closeNowPlaying();
        if (!queueDrawer.hidden) return toggleQueue(false);
        if (sidebar.classList.contains("is-open")) return closeSidebar();
        return;
    }
    const t = e.target;
    if (e.ctrlKey || e.metaKey || e.altKey || $("dialog[open]") || menuState) return;
    if (t.closest("input, textarea, select, [contenteditable]")) return;

    const key = e.key;
    const handled = () => e.preventDefault();
    if (key === " ") {
        if (t.matches(".row, .card, .q-item")) return;
        handled();
        togglePlay();
    } else if (key === "ArrowRight" || key === "ArrowLeft") {
        if (t.matches(".range")) return;
        handled();
        if (e.shiftKey) key === "ArrowRight" ? next() : prev();
        else if (P.currentId) audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + (key === "ArrowRight" ? 5 : -5)));
    } else if (key === "ArrowUp" || key === "ArrowDown") {
        if (t.matches(".range") || t.closest(".content, .drawer-body, .side-pl-list")) return;
        handled();
        setVolume((settings.muted ? 0 : settings.volume) + (key === "ArrowUp" ? 0.05 : -0.05));
    } else if (key === "m" || key === "M") toggleMute();
    else if (key === "s" || key === "S") setShuffle(!P.shuffle);
    else if (key === "r" || key === "R") cycleRepeat();
    else if (key === "l" || key === "L") P.currentId && toggleLike(P.currentId);
    else if (key === "q" || key === "Q") toggleQueue();
    else if (key === "/") {
        handled();
        searchInput.focus();
    } else if (key === "?") openDialog($("#shortcutsDialog"));
});

/* Start-up */
async function init() {
    purgeExpiredRememberedSession();

    const token = sessionGet("sohify_token");
    if (sessionGet("sohify_user_id") && sessionGet("sohify_user")) {
        state.user = {
            id: sessionGet("sohify_user_id"),
            name: sessionGet("sohify_username") || "Listener",
            email: sessionGet("sohify_user") || "",
            isAdmin: sessionGet("sohify_is_admin") === "true",
            isArtist: sessionGet("sohify_is_artist") === "true",
            avatar: sessionGet("sohify_avatar") || ""
        };
    } else if (token) {
        clearSession();
    }

    await verifyAndSyncSession();
    renderAccount();
    applyVolume();
    syncModes();
    syncNowPlaying();
    syncPlayState();

    const shared = new URLSearchParams(location.search).get("playlist");
    if (shared) history.replaceState(null, "", `/Dashboard#/playlist/${encodeURIComponent(shared)}`);

    state.route = parseHash();
    renderSidebar();
    renderView();

    try {
        await loadData();
    } catch (err) {
        state.loaded = true;
        contentEl.innerHTML = emptyHTML("fa-triangle-exclamation", "Couldn't load your music", err.message, `<button class="btn btn-secondary" onclick="location.reload()">Try again</button>`);
        return;
    }
    onRoute();

    if (settings.lastId && state.songs.has(settings.lastId)) {
        P.base = state.catalog.slice();
        P.contextKey = "home";
        P.contextLabel = "Home";
        buildOrder(settings.lastId);
        loadSong(settings.lastId, false);
    }
}

init();
