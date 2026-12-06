import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { currentUser } from "@/lib/auth/session";
import { AdminConsole } from "@/components/admin/admin-console";
import { CatLoader } from "@/components/ui/cat-loader";

async function AdminGate() {
  await connection();
  const user = await currentUser();
  if (!user) {
    return (
      <main id="main-content" className="container booking-page">
        <div className="booking-card">
          <h1>Yêu cầu đăng nhập Admin</h1>
          <p>Vui lòng đăng nhập bằng tài khoản quản trị viên để truy cập trang quản trị vận hành.</p>
          <div className="booking-actions">
            <Link className="button primary" href="/">Về trang chủ</Link>
          </div>
        </div>
      </main>
    );
  }
  if (user.role !== "ADMIN") {
    return (
      <main id="main-content" className="container booking-page">
        <div className="booking-card">
          <h1>Không có quyền truy cập</h1>
          <p>Chỉ tài khoản có vai trò Quản trị viên (ADMIN) mới được phép truy cập khu vực này.</p>
          <div className="booking-actions">
            <Link className="button primary" href="/">Về trang chủ</Link>
          </div>
        </div>
      </main>
    );
  }
  return <AdminConsole />;
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <main id="main-content" className="container booking-page">
          <CatLoader fullPage label="Đang kiểm tra quyền quản trị…" />
        </main>
      }
    >
      <AdminGate />
    </Suspense>
  );
}

