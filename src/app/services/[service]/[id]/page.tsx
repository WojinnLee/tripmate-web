import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ServiceBooking } from "@/components/service-booking";

export default function ServicePage({ params }: { params: Promise<{ service: string; id: string }> }) {
  return <Suspense fallback={<main className="container booking-page"><p role="status">Đang tải dịch vụ…</p></main>}><ServiceContent params={params} /></Suspense>;
}
async function ServiceContent({ params }: { params: Promise<{ service: string; id: string }> }) {
  const { service, id } = await params;
  if (!["hotels", "restaurants", "attractions"].includes(service) || !/^[1-9]\d*$/.test(id) || Number(id) > 2147483647) notFound();
  return <ServiceBooking key={`${service}:${id}`} service={service as "hotels" | "restaurants" | "attractions"} id={Number(id)} />;
}
