/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack(config) {
    // pdfjs-dist ships .mjs/.wasm that webpack may try to parse; keep it client-side only.
    config.resolve.fallback = { ...config.resolve.fallback, fs: false, canvas: false, encoding: false };
    return config;
  },
};
export default nextConfig;
