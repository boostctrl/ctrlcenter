import type { Metadata } from "next";
import LoginScreen from "@/components/login/LoginScreen";

export const dynamic = "force-dynamic";

// Its own tab title (#770), not the dashboard's.
export const metadata: Metadata = { title: "Sign in" };

// The admin's way in, where the proxy sends a signed-out visit to an admin
// page; a plain sign-in lands in the portal.
export default function LoginPage() {
  return <LoginScreen fallback="/admin" />;
}
