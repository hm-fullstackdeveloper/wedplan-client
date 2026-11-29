import { proxyRequest } from "@/lib/express-api";

export const runtime = "nodejs";

/**
 * PATCH /api/services/:id → Express `PATCH /services/:id`
 *
 * Vendor → শুধু নিজের service-র content + availability
 * Admin  → approval status + availability
 * Ownership, role, field validation, free-plan limit সব Express-এ চেক হয়।
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  return proxyRequest(request, `/services/${encodeURIComponent(id)}`);
}

/**
 * DELETE /api/services/:id → Express `DELETE /services/:id`
 * Vendor শুধু নিজের, admin যেকোনো service — filter Express-এই বসে।
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  return proxyRequest(request, `/services/${encodeURIComponent(id)}`);
}
