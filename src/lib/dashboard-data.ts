import { headers } from "next/headers";

import { expressFetch } from "./express-api";

/**
 * Client → Express data layer.
 *
 * আগে এই file MongoDB-তে সরাসরি query করত; এখন প্রতিটি getter শুধু
 * Express API-তে request পাঠায় ও response-কে UI row shape-এ রূপান্তর করে।
 *
 * - Query / join / aggregation / authorization → শুধু Express-এ
 *   (serviceRoutes, bookingRoutes, adminRoutes, vendorRoutes)
 * - Identity কখনো URL/body/param-এ যায় না: browser-এর Better Auth session
 *   cookie Express-এ forward হয়, Express নিজে MongoDB `session` collection
 *   থেকে verify করে। তাই এখানে পাঠানো id-তে কোনো ভরসা নেই।
 * - Public route-এ (homepage/browse/details) কোনো cookie যায় না,
 *   তাই public page dynamic হয়ে যায় না।
 */

type Doc = Record<string, unknown>;

function firstImage(images: unknown): string | null {
  if (Array.isArray(images)) {
    const first = images.find((item) => typeof item === "string" && item);
    return typeof first === "string" ? first : null;
  }

  if (typeof images === "string" && images) {
    return images;
  }

  return null;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asDateString(value: unknown): string {
  if (!value) {
    return "";
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return String(value);
}

/** Session cookie — server component-এর header থেকে, শুধু auth route-এ। */
async function sessionCookie(): Promise<string | null> {
  try {
    const store = await headers();
    return store.get("cookie");
  } catch {
    return null;
  }
}

/**
 * Express GET request। non-200 বা নেটওয়ার্ক ব্যর্থ হলে `null`/default
 * ফেরত — UI-র empty state আগের মতোই কাজ করে, crash হয় না।
 */
async function readJson<T>(
  path: string,
  options: { auth?: boolean } = {},
): Promise<T | null> {
  const cookie = options.auth === false ? null : await sessionCookie();

  const response = await expressFetch(path, { cookie });

  if (!response.ok) {
    return null;
  }

  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function asDoc(value: unknown): Doc | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Doc)
    : undefined;
}

export type BookingRow = {
  id: string;
  status: string;
  eventDate: string;
  eventLocation: string;
  message: string;
  createdAt: string;
  serviceId: string;
  serviceName: string;
  serviceImage: string | null;
  servicePrice: number | null;
  serviceCategory: string;
  vendorId: string;
  vendorName: string;
  vendorBusinessName: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
};

/**
 * Express প্রতিটি booking-এর সঙ্গে `service`, `vendor`, `customer` নিরাপদ
 * তথ্য জোড়া দিয়ে দেয় — এখানে শুধু row তৈরি হয়, query নয়।
 */
function mapBooking(doc: Doc): BookingRow {
  const service = asDoc(doc.service);
  const vendor = asDoc(doc.vendor);
  const customer = asDoc(doc.customer);

  return {
    id: String(doc._id),
    status: asString(doc.status, "pending"),
    eventDate: asDateString(doc.eventDate),
    eventLocation: asString(doc.eventLocation),
    message: asString(doc.message),
    createdAt: asDateString(doc.createdAt),
    serviceId: String(doc.serviceId ?? ""),
    serviceName: asString(service?.serviceName, "Service removed"),
    serviceImage: firstImage(service?.images),
    servicePrice: asNumber(service?.price),
    serviceCategory: asString(service?.category),
    vendorId: String(doc.vendorId ?? ""),
    vendorName: asString(vendor?.name, "Vendor"),
    vendorBusinessName: asString(vendor?.businessName),
    customerId: String(doc.customerId ?? ""),
    customerName: asString(customer?.name, "Customer"),
    customerEmail: asString(customer?.email),
  };
}

function mapBookings(docs: unknown): BookingRow[] {
  return Array.isArray(docs) ? docs.map((doc) => mapBooking(asDoc(doc) ?? {})) : [];
}

/**
 * Identity সবসময় session থেকে Express নিজে ঠিক করে — নিচের id parameter
 * কেবল call site-এর সঙ্গে রাখা আছে, কোনো কাজে লাগে না (trusted নয়)।
 */
export async function getCustomerBookings(customerId: string) {
  void customerId;
  return mapBookings(await readJson("/bookings"));
}

export async function getAllBookings() {
  return mapBookings(await readJson("/bookings"));
}

export async function getVendorBookings(vendorId: string) {
  void vendorId;
  return mapBookings(await readJson("/bookings"));
}

export type BookingCounts = {
  total: number;
  pending: number;
  accepted: number;
  rejected: number;
  cancelled: number;
};

const EMPTY_COUNTS: BookingCounts = {
  total: 0,
  pending: 0,
  accepted: 0,
  rejected: 0,
  cancelled: 0,
};

export function getCustomerBookingCounts(customerId: string): Promise<BookingCounts> {
  void customerId;
  return readJson<BookingCounts>("/bookings/counts").then(
    (counts) => counts ?? { ...EMPTY_COUNTS },
  );
}

export function getVendorBookingCounts(vendorId: string): Promise<BookingCounts> {
  void vendorId;
  return readJson<BookingCounts>("/bookings/counts").then(
    (counts) => counts ?? { ...EMPTY_COUNTS },
  );
}

export type ServiceRow = {
  id: string;
  serviceName: string;
  category: string;
  description: string;
  price: number | null;
  location: string;
  images: string[];
  status: string;
  isActive: boolean;
  createdAt: string;
  vendorId: string;
  vendorName: string;
  vendorBusinessName: string;
  vendorEmail: string;
};

/** Express list endpoint প্রতিটি service-এর সঙ্গে `vendor` public তথ্য দেয়। */
function mapService(service: Doc): ServiceRow {
  const vendor = asDoc(service.vendor);

  const images = Array.isArray(service.images)
    ? service.images.filter((item): item is string => typeof item === "string")
    : typeof service.images === "string" && service.images
      ? [service.images]
      : [];

  return {
    id: String(service._id),
    serviceName: asString(service.serviceName, "Untitled service"),
    category: asString(service.category),
    description: asString(service.description),
    price: asNumber(service.price),
    location: asString(service.location),
    images,
    status: asString(service.status, "pending"),
    isActive: service.isActive !== false,
    createdAt: asDateString(service.createdAt),
    vendorId: String(service.vendorId ?? ""),
    vendorName: asString(vendor?.name, "Vendor"),
    vendorBusinessName: asString(vendor?.businessName),
    vendorEmail: asString(vendor?.email),
  };
}

function mapServices(docs: unknown): ServiceRow[] {
  return Array.isArray(docs)
    ? docs.map((doc) => mapService(asDoc(doc) ?? {}))
    : [];
}

export async function getVendorServices(vendorId: string) {
  void vendorId;
  return mapServices(await readJson("/services/mine"));
}

export async function getVendorService(
  vendorId: string,
  serviceId: string,
): Promise<ServiceRow | null> {
  void vendorId;

  const doc = await readJson(`/services/mine/${encodeURIComponent(serviceId)}`);
  const service = asDoc(doc);

  return service ? mapService(service) : null;
}

export async function getAdminServices() {
  return mapServices(await readJson("/admin/services"));
}

export type VendorStats = {
  totalServices: number;
  activeServices: number;
  approvedServices: number;
  pendingServices: number;
  pendingBookings: number;
  acceptedBookings: number;
  subscriptionPlan: string;
};

export async function getVendorStats(
  vendorId: string,
  subscriptionPlan: string | null | undefined,
): Promise<VendorStats> {
  void vendorId;

  const stats = await readJson<Partial<VendorStats>>("/vendor/stats");

  return {
    totalServices: Number(stats?.totalServices ?? 0),
    activeServices: Number(stats?.activeServices ?? 0),
    approvedServices: Number(stats?.approvedServices ?? 0),
    pendingServices: Number(stats?.pendingServices ?? 0),
    pendingBookings: Number(stats?.pendingBookings ?? 0),
    acceptedBookings: Number(stats?.acceptedBookings ?? 0),
    // Express session user থেকে আসে — expired premium এখানেই ধরা পড়ে।
    subscriptionPlan: stats?.subscriptionPlan || subscriptionPlan || "free",
  };
}

export type AdminStats = {
  totalUsers: number;
  totalVendors: number;
  totalCustomers: number;
  totalServices: number;
  pendingServices: number;
  totalTransactions: number;
};

export async function getAdminStats(): Promise<AdminStats> {
  const stats = await readJson<Partial<AdminStats>>("/admin/stats");

  return {
    totalUsers: Number(stats?.totalUsers ?? 0),
    totalVendors: Number(stats?.totalVendors ?? 0),
    totalCustomers: Number(stats?.totalCustomers ?? 0),
    totalServices: Number(stats?.totalServices ?? 0),
    pendingServices: Number(stats?.pendingServices ?? 0),
    totalTransactions: Number(stats?.totalTransactions ?? 0),
  };
}

export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  isBlocked: boolean;
  businessName: string;
  subscriptionPlan: string;
  image: string | null;
  createdAt: string;
};

export async function getAdminUsers(): Promise<AdminUserRow[]> {
  const users = await readJson("/admin/users");

  if (!Array.isArray(users)) {
    return [];
  }

  return users.map((raw) => {
    const user = asDoc(raw) ?? {};

    return {
      id: String(user._id),
      name: asString(user.name, "WedPlan user"),
      email: asString(user.email),
      role: asString(user.role, "customer"),
      isBlocked: user.isBlocked === true,
      businessName: asString(user.businessName),
      subscriptionPlan: asString(user.subscriptionPlan, "free"),
      image: typeof user.image === "string" ? user.image : null,
      createdAt: asDateString(user.createdAt),
    };
  });
}

export type TransactionRow = {
  id: string;
  vendorId: string;
  vendorName: string;
  vendorBusinessName: string;
  vendorEmail: string;
  plan: string;
  amount: number | null;
  currency: string;
  status: string;
  stripeSessionId: string;
  stripeSubscriptionId: string;
  createdAt: string;
};

export async function getAdminTransactions(): Promise<TransactionRow[]> {
  const transactions = await readJson("/admin/transactions");

  if (!Array.isArray(transactions)) {
    return [];
  }

  return transactions.map((raw) => {
    const transaction = asDoc(raw) ?? {};
    const vendor = asDoc(transaction.vendor);

    return {
      id: String(transaction._id),
      vendorId: String(transaction.vendorId ?? ""),
      vendorName: asString(vendor?.name, "Vendor"),
      vendorBusinessName: asString(vendor?.businessName),
      vendorEmail: asString(vendor?.email),
      plan: asString(transaction.plan, "premium"),
      amount: asNumber(transaction.amount),
      currency: asString(transaction.currency, "usd"),
      status: asString(transaction.status, "pending"),
      stripeSessionId: asString(transaction.stripeSessionId),
      stripeSubscriptionId: asString(transaction.stripeSubscriptionId),
      createdAt: asDateString(transaction.createdAt),
    };
  });
}

/** Homepage — শুধু approved + active, নতুন আগে, সর্বোচ্চ ৬টি (public route)। */
export async function getLatestServices() {
  const services = await readJson("/services?limit=6", { auth: false });

  return mapServices(services);
}

export type BrowseServiceFilters = {
  search?: string;
  category?: string;
  location?: string;
  sort?: string;
};

/**
 * Browse Services — শুধু approved ও active service।
 * সব filters একসাথে Express-এর একটি query-তে যায় (search/category/location/sort)।
 */
export async function getBrowseServices(filters: BrowseServiceFilters = {}) {
  const query = new URLSearchParams();

  const search = filters.search?.trim();
  if (search) query.set("search", search);

  const category = filters.category?.trim();
  if (category) query.set("category", category);

  const location = filters.location?.trim();
  if (location) query.set("location", location);

  const sort = filters.sort?.trim();
  if (sort) query.set("sort", sort);

  const services = await readJson(`/services?${query.toString()}`, {
    auth: false,
  });

  return mapServices(services);
}

/** Filter-এর জন্য category তালিকা DB-র নিজের approved+active values থেকে আসে। */
export async function getBrowseCategories(): Promise<string[]> {
  const categories = await readJson("/services/categories", { auth: false });

  return Array.isArray(categories) ? categories : [];
}

export type ServiceDetails = {
  service: ServiceRow;
  vendor: {
    id: string;
    name: string;
    businessName: string;
    email: string;
    image: string;
  };
};

/**
 * Service Details — শুধু approved ও active service।
 * Express vendor-এর শুধু public field projection দেয়, তাই
 * password/token/credential response-এ কখনো আসে না।
 */
export async function getServiceDetails(
  serviceId: string,
): Promise<ServiceDetails | null> {
  const doc = await readJson(`/services/${encodeURIComponent(serviceId)}`, {
    auth: false,
  });

  const raw = asDoc(doc);

  if (!raw || !raw._id) {
    return null;
  }

  const vendor = asDoc(raw.vendor);

  return {
    service: mapService(raw),
    vendor: {
      id: String(raw.vendorId ?? ""),
      name: asString(vendor?.name, "Vendor"),
      businessName: asString(vendor?.businessName),
      email: asString(vendor?.email),
      image: asString(vendor?.image),
    },
  };
}
