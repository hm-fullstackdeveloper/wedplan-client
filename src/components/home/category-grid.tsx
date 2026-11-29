"use client";

import Link from "next/link";
import {
  ArrowRight,
  Building,
  Camera,
  Flower2,
  Scissors,
  Shirt,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { motion, useReducedMotion, type Variants } from "framer-motion";

import { WEDDING_CATEGORIES } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;

const CATEGORY_DETAILS: Record<string, { icon: LucideIcon; blurb: string }> = {
  "Photography & Videography": {
    icon: Camera,
    blurb: "Photo and film teams to capture every moment of your celebration.",
  },
  "Wedding Venues": {
    icon: Building,
    blurb: "Halls and event spaces ready to host your ceremony and reception.",
  },
  "Decoration & Florist": {
    icon: Flower2,
    blurb: "Florists and decorators to style your venue with fresh, elegant details.",
  },
  "Catering Services": {
    icon: Utensils,
    blurb: "Caterers offering menus and service for celebrations of every size.",
  },
  "Makeup & Styling": {
    icon: Scissors,
    blurb: "Makeup artists and stylists to complete your wedding-day look.",
  },
  "Wedding Fashion": {
    icon: Shirt,
    blurb: "Bridal and groom wear collections to dress you for the big day.",
  },
};

export default function CategoryGrid() {
  const reduceMotion = useReducedMotion() ?? false;

  const containerVariants: Variants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: reduceMotion ? 0 : 0.07,
        delayChildren: reduceMotion ? 0 : 0.05,
      },
    },
  };

  const itemVariants: Variants = {
    hidden: { opacity: 0, y: reduceMotion ? 0 : 18 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: reduceMotion ? 0 : 0.5,
        ease: EASE,
      },
    },
  };

  return (
    <section
      aria-labelledby="categories-heading"
      className="bg-page py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={reduceMotion ? false : "hidden"}
          whileInView="visible"
          viewport={{ once: true, amount: 0.2 }}
          variants={containerVariants}
        >
          {/* Section Heading */}
          <motion.div
            variants={itemVariants}
            className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"
          >
            <div>
              <p className="text-sm font-semibold uppercase tracking-wider text-brand">
                Browse Categories
              </p>

              <h2
                id="categories-heading"
                className="mt-2 text-3xl font-bold text-text-primary sm:text-4xl"
              >
                Wedding Services by Category
              </h2>

              <p className="mt-3 max-w-xl text-sm text-text-secondary sm:text-base">
                Start with the service you need — each category opens our
                browse page with the right filter already applied.
              </p>
            </div>

            <Link
              href="/services"
              className="inline-flex items-center gap-2 text-sm font-semibold text-brand transition-colors hover:text-brand-dark"
            >
              View All Services
              <ArrowRight className="size-4" />
            </Link>
          </motion.div>

          {/* Category Cards */}
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {WEDDING_CATEGORIES.map((category) => {
              const details = CATEGORY_DETAILS[category.label];

              if (!details) {
                return null;
              }

              const Icon = details.icon;

              return (
                <motion.div key={category.href} variants={itemVariants}>
                  <Link
                    href={category.href}
                    className="group flex h-full flex-col rounded-2xl border border-border-custom bg-surface p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-lg"
                  >
                    <span className="flex size-12 items-center justify-center rounded-xl bg-brand-light text-brand transition-colors duration-200 group-hover:bg-brand-soft">
                      <Icon className="size-6" aria-hidden="true" />
                    </span>

                    <h3 className="mt-4 text-lg font-bold text-text-primary">
                      {category.label}
                    </h3>

                    <p className="mt-2 flex-1 text-sm leading-6 text-text-secondary">
                      {details.blurb}
                    </p>

                    <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-brand transition-colors group-hover:text-brand-dark">
                      Browse category
                      <ArrowRight
                        className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </span>
                  </Link>
                </motion.div>
              );
            })}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
