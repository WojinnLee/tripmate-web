import { Suspense } from "react";
import { notFound } from "next/navigation";
import { BookingOrders } from "@/components/booking-orders";

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) notFound();
  return <BookingOrders bookingId={Number(id)} />;
}

export default function BookingPage(props: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<main id="main-content" className="container booking-page"><h1>Chi tiết đơn</h1><p role="status">Đang tải đơn đặt dịch vụ…</p></main>}>
      <Detail params={props.params} />
    </Suspense>
  );
}
