// Use REACT_APP_API_URL if set. On a hosted single-service deploy the API is on
// the same address as the pages, so "/api" works. In local dev (npm start on
// port 3000) the Flask API runs on port 5000.
const isLocalDev = typeof window !== "undefined"
  && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
  && window.location.port === "3000";
export const API_BASE_URL = process.env.REACT_APP_API_URL || (isLocalDev ? "http://127.0.0.1:5000/api" : "/api");
const API_URL = API_BASE_URL;
const TOKEN_KEY = "adaptive_study_token";

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch (e) {
    return null;
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch (e) {
    // local storage may be blocked; the session still works in memory
  }
}

export class ApiRequestError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = { "Content-Type": "application/json" };
  const token = getToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    throw new ApiRequestError(
      "Cannot reach the server. Check that the Flask API is running on port 5000.",
      0
    );
  }

  let data = null;
  try {
    data = await response.json();
  } catch (e) {
    data = null;
  }
  if (!response.ok) {
    throw new ApiRequestError((data && data.error) || `Request failed (${response.status})`, response.status);
  }
  return data;
}

export const apiGet = (path) => api(path);
export const apiPost = (path, body) => api(path, { method: "POST", body: body || {} });
export const apiPut = (path, body) => api(path, { method: "PUT", body: body || {} });
export const apiDelete = (path, body) => api(path, { method: "DELETE", body });

// Fire-and-forget POST that can finish while the page is closing.
export function apiPostKeepalive(path, body) {
  const token = getToken();
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    fetch(`${API_URL}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body || {}),
      keepalive: true,
    }).catch(() => {});
  } catch (e) {
    // the page is closing; nothing else to do
  }
}
