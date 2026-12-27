export default {
  output: "standalone",
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1"],
  experimental: { proxyClientMaxBodySize: "35mb" },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination:
          (process.env.BACKEND_URL || "http://backend:8000") + "/:path*",
      },
      {
        source: "/voice/:path*",
        destination: (process.env.AGENT_URL || "http://agent:8001") + "/:path*",
      },
    ];
  },
};
