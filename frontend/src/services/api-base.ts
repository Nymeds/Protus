const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Endereço do backend. Quando a configuração aponta para localhost mas a tela foi aberta por
 * outro endereço (127.0.0.1 ou o IP da rede, como 10.10.10.52), troca o host pelo da página
 * e mantém a porta. Assim a tela e a API ficam no mesmo site e o cookie de sessão (SameSite=Lax)
 * continua sendo enviado.
 */
export function resolveApiBase(
  configured = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000',
  pageHostname = typeof window === 'undefined' ? null : window.location.hostname
) {
  if (!pageHostname) return configured
  try {
    const url = new URL(configured)
    if (!LOOPBACK_HOSTS.has(url.hostname) || url.hostname === pageHostname) return configured
    url.hostname = pageHostname
    return url.toString().replace(/\/$/, '')
  } catch {
    return configured
  }
}
