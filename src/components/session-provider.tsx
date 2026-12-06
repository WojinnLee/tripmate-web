"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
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
  status?: "ACTIVE" | "DISABLED";
  created_at?: string;
  updated_at?: string;
  displayName?: string | null;
  dateOfBirth?: string | null;
  nationality?: string | null;
  gender?: string | null;
  address?: string | null;
  passportNumber?: string | null;
  passportCountry?: string | null;
  passportExpiry?: string | null;
  hasPassword?: boolean;
  passwordChangedAt?: string | null;
  oauthProviders?: string[];
};
const EMPTY_FAVORITES = new Set<number>();

const Context = createContext<{
  user: SessionUser | null;
  setUser: (u: SessionUser | null) => void;
  refresh: () => Promise<void>;
  favoriteIds: ReadonlySet<number>;
  toggleFavorite: (
    placeId: number,
  ) => Promise<{ placeId: number; isFavorited: boolean; favoriteCount: number } | null>;
  syncFavorite: (placeId: number, isFavorited: boolean) => void;
}>({
  user: null,
  setUser: () => {},
  refresh: async () => {},
  favoriteIds: EMPTY_FAVORITES,
  toggleFavorite: async () => null,
  syncFavorite: () => {},
});

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [favState, setFavState] = useState<{ userId: number | null; ids: Set<number> }>({
    userId: null,
    ids: new Set(),
  });

  const userId = user?.id ?? null;
  const favoriteIds: ReadonlySet<number> =
    userId !== null && favState.userId === userId ? favState.ids : EMPTY_FAVORITES;

  const refresh = useCallback(async () => {
    try {
      const result = await api<SessionUser>("/api/auth/me");
      setUser(result);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) setUser(null);
    }
  }, []);

  const syncFavorite = useCallback(
    (placeId: number, isFavorited: boolean) => {
      if (userId === null) return;
      setFavState((prev) => {
        const next = new Set(prev.userId === userId ? prev.ids : undefined);
        if (isFavorited) next.add(placeId);
        else next.delete(placeId);
        return { userId, ids: next };
      });
    },
    [userId],
  );

  const toggleFavorite = useCallback(
    async (placeId: number) => {
      if (!user) {
        window.dispatchEvent(
          new CustomEvent("tripmate:open-auth", {
            detail: { notice: "Đăng nhập để lưu địa điểm yêu thích." },
          }),
        );
        return null;
      }
      const currentlyLiked =
        favState.userId === user.id && favState.ids.has(placeId);
      const optimisticNext = !currentlyLiked;
      syncFavorite(placeId, optimisticNext);
      try {
        const res = await api<{
          placeId: number;
          isFavorited: boolean;
          favoriteCount: number;
        }>("/api/favorites", {
          method: "POST",
          body: JSON.stringify({ placeId, favorite: optimisticNext }),
        });
        syncFavorite(placeId, res.isFavorited);
        return res;
      } catch (e) {
        syncFavorite(placeId, currentlyLiked);
        if (e instanceof RequestError && e.status === 401) {
          setUser(null);
          window.dispatchEvent(
            new CustomEvent("tripmate:open-auth", {
              detail: { notice: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." },
            }),
          );
        }
        return null;
      }
    },
    [user, favState, syncFavorite],
  );

  useEffect(() => {
    if (userId === null) return;
    const controller = new AbortController();
    api<{ placeId: number }[]>("/api/favorites", { signal: controller.signal })
      .then((rows) => {
        if (!controller.signal.aborted) {
          setFavState({
            userId,
            ids: new Set(rows.map((r) => r.placeId)),
          });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [userId]);

  useEffect(() => {
    const controller = new AbortController();
    // Defer initial session hydration until after the Suspense tree finishes hydrating
    const timer = window.setTimeout(() => {
      api<SessionUser>("/api/auth/me", { signal: controller.signal })
        .then(setUser)
        .catch(() => {});

      // Clean up OAuth redirect / openAuth query params if returning from redirect or email link
      const url = new URL(window.location.href);
      const oauthLogin = url.searchParams.get("oauth_login");
      const oauthError = url.searchParams.get("oauth_error");
      const openAuth = url.searchParams.get("openAuth");
      if (oauthLogin || oauthError || openAuth) {
        url.searchParams.delete("oauth_login");
        url.searchParams.delete("oauth_error");
        url.searchParams.delete("openAuth");
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
        if (oauthError) {
          window.dispatchEvent(
            new CustomEvent("tripmate:open-auth", {
              detail: { notice: oauthError },
            }),
          );
        } else if (openAuth) {
          window.dispatchEvent(new CustomEvent("tripmate:open-auth"));
        }
      }
    }, 0);

    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  return (
    <Context.Provider
      value={{ user, setUser, refresh, favoriteIds, toggleFavorite, syncFavorite }}
    >
      {children}
    </Context.Provider>
  );
}
const emptySubscribe = () => () => {};
const getClientHydrated = () => true;
const getServerHydrated = () => false;

export function useSession() {
  const ctx = useContext(Context);
  const hydrated = useSyncExternalStore(
    emptySubscribe,
    getClientHydrated,
    getServerHydrated,
  );
  if (!hydrated) {
    return {
      ...ctx,
      user: null,
      favoriteIds: EMPTY_FAVORITES,
    };
  }
  return ctx;
}
