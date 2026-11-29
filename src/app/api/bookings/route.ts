import { proxyList, proxyRequest } from "@/lib/express-api";

export const runtime = "nodejs";

/**
 * GET /api/bookings → Express `GET /bookings`
 *
 * Role scoping Express-এ: customer → নিজের, vendor → নিজের service-এর,
 * admin → সব। Identity session cookie থেকে আসে, query param নয়।
 */
export async function GET(request: Request) {
  return proxyList(request, "/bookings", "bookings");
}

/**
 * POST /api/bookings → Express `POST /bookings` (শুধু customer)
 *
 * customerId কখনো body থেকে নেওয়া হয় না; service ownership, duplicate
 * check আর validation সব Express-এ।
 */
export async function POST(request: Request) {
  return proxyRequest(request, "/bookings");
}
