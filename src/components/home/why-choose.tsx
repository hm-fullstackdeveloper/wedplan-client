"use client";

import {
  BadgeCheck,
  ClipboardCheck,
  Lock,
  Tag,
  type LucideIcon,
} from "lucide-react";
import { motion, useReducedMotion, type Variants } from "framer-motion";

const EASE = [0.22, 1, 0.36, 1] as const;

type Benefit = {
  icon: LucideIcon;
  title: string;
  description: string;
};

const BENEFITS: Benefit[] = [
  {
    icon: BadgeCheck,
    title: "Verified Vendors",
    description:
      "Vendor profiles are checked before they reach your search, so you can browse trusted wedding professionals with confidence.",
  },
  {
    icon: Lock,
    title: "Secure Booking",
    description:
      "Send booking requests through WedPlan and keep every confirmation in one place, from first enquiry to the event itself.",
  },
  {
    icon: Tag,
    title: "Transparent Pricing",
    description:
      "Compare prices up front on every listing, so you know what to expect before you make contact with a vendor.",
  },
  {
    icon: ClipboardCheck,
    title: "Admin-Approved Listings",
    description:
      "Listings go live only after admin review, which keeps the marketplace clean, relevant, and trustworthy.",
  },
];

export default function WhyChoose() {
  const reduceMotion = useReducedMotion() ?? false;

  const containerVariants: Variants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: reduceMotion ? 0 : 0.08,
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
      aria-labelledby="why-choose-heading"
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
          <motion.div variants={itemVariants} className="mb-10 max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-wider text-brand">
              Why WedPlan
            </p>

            <h2
              id="why-choose-heading"
              className="mt-2 text-3xl font-bold text-text-primary sm:text-4xl"
            >
              Why Choose WedPlan
            </h2>

            <p className="mt-3 max-w-xl text-sm text-text-secondary sm:text-base">
              Planning a wedding is stressful enough — WedPlan keeps the search
              for trusted wedding services simple, safe, and straightforward.
            </p>
          </motion.div>

          {/* Benefit Cards */}
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {BENEFITS.map((benefit) => {
              const Icon = benefit.icon;

              return (
                <motion.article
                  key={benefit.title}
                  variants={itemVariants}
                  className="rounded-2xl border border-border-custom bg-surface p-6 shadow-sm"
                >
                  <span className="flex size-12 items-center justify-center rounded-xl bg-brand-light text-brand">
                    <Icon className="size-6" aria-hidden="true" />
                  </span>

                  <h3 className="mt-4 text-lg font-bold text-text-primary">
                    {benefit.title}
                  </h3>

                  <p className="mt-2 text-sm leading-6 text-text-secondary">
                    {benefit.description}
                  </p>
                </motion.article>
              );
            })}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
