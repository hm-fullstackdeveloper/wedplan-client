import { NextResponse } from "next/server";

import { proxyList, proxyRequest } from "@/lib/express-api";

export const runtime = "nodejs";

/**
 * GET /api/admin/services → Express `GET /admin/services` (শুধু admin)
 * সব status-এর service, vendor public data সহ (credential ছাড়া)।
 */
export async function GET(request: Request) {
  return proxyList(request, "/admin/services", "services");
}

/**
 * DELETE /api/admin/services — শুধুমাত্র Admin।
 *
 * Client `body.id` পাঠায় (admin table-এর row id), Express path param
 * নেয় — তাই শুধু সেই id অক্ষত রেখে route translate করা হয়।
 * Ownership/role/404 সব Express `DELETE /services/:id`-এই চেক হয়।
 *
 * Vendor-এর delete পথ আলাদা: `/api/services/:id` — সেটা vendor-কে
 * নিজের service-র বাইরে অন্য কিছু মুছতে দেয় না।
 */
export async function DELETE(request: Request) {
  const cloned = request.clone();

  const body = (await cloned.json().catch(() => null)) as
    | Record<string, unknown>
    | null;

  const id = typeof body?.id === "string" ? body.id.trim() : "";

  if (!id) {
    return NextResponse.json({ error: "Invalid service ID." }, { status: 400 });
  }

  return proxyRequest(request, `/services/${encodeURIComponent(id)}`);
}
