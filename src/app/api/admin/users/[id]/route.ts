import { proxyRequest } from "@/lib/express-api";

export const runtime = "nodejs";

/**
 * PATCH /api/admin/users/:id → Express `PATCH /admin/users/:id`
 *
 * শুধু block/unblock। নিজের account block করা যায় না, role পরিবর্তনের
 * কোনো endpoint নেই — সব Express-এর admin route-এই আছে।
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  return proxyRequest(request, `/admin/users/${encodeURIComponent(id)}`);
}
