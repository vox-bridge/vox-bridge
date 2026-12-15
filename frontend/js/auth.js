window.currentUser = null;

window.checkCurrentUser = async function () {
  try {
    const data = await window.apiFetch("/auth/me");
    window.currentUser = data.user;
    return data.user;
  } catch {
    window.currentUser = null;
    return null;
  }
};

window.registerUser = async function (payload) {
  const data = await window.apiFetch("/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  window.currentUser = data.user;
  return data.user;
};

window.loginUser = async function (email, password) {
  const data = await window.apiFetch("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  window.currentUser = data.user;
  return data.user;
};

window.logoutUser = async function () {
  await window.apiFetch("/auth/logout", { method: "POST" });
  window.currentUser = null;
  window.location.href = "index.html";
};

// Server-verified route protection for room.html & account.html
document.addEventListener("DOMContentLoaded", async () => {
  const path = window.location.pathname;
  const user = await window.checkCurrentUser();

  if (path.endsWith("room.html") && !user) {
    window.location.replace("index.html");
  }

  // Hydrate user's name on dashboard.html if logged in
  if (user && path.endsWith("dashboard.html")) {
    const greetingEl = document.querySelector("main span.text-primary");
    if (greetingEl) {
      greetingEl.innerText = `Welcome back, ${user.name.split(" ")[0]}`;
    }
  }
});