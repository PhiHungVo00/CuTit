import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';
import proxyAddr from '@fastify/proxy-addr';
import ipaddr from 'ipaddr.js';
import type { GatewayConfig } from '../config.js';

export function validProxyCidrs(cidrs: string[]): boolean {
  return cidrs.every((entry) => {
    const [address, prefix, extra] = entry.split('/');
    const family = isIP(address);
    return family !== 0 && extra === undefined &&
      (prefix === undefined || (/^\d+$/.test(prefix) && Number(prefix) > 0 && Number(prefix) <= (family === 4 ? 32 : 128)));
  });
}

export function trustGatewayProxy(config: GatewayConfig) {
  if (config.NODE_ENV !== 'production') return false;
  if (['127.0.0.1', '::1', 'localhost'].includes(config.HOST)) return 'loopback';
  if (!config.TRUST_PROXY_HOPS || !config.TRUST_PROXY_CIDRS.length) return false;
  const matches = proxyAddr.compile(config.TRUST_PROXY_CIDRS);
  return (address: string, hop: number) => hop < config.TRUST_PROXY_HOPS && matches(address, hop);
}

export function ipRateLimitKey({ ip }: FastifyRequest): string {
  if (isIP(ip) !== 6) return ip;
  const address = ipaddr.IPv6.parse(ip);
  if (address.isIPv4MappedAddress()) return address.toIPv4Address().toString();
  return `${address.parts.slice(0, 4).map((part) => part.toString(16)).join(':')}::/64`;
}
