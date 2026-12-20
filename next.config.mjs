const backend = process.env.BACKEND_URL || 'http://127.0.0.1:8100'

export default {
  devIndicators: false,
  output: process.env.BACKEND_URL ? 'standalone' : undefined,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${backend}/api/:path*` }]
  }
}
