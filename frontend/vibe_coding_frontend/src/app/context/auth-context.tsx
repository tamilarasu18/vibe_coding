"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";

const API_URL = "http://localhost:8000";

interface User {
  id: number;
  email: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchUser = useCallback(async (accessToken: string) => {
    try {
      const res = await fetch(`${API_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setUser(data);
        setToken(accessToken);
        return true;
      } else {
        console.error(
          "[Auth] /api/auth/me failed:",
          res.status,
          await res.text(),
        );
        localStorage.removeItem("token");
        setToken(null);
        setUser(null);
        return false;
      }
    } catch (err) {
      console.error("[Auth] fetchUser error:", err);
      localStorage.removeItem("token");
      setToken(null);
      setUser(null);
      return false;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const savedToken = localStorage.getItem("token");
    if (savedToken) {
      fetchUser(savedToken);
    } else {
      setIsLoading(false);
    }
  }, [fetchUser]);

  const login = async (email: string, password: string) => {
    const res = await fetch(`${API_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    if (!res.ok) {
      const error = await res.json();
      throw new Error(error.detail || "Login failed");
    }

    const data = await res.json();
    const accessToken = data.access_token;

    // Save token first
    localStorage.setItem("token", accessToken);
    setToken(accessToken);

    // Try to fetch user, but don't fail login if /me has issues
    const fetched = await fetchUser(accessToken);
    if (!fetched) {
      // If /me fails, manually decode the token to get basic user info
      // This ensures the user stays logged in even if /me has a transient issue
      try {
        const payload = JSON.parse(atob(accessToken.split(".")[1]));
        setUser({ id: parseInt(payload.sub), email: email });
        setToken(accessToken);
        localStorage.setItem("token", accessToken);
      } catch {
        throw new Error("Login succeeded but failed to verify session");
      }
    }
  };

  const register = async (email: string, password: string) => {
    const res = await fetch(`${API_URL}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    if (!res.ok) {
      const error = await res.json();
      throw new Error(error.detail || "Registration failed");
    }
  };

  const logout = () => {
    localStorage.removeItem("token");
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, token, isLoading, login, register, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export { API_URL };
