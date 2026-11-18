import { Suspense } from "react";
import { notFound } from "next/navigation";
import { TripDetail } from "@/components/trip-detail";

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) notFound();
  return <TripDetail tripId={Number(id)} />;
}

export default function TripPage(props: { params: Promise<{ id: string }> }) {
  return (
    <Suspense
      fallback={
        <main id="main-content" className="container booking-page">
          <h1>Chi tiết chuyến đi</h1>
          <p role="status">Đang tải thông tin chuyến đi…</p>
        </main>
      }
    >
      <Detail params={props.params} />
    </Suspense>
  );
}
