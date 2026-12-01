import type { NextConfig } from 'next'

/**
 * API_PROXY_TARGET (opcional): o Next repassa /api/* para o backend, e o navegador fala só
 * com a origem do frontend. Usado no GitHub Codespaces, onde frontend e backend ficam em
 * endereços diferentes e o cookie de sessão precisa ser da mesma origem do frontend.
 * Localmente fica vazio e o navegador chama o backend direto (NEXT_PUBLIC_API_URL).
 */
const apiProxyTarget = process.env.API_PROXY_TARGET?.trim().replace(/\/$/, '')

const nextConfig: NextConfig = {
  ...(apiProxyTarget
    ? {
        async rewrites() {
          return [
            { source: '/api/:path*', destination: `${apiProxyTarget}/api/:path*` },
            { source: '/health', destination: `${apiProxyTarget}/health` },
          ]
        },
      }
    : {}),
}

export default nextConfig
