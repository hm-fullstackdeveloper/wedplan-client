import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
  qualities: [75, 90],
  remotePatterns: [
    {
      protocol: "https",
      hostname: "i.ibb.co",
    },
  ],
},

};

export default nextConfig;

 

