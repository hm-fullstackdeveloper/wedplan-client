import { proxyRequest } from "@/lib/express-api";

export const runtime = "nodejs";

/**
 * GET /api/services → Express `GET /services`
 *
 * Public listing (approved + active, newest/price sort, search/category/
 * location filter) সব এখন Express-এর একটাই endpoint-এ আছে — এখানে কোনো
 * query logic নেই। Vendor-এর নিজের list `/services/mine`, admin list
 * `/admin/services` — সেগুলো আলাদা route handler দিয়ে যায়।
 */
export async function GET(request: Request) {
  const url = new URL(request.url);

  return proxyRequest(request, `/services${url.search}`);
}

/**
 * POST /api/services → Express `POST /services` (শুধু vendor)
 *
 * vendorId/status/isActive নেওয়া, validation আর free-plan ৩টি service
 * limit — সব Express-এর দায়িত্ব; এখানে শুধু request forward হয়
 * (browser session cookie সহ), তাই identity আবারও session থেকে নিশ্চিত হয়।
 */
export async function POST(request: Request) {
  return proxyRequest(request, "/services");
}
