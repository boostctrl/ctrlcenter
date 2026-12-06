import type { Metadata } from "next";
import LoginScreen from "@/components/login/LoginScreen";

export const dynamic = "force-dynamic";

// Its own tab title (#770), not the dashboard's.
export const metadata: Metadata = { title: "Sign in" };

// Everyone's way in (#450), from the corner menu; a plain sign-in lands on
// the dashboard.
export default function LoginPage() {
  return <LoginScreen fallback="/" />;
}
