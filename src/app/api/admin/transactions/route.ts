import { proxyList } from "@/lib/express-api";

export const runtime = "nodejs";

/**
 * GET /api/admin/transactions → Express `GET /admin/transactions`
 * (শুধু admin, read-only)
 *
 * Transaction status শুধু verified Stripe webhook বদলায় — কোনো
 * admin/manual update route নেই, তাই রেকর্ড কখনো নিজে থেকে "paid" হয় না।
 */
export async function GET(request: Request) {
  return proxyList(request, "/admin/transactions", "transactions");
}
