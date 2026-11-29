"use client";

import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  MessageCircle,
  PartyPopper,
  Search,
  type LucideIcon,
} from "lucide-react";
import { motion, useReducedMotion, type Variants } from "framer-motion";

const EASE = [0.22, 1, 0.36, 1] as const;

type Step = {
  number: string;
  icon: LucideIcon;
  title: string;
  description: string;
};

const STEPS: Step[] = [
  {
    number: "01",
    icon: Search,
    title: "Browse Services",
    description:
      "Explore approved wedding services by category, location, and price, then shortlist the ones you love.",
  },
  {
    number: "02",
    icon: MessageCircle,
    title: "Contact the Vendor",
    description:
      "Send a booking request with your date and requirements, or message the vendor directly with your questions.",
  },
  {
    number: "03",
    icon: CalendarCheck,
    title: "Confirm the Booking",
    description:
      "Receive the vendor's response and keep every confirmed booking organized in your dashboard.",
  },
  {
    number: "04",
    icon: PartyPopper,
    title: "Enjoy the Day",
    description:
      "With the details sorted, focus on what matters most — celebrating with the people you love.",
  },
];

export default function HowItWorks() {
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
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="scroll-mt-24 bg-page py-16 sm:py-20"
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
                Simple Planning
              </p>

              <h2
                id="how-it-works-heading"
                className="mt-2 text-3xl font-bold text-text-primary sm:text-4xl"
              >
                How It Works
              </h2>

              <p className="mt-3 max-w-xl text-sm text-text-secondary sm:text-base">
                Four simple steps from your first search to enjoying your
                wedding day.
              </p>
            </div>

            <Link
              href="/services"
              className="inline-flex items-center gap-2 text-sm font-semibold text-brand transition-colors hover:text-brand-dark"
            >
              Browse Services
              <ArrowRight className="size-4" />
            </Link>
          </motion.div>

          {/* Step Cards */}
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step) => {
              const Icon = step.icon;

              return (
                <motion.article
                  key={step.number}
                  variants={itemVariants}
                  className="relative rounded-2xl border border-border-custom bg-surface p-6 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex size-10 items-center justify-center rounded-full bg-brand text-sm font-bold text-white">
                      {step.number}
                    </span>

                    <Icon
                      className="size-5 text-brand/60"
                      aria-hidden="true"
                    />
                  </div>

                  <h3 className="mt-4 text-lg font-bold text-text-primary">
                    {step.title}
                  </h3>

                  <p className="mt-2 text-sm leading-6 text-text-secondary">
                    {step.description}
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
