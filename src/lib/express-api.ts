import { NextResponse } from "next/server";


export const EXPRESS_API_URL = (
  process.env.EXPRESS_API_URL ?? "http://localhost:5000"
).replace(/\/+$/, "");

export type ExpressFetchOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /**
   * Object হলে JSON.stringify করা হয়; string হলে যথাযথ্য হাতে পাঠানো হয়
   * (route handler proxy করার সময় body অক্ষত থাকে)।
   */
  body?: unknown;
  /** Raw `cookie` header from the incoming browser request. */
  cookie?: string | null;
  /** Extra query string, e.g. "?search=photo". */
  query?: string;
};

/**
 * Express-এ request পাঠায়। Browser-এর session cookie এগুলোতেই যায়,
 * তাই auth/role/ownership সব Express-এই যাচাই হয় (auth একবারই)।
 *
 * Network failure-এ 503 Response ফেরত হয় — UI-র error handling যেন
 * ভাঙবে না (component আগের মতোই `data.error` পড়তে পারে)।
 */
export async function expressFetch(
  path: string,
  options: ExpressFetchOptions = {},
): Promise<Response> {
  const { method = "GET", body, cookie, query = "" } = options;

  const headers: Record<string, string> = {};

  if (cookie) {
    headers.cookie = cookie;
  }

  const payload =
    typeof body === "string"
      ? body
      : body !== undefined
        ? JSON.stringify(body)
        : undefined;

  if (payload !== undefined) {
    headers["content-type"] = "application/json";
  }

  try {
    return await fetch(`${EXPRESS_API_URL}${path}${query}`, {
      method,
      headers,
      body: payload,
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { error: "Backend service is unavailable right now." },
      { status: 503 },
    );
  }
}


export async function forward(response: Response): Promise<NextResponse> {
  const text = await response.text();

  return new NextResponse(text, {
    status: response.status,
    headers: { "content-type": "application/json" },
  });
}


export async function proxyRequest(
  request: Request,
  path: string,
): Promise<NextResponse> {
  const rawMethod = (request.method ?? "GET").toUpperCase();
  const method = rawMethod === "HEAD" ? "GET" : rawMethod;

  const hasBody = method !== "GET";
  const body = hasBody ? await request.text() : undefined;

  const response = await expressFetch(path, {
    method: method as ExpressFetchOptions["method"],
    body,
    cookie: request.headers.get("cookie"),
  });

  return forward(response);
}

/**
 * List endpoint-এর পুরনো contract রাখার জন্য (যেমন `{ services: [...] }`)।
 *
 * Response-এর বাইরের shape বদলানো হয় না — data শুধু `key`-এর ভেতর রাখা হয়।
 * Express error (4xx/5xx) হলে body অক্ষত ফেরত, তাই `data.error` পড়া
 * component আগের মতোই কাজ করে।
 */
export async function proxyList(
  request: Request,
  path: string,
  key: string,
): Promise<NextResponse> {
  const response = await proxyRequest(request, path);
  const text = await response.text();

  if (!response.ok) {
    return new NextResponse(text, {
      status: response.status,
      headers: { "content-type": "application/json" },
    });
  }

  let list: unknown = [];

  try {
    list = JSON.parse(text);
  } catch {
    list = [];
  }

  return NextResponse.json({ [key]: list });
}
