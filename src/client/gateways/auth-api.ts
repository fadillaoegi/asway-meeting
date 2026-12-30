import type { AccountView, LoginPayload, RegisterPayload } from "@/contracts";
import { call, json } from "./http";

export const authApi = {
  /** null = belum masuk. */
  me: () => call<AccountView | null>("/api/auth/me"),
  register: (input: RegisterPayload) => call<AccountView>("/api/auth/register", json("POST", input)),
  login: (input: LoginPayload) => call<AccountView>("/api/auth/login", json("POST", input)),
  logout: () => call<null>("/api/auth/logout", { method: "POST" }),
};
