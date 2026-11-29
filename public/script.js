/* ==========================================================================
   SOHIFY — LANDING PAGE
   ========================================================================== */

const mobileToggle = document.getElementById("mobileToggle");
const navLinks = document.getElementById("navLinks");

function setMenu(open) {
    if (!navLinks || !mobileToggle) return;
    navLinks.classList.toggle("open", open);
    mobileToggle.setAttribute("aria-expanded", String(open));
    mobileToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    const icon = mobileToggle.querySelector("i");
    if (icon) icon.className = open ? "fa-solid fa-xmark" : "fa-solid fa-bars";
}

if (mobileToggle && navLinks) {
    mobileToggle.addEventListener("click", (e) => {
        e.stopPropagation();
        setMenu(!navLinks.classList.contains("open"));
    });
    navLinks.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => setMenu(false)));
    document.addEventListener("click", (e) => {
        if (navLinks.classList.contains("open") && !navLinks.contains(e.target) && !mobileToggle.contains(e.target)) {
            setMenu(false);
        }
    });
    document.addEventListener("keydown", (e) => e.key === "Escape" && setMenu(false));
    window.addEventListener("resize", () => {
        if (window.innerWidth > 768 && navLinks.classList.contains("open")) setMenu(false);
    });
}

function setAuthStateUI(signedIn) {
    document.querySelectorAll("[data-guest]").forEach((el) => (el.hidden = signedIn));
    document.querySelectorAll("[data-member]").forEach((el) => (el.hidden = !signedIn));
}

// Instant optimistic toggle based on stored token, then verify with backend session
const storedToken = sessionStorage.getItem("sohify_token") || localStorage.getItem("sohify_token") || "";
if (storedToken) {
    setAuthStateUI(true);
}

fetch("/api/users/session", {
    credentials: "same-origin",
    headers: storedToken && storedToken.includes(".") ? { Authorization: `Bearer ${storedToken}` } : {}
})
    .then(async (res) => {
        if (res.ok) {
            const payload = await res.json().catch(() => ({}));
            if (payload.authenticated) setAuthStateUI(true);
        } else if (res.status === 401 && storedToken) {
            ["sohify_token", "sohify_user", "sohify_username", "sohify_user_id", "sohify_is_admin", "sohify_avatar", "sohify_remember_me", "sohify_remember_expires_at"].forEach((k) => {
                localStorage.removeItem(k);
                sessionStorage.removeItem(k);
            });
            setAuthStateUI(false);
        }
    })
    .catch(() => { /* keep initial state when offline */ });

// Footer year
const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();
