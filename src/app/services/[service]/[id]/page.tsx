import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ServiceBooking } from "@/components/service-booking";
import { CatLoader } from "@/components/ui/cat-loader";

export default function ServicePage({ params }: { params: Promise<{ service: string; id: string }> }) {
  return <Suspense fallback={<main className="container booking-page"><CatLoader fullPage label="Đang tải dịch vụ…" /></main>}><ServiceContent params={params} /></Suspense>;
}
async function ServiceContent({ params }: { params: Promise<{ service: string; id: string }> }) {
  const { service, id } = await params;
  if (!["hotels", "restaurants", "attractions"].includes(service) || !/^[1-9]\d*$/.test(id) || Number(id) > 2147483647) notFound();
  return <ServiceBooking key={`${service}:${id}`} service={service as "hotels" | "restaurants" | "attractions"} id={Number(id)} />;
}
