import type { Metadata } from "next";
import { Suspense } from "react";
import { ForgotPasswordForm } from "@/components/forgot-password-form";
import { CatLoader } from "@/components/ui/cat-loader";

export const metadata: Metadata = {
  title: "Quên mật khẩu — TripMate",
  description: "Khôi phục quyền truy cập tài khoản TripMate bằng email đã đăng ký.",
};

export default function ForgotPasswordPage() {
  return (
    <Suspense
      fallback={
        <main id="main-content" className="auth-page">
          <section className="auth-page-card">
            <CatLoader label="Đang tải biểu mẫu khôi phục mật khẩu…" />
          </section>
        </main>
      }
    >
      <ForgotPasswordForm />
    </Suspense>
  );
}
