import axios from "axios";
import { API_BASE } from "./apiConfig";

const API = `${API_BASE}/auth`;

export const getAuthToken = () => {
  try {
    const token = localStorage.getItem("token") || "";
    if (!token || token.startsWith("demo_token")) return "";
    // Verify basic 3-segment JWT shape
    if (token.split(".").length !== 3) return "";
    return token;
  } catch {
    return "";
  }
};

export const hasValidAuthToken = () => Boolean(getAuthToken());

export const getAuthHeaders = () => {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

export const clearAuthStorage = () => {
  try {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
  } catch {
    // Ignore storage errors
  }
};

export const registerUser = async (userData) => {
  const response = await axios.post(`${API}/register`, userData);
  return response.data;
};

export const loginUser = async (userData) => {
  const response = await axios.post(`${API}/login`, userData);
  return response.data;
};

export const googleAuthUser = async (credential) => {
  const response = await axios.post(`${API}/google`, { credential });
  return response.data;
};

export const fetchCurrentUser = async () => {
  const headers = getAuthHeaders();
  if (!headers.Authorization) {
    throw new Error("NO_AUTH_TOKEN");
  }
  const response = await axios.get(`${API}/me`, { headers });
  return response.data;
};

export const resetPasswordUser = async (data) => {
  const response = await axios.post(`${API}/reset-password`, data);
  return response.data;
};

export const changePasswordUser = async (data) => {
  const response = await axios.post(`${API}/change-password`, data, {
    headers: getAuthHeaders(),
  });
  return response.data;
};

export const logoutAllSessionsUser = async () => {
  const response = await axios.post(`${API}/logout-all`, {}, {
    headers: getAuthHeaders(),
  });
  return response.data;
};

export const updateProfileUser = async (data) => {
  const response = await axios.put(`${API}/update-profile`, data, {
    headers: getAuthHeaders(),
  });
  return response.data;
};

export const submitStudentVerificationUser = async (data) => {
  const response = await axios.post(`${API}/verify-student`, data, {
    headers: getAuthHeaders(),
  });
  return response.data;
};
