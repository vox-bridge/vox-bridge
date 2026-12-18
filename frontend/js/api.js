const API_BASE_URL = window.location.port === "5500"
  ? `http://${window.location.hostname}:5000/api`
  : "/api";

window.apiFetch = async function (endpoint, options = {}) {
  const res = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    credentials: "include", // Sends/receives HttpOnly JWT cookie
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.message || "Request failed");
    error.status = res.status;
    throw error;
  }
  return data;
};
