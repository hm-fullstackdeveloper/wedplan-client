import { proxyRequest } from "@/lib/express-api";

export const runtime = "nodejs";

/**
 * PATCH /api/bookings/:id → Express `PATCH /bookings/:id`
 *
 * Customer → শুধু নিজের pending booking cancel
 * Vendor   → শুধু নিজের service-এর pending booking accept/reject
 * Admin    → কোনো status change করতে পারে না
 * Ownership ও atomic status guard দুটোই Express-এ (একবার process হলে
 * আর বদলানো যায় না)।
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  return proxyRequest(request, `/bookings/${encodeURIComponent(id)}`);
}
