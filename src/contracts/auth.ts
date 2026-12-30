import { z } from "zod";

// Panjang yang masuk akal diperiksa domain, supaya pesannya jelas; di sini hanya batas kasarnya.
export const loginSchema = z.object({
  email: z.string().max(320),
  password: z.string().max(1000),
});
export type LoginPayload = z.infer<typeof loginSchema>;

export const registerSchema = loginSchema.extend({ name: z.string().max(200) });
export type RegisterPayload = z.infer<typeof registerSchema>;

export interface AccountView {
  id: string;
  name: string;
  email: string;
}
