import { CatLoader } from "@/components/ui/cat-loader";

export default function Loading() {
  return (
    <main id="main-content" className="container">
      <CatLoader fullPage label="Đang tải trang…" />
    </main>
  );
}
