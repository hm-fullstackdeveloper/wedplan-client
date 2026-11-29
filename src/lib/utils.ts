import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type WeddingCategory = {
  label: string;
  href: string;
};

/**
 * Single source of truth for the six wedding service categories shown on the
 * homepage category grid and in the footer.
 *
 * `href` points at the browse page with the real DB category value
 * (URL-encoded) so the `category` search param filters results on arrival.
 */
export const WEDDING_CATEGORIES: readonly WeddingCategory[] = [
  {
    label: "Photography & Videography",
    href: "/services?category=Photography",
  },
  { label: "Wedding Venues", href: "/services?category=Wedding%20Hall" },
  { label: "Decoration & Florist", href: "/services?category=Decoration" },
  { label: "Catering Services", href: "/services?category=Catering" },
  { label: "Makeup & Styling", href: "/services?category=Makeup%20Artist" },
  { label: "Wedding Fashion", href: "/services?category=Bridal%20Wear" },
];