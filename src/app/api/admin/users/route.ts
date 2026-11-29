import { proxyList } from "@/lib/express-api";

export const runtime = "nodejs";

/**
 * GET /api/admin/users → Express `GET /admin/users` (শুধু admin)
 *
 * User list Express projection থেকে আসে, তাই password/token কখনো
 * response-এ যায় না। Role check Express-এর `requireRole('admin')`-এ।
 */
export async function GET(request: Request) {
  return proxyList(request, "/admin/users", "users");
}
