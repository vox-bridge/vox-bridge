window.currentUser = null;

const PUBLIC_PAGES = ["index.html", "login.html"];
let authCheckPromise = null;

function getPageName() {
  return window.location.pathname.split("/").pop().toLowerCase() || "index.html";
}

// Prevent flash of protected content before auth verification completes
(function hideProtectedPageUntilVerified() {
  const page = getPageName();
  if (!PUBLIC_PAGES.includes(page)) {
    document.documentElement.style.visibility = "hidden";
  }
})();

// Shared auth check (deduplicates concurrent requests on page load)
window.checkCurrentUser = async function (force = false) {
  if (!force && authCheckPromise) return authCheckPromise;

  authCheckPromise = (async () => {
    try {
      const data = await window.apiFetch("/auth/me");
      const user = data?.user || (data?.id || data?._id ? data : null);
      window.currentUser = user;
      return user;
    } catch {
      window.currentUser = null;
      return null;
    } finally {
      authCheckPromise = null;
    }
  })();

  return authCheckPromise;
};

window.loginUser = async function (email, password) {
  const data = await window.apiFetch("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const user = data?.user || data;
  window.currentUser = user;
  return user;
};

window.registerUser = async function (payload) {
  const data = await window.apiFetch("/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const user = data?.user || data;
  window.currentUser = user;
  return user;
};

window.logoutUser = async function () {
  try {
    await window.apiFetch("/auth/logout", { method: "POST" });
  } catch (err) {
    console.warn("Logout request warning:", err.message);
  } finally {
    window.currentUser = null;
    window.location.replace("index.html");
  }
};

// Homepage CTA redirect (if already logged in, login.html bounces straight to dashboard.html)
window.handleGetStarted = function () {
  window.location.href = "login.html";
};

// Hydrate user display labels & inputs on protected pages
window.hydrateUserUI = function (user) {
  if (!user) return;

  const fullName = user.name || "Speaker";
  const parts = fullName.trim().split(/\s+/);
  const firstName = parts[0] || fullName;
  const initials =
    parts.length >= 2
      ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
      : fullName.slice(0, 2).toUpperCase();

  document.querySelectorAll("[data-user-name]").forEach((el) => {
    el.innerText = fullName;
  });
  document.querySelectorAll("[data-user-first-name]").forEach((el) => {
    el.innerText = firstName;
  });
  document.querySelectorAll("[data-user-email]").forEach((el) => {
    el.innerText = user.email || "";
  });
  document.querySelectorAll("[data-user-initials]").forEach((el) => {
    el.innerText = initials;
  });

  const nameInput = document.getElementById("accountFullName");
  if (nameInput) nameInput.value = fullName;

  const tzSelect = document.getElementById("accountTimezone");
  if (tzSelect && user.timezone) {
    const match = Array.from(tzSelect.options).find(
      (opt) => opt.value === user.timezone || opt.value.includes(user.timezone)
    );
    if (match) tzSelect.value = match.value;
  }
};

// =========================================================
// LOGIN.HTML FORM & TAB CONTROLLERS
// =========================================================
function showAuthError(message) {
  const box = document.getElementById("authErrorBox");
  const text = document.getElementById("authErrorText");
  if (!box || !text) return;
  text.innerText = message;
  box.classList.remove("hidden");
}

function clearAuthError() {
  const box = document.getElementById("authErrorBox");
  if (box) box.classList.add("hidden");
}

window.switchAuthTab = function (mode) {
  clearAuthError();
  const isRegister = mode === "register";

  const tabLogin = document.getElementById("tabLogin");
  const tabRegister = document.getElementById("tabRegister");
  const loginForm = document.getElementById("loginForm");
  const registerForm = document.getElementById("registerForm");
  const heading = document.getElementById("authHeading");
  const subtitle = document.getElementById("authSubtitle");

  const activeTab = "py-2 px-3 rounded-lg text-xs font-semibold bg-surface-container text-on-surface shadow-sm transition-all cursor-pointer";
  const inactiveTab = "py-2 px-3 rounded-lg text-xs font-semibold text-on-surface-variant hover:text-on-surface transition-all cursor-pointer";

  if (tabLogin && tabRegister) {
    tabLogin.className = isRegister ? inactiveTab : activeTab;
    tabRegister.className = isRegister ? activeTab : inactiveTab;
  }
  if (loginForm && registerForm) {
    loginForm.classList.toggle("hidden", isRegister);
    registerForm.classList.toggle("hidden", !isRegister);
  }
  if (heading) heading.innerText = isRegister ? "Create your account" : "Welcome back";
  if (subtitle) {
    subtitle.innerText = isRegister
      ? "Set your languages and time zone to start matching in minutes."
      : "Sign in to book speaking slots and join live voice rooms.";
  }
};

window.togglePasswordVisibility = function (inputId, iconId) {
  const input = document.getElementById(inputId);
  const icon = document.getElementById(iconId);
  if (!input) return;
  const isHidden = input.type === "password";
  input.type = isHidden ? "text" : "password";
  if (icon) icon.innerText = isHidden ? "visibility_off" : "visibility";
};

window.handleLoginFormSubmit = async function (e) {
  e.preventDefault();
  clearAuthError();

  const email = document.getElementById("loginEmail")?.value.trim();
  const password = document.getElementById("loginPassword")?.value;
  const btn = document.getElementById("loginSubmitBtn");

  if (!email || !password) {
    showAuthError("Please enter both your email and password.");
    return;
  }

  try {
    if (btn) {
      btn.disabled = true;
      btn.innerText = "Signing in...";
    }
    await window.loginUser(email, password);
    window.location.replace("dashboard.html");
  } catch (err) {
    showAuthError(err.message || "Invalid email or password.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = "Sign In →";
    }
  }
};

window.handleRegisterFormSubmit = async function (e) {
  e.preventDefault();
  clearAuthError();

  const name = document.getElementById("regName")?.value.trim();
  const email = document.getElementById("regEmail")?.value.trim();
  const password = document.getElementById("regPassword")?.value;
  const knownLanguage = document.getElementById("regKnownLang")?.value || "English";
  const targetLanguage = document.getElementById("regTargetLang")?.value || "German (Deutsch)";
  const timezone = document.getElementById("regTimezone")?.value || "Europe/Berlin (CET)";
  const privacyAccepted = document.getElementById("privacyAccepted")?.checked === true;
  const btn = document.getElementById("registerSubmitBtn");

  if (!name || !email || !password) {
    showAuthError("Please fill out all required fields.");
    return;
  }
  if (password.length < 6) {
    showAuthError("Password must be at least 6 characters long.");
    return;
  }
  if (!privacyAccepted) { showAuthError("Please accept the Beta Privacy Notice to create an account."); return; }

  try {
    if (btn) {
      btn.disabled = true;
      btn.innerText = "Creating account...";
    }
    await window.registerUser({
      name,
      email,
      password,
      knownLanguage,
      targetLanguage,
      timezone,
      privacyAccepted,
    });
    window.location.replace("dashboard.html");
  } catch (err) {
    showAuthError(err.message || "Could not create account.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = "Create Account & Enter Dashboard →";
    }
  }
};

// =========================================================
// ROUTE GUARD ON PAGE LOAD
// =========================================================
document.addEventListener("DOMContentLoaded", async () => {
  const page = getPageName();

  if (page === "login.html") {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "register") {
      window.switchAuthTab("register");
    }
    // If already logged in, skip login page and go straight to dashboard
    const user = await window.checkCurrentUser();
    if (user) {
      window.location.replace("dashboard.html");
    }
    return;
  }

  if (PUBLIC_PAGES.includes(page)) {
    // Homepage stays public with no unnecessary /auth/me 401 on load
    return;
  }

  // Protected pages: dashboard.html, account.html, room.html
  const user = await window.checkCurrentUser();
  if (!user) {
    window.location.replace("login.html");
    return;
  }

  document.documentElement.style.visibility = "visible";
  window.hydrateUserUI(user);
});
