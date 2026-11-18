import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PaymentFlow } from "@/components/payment-flow";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f0-9-]{36}$/i.test(id)) notFound();
  return <PaymentFlow key={id} attemptId={id} />;
}
export default function PaymentPage(props: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<main id="main-content" className="container booking-page"><h1>Thanh toán</h1><p role="status">Đang tra cứu giao dịch…</p></main>}><Content {...props} /></Suspense>;
}
