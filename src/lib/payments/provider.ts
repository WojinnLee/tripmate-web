/** Provider selection and verification boundary. Register live adapters here;
 * booking orchestration and customer screens depend on this facade only. */
export { eventSchema, providerEnabled, sessionDeadline, paymentProvider } from "./internal-provider";
export type { ProviderEvent, PaymentProvider, SignedEvent } from "./internal-provider";
