import { describe, expect, it } from 'vitest'
import { CONTENT_SECURITY_POLICY, securityHeaders } from '../../apps/desktop/security-policy.js'

describe('renderer security policy', () => {
  it('生产 CSP 限制脚本、连接与对象', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self' file:")
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self' file:")
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'")
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'")
    expect(CONTENT_SECURITY_POLICY).toContain("form-action 'none'")
    expect(CONTENT_SECURITY_POLICY).not.toContain('unsafe-eval')
    expect(CONTENT_SECURITY_POLICY).not.toContain('http:')
    expect(CONTENT_SECURITY_POLICY).not.toContain('https:')
  })

  it('开发态不注入 CSP，避免阻断 HMR；生产态附加 CSP', () => {
    expect(securityHeaders({ dev: true })).toEqual({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    })
    expect(securityHeaders({ dev: false })['Content-Security-Policy']).toBe(CONTENT_SECURITY_POLICY)
  })
})
