/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  webpack: (config) => {
    // @coinbase/cdp-sdk (pulled in by wagmi's Base Account connector) imports the
    // optional @x402/* payment packages; this app doesn't use x402, so stub them.
    config.resolve.alias = {
      ...config.resolve.alias,
      '@x402/core': false,
      '@x402/evm': false,
      '@x402/svm': false,
      '@x402/extensions': false,
      // MetaMask SDK's React Native storage; not needed in the browser
      '@react-native-async-storage/async-storage': false,
    }
    return config
  },
}

module.exports = nextConfig
