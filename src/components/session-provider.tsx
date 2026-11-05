"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api, RequestError } from "@/lib/client-api";
export type SessionUser = {
  id: number;
  full_name: string;
  email: string;
  phone: string | null;
  role: "USER" | "ADMIN";
  avatar_url: string | null;
};
const Context = createContext<{
  user: SessionUser | null;
  setUser: (u: SessionUser | null) => void;
  refresh: () => Promise<void>;
}>({ user: null, setUser: () => {}, refresh: async () => {} });
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const refresh = useCallback(async () => {
    try {
      const result = await api<SessionUser>("/api/auth/me");
      setUser(result);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) setUser(null);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    api<SessionUser>("/api/auth/me", { signal: controller.signal })
      .then(setUser)
      .catch(() => {});
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  return (
    <Context.Provider value={{ user, setUser, refresh }}>
      {children}
    </Context.Provider>
  );
}
export const useSession = () => useContext(Context);
