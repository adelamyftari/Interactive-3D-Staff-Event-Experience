import type { Metadata } from "next";
import { LoginForm } from "@/components/ui/LoginForm";

export const metadata: Metadata = { title: "Sign in · Lucky Staff Member" };

export default function LoginPage() {
  return (
    <main className="flex h-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_35%,#3a0d16_0%,var(--room)_62%)] px-6">
      <div className="w-full max-w-[22rem]">
        <h1 className="text-[clamp(2.2rem,5vh,3.2rem)] leading-[0.96] tracking-[-0.035em]">
          <span className="block font-[300] text-ink-2">Lucky</span>
          <span className="block font-[700]">Staff Member</span>
        </h1>
        <LoginForm />
      </div>
    </main>
  );
}
