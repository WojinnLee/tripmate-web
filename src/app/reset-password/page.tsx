import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { CatLoader } from "@/components/ui/cat-loader";

export const metadata: Metadata = {
  title: "Đặt lại mật khẩu — TripMate",
  description: "Xác minh liên kết khôi phục và thiết lập mật khẩu mới cho tài khoản TripMate.",
};

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <main id="main-content" className="auth-page">
          <section className="auth-page-card">
            <CatLoader label="Đang tải trang đặt lại mật khẩu…" />
          </section>
        </main>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
