import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useQuery, useMutation } from "convex/react";
import { AuthProvider, useAuth } from "./AuthContext";

vi.mock("convex/react", () => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
}));

const KEY = "daust_user_session";
const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;

describe("AuthContext customer sessions", () => {
  let logoutUser;

  beforeEach(() => {
    localStorage.clear();
    logoutUser = vi.fn(() => Promise.resolve());
    useMutation.mockReturnValue(logoutUser);
    useQuery.mockReturnValue(undefined); // still loading
  });

  it("signs out logins saved before session tokens existed", () => {
    localStorage.setItem(KEY, JSON.stringify({ userId: "abc", name: "Old" }));
    const { result } = renderHook(() => useAuth(), { wrapper });
    expect(result.current.isLoggedIn).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("stores the session token on login, never a user id", () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    act(() => {
      result.current.login({ sessionToken: "tok", name: "Awa", email: "a@b.c", referral_code: "X", userId: "u1" });
    });
    expect(result.current.isLoggedIn).toBe(true);
    const stored = JSON.parse(localStorage.getItem(KEY));
    expect(stored.sessionToken).toBe("tok");
    expect(stored.userId).toBeUndefined();
  });

  it("signs out when the server says the token is no longer valid", () => {
    localStorage.setItem(KEY, JSON.stringify({ sessionToken: "expired", name: "Awa" }));
    useQuery.mockReturnValue(null);
    const { result } = renderHook(() => useAuth(), { wrapper });
    expect(result.current.isLoggedIn).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("revokes the token on the server at logout", () => {
    localStorage.setItem(KEY, JSON.stringify({ sessionToken: "tok", name: "Awa" }));
    useQuery.mockReturnValue({ name: "Awa" });
    const { result } = renderHook(() => useAuth(), { wrapper });
    expect(result.current.isLoggedIn).toBe(true);
    act(() => result.current.logout());
    expect(result.current.isLoggedIn).toBe(false);
    expect(logoutUser).toHaveBeenCalledWith({ sessionToken: "tok" });
  });
});
