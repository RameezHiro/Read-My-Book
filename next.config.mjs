/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [{ source: '/(.*)', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
    ] }];
  },
  webpack(config) {
    // pdfjs-dist ships .mjs/.wasm that webpack may try to parse; keep it client-side only.
    config.resolve.fallback = { ...config.resolve.fallback, fs: false, canvas: false, encoding: false };
    return config;
  },
};
export default nextConfig;
