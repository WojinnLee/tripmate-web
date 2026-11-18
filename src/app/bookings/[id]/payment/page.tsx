import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PaymentFlow } from "@/components/payment-flow";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id) || Number(id) > 2147483647) notFound();
  return <PaymentFlow key={id} bookingId={Number(id)} />;
}
export default function CheckoutPage(props: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<main id="main-content" className="container booking-page"><h1>Thanh toán</h1><p role="status">Đang kiểm tra đơn…</p></main>}><Content {...props} /></Suspense>;
}
