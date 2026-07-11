import { lookup } from "node:dns/promises";
import net from "node:net";

export interface UrlSecurityOptions {
	allowHttp?: boolean;
	allowLocalhost?: boolean;
	allowPrivateNetwork?: boolean;
	allowedHosts?: string[];
	blockedHosts?: string[];
	resolveDns?: boolean;
}

export function normalizeHost(hostname: string): string {
	return hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

export function isLocalhost(hostname: string): boolean {
	const host = normalizeHost(hostname);
	return host === "localhost" || host === "::1" || host === "0:0:0:0:0:0:0:1" || host.startsWith("127.");
}

function ipv4ToInt(ip: string): number | undefined {
	const parts = ip.split(".").map((part) => Number(part));
	if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return undefined;
	return (((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!) >>> 0;
}

function inCidr4(ip: string, base: string, bits: number): boolean {
	const value = ipv4ToInt(ip);
	const baseValue = ipv4ToInt(base);
	if (value === undefined || baseValue === undefined) return false;
	const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
	return (value & mask) === (baseValue & mask);
}

export function isPrivateIpLiteral(hostname: string): boolean {
	const host = normalizeHost(hostname);
	if (net.isIP(host) === 4) {
		return (
			inCidr4(host, "10.0.0.0", 8) ||
			inCidr4(host, "172.16.0.0", 12) ||
			inCidr4(host, "192.168.0.0", 16) ||
			inCidr4(host, "169.254.0.0", 16) ||
			inCidr4(host, "100.64.0.0", 10) ||
			inCidr4(host, "0.0.0.0", 8)
		);
	}
	if (net.isIP(host) === 6) {
		return host === "::" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:");
	}
	return false;
}

export function isPrivateOrLocalHostLiteral(hostname: string): boolean {
	return isLocalhost(hostname) || isPrivateIpLiteral(hostname);
}

function matchesHostList(hostname: string, list: string[] | undefined): boolean {
	if (!list || list.length === 0) return false;
	const host = normalizeHost(hostname);
	return list.some((entry) => {
		const pattern = normalizeHost(entry.trim());
		if (!pattern) return false;
		if (pattern.startsWith("*.")) {
			const suffix = pattern.slice(1);
			return host.endsWith(suffix) && host.length > suffix.length;
		}
		return host === pattern;
	});
}

export async function validateUrl(rawUrl: string, options: UrlSecurityOptions = {}): Promise<URL> {
	let url: URL;
	try {
		url = new URL(rawUrl);
	} catch {
		throw new Error(`Invalid URL: ${rawUrl}`);
	}

	if (url.username || url.password) throw new Error("URLs with embedded credentials are not allowed");
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`Unsupported URL protocol: ${url.protocol}`);
	if (url.protocol === "http:" && !options.allowHttp) throw new Error("HTTP URLs are disabled; use HTTPS or enable allowHttp");

	const hostname = normalizeHost(url.hostname);
	if (matchesHostList(hostname, options.blockedHosts)) throw new Error(`Host is blocked: ${hostname}`);
	if (options.allowedHosts && options.allowedHosts.length > 0 && !matchesHostList(hostname, options.allowedHosts)) {
		throw new Error(`Host is not in allowedHosts: ${hostname}`);
	}

	if (isLocalhost(hostname) && !options.allowLocalhost) throw new Error(`Localhost is disabled: ${hostname}`);
	if (isPrivateIpLiteral(hostname) && !options.allowPrivateNetwork) throw new Error(`Private network hosts are disabled: ${hostname}`);

	if (options.resolveDns && net.isIP(hostname) === 0) {
		try {
			const addresses = await lookup(hostname, { all: true, verbatim: true });
			for (const address of addresses) {
				if (isLocalhost(address.address) && !options.allowLocalhost) throw new Error(`DNS resolves to localhost: ${address.address}`);
				if (isPrivateIpLiteral(address.address) && !options.allowPrivateNetwork) throw new Error(`DNS resolves to private network: ${address.address}`);
			}
		} catch (error) {
			if (error instanceof Error && error.message.startsWith("DNS resolves")) throw error;
			throw new Error(`Could not resolve host ${hostname}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	url.username = "";
	url.password = "";
	return url;
}

export function buildSearchUrl(baseUrl: string): URL {
	const url = new URL(baseUrl);
	const basePath = url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`;
	url.pathname = new URL("search", `${url.protocol}//${url.host}${basePath}`).pathname;
	url.search = "";
	hashSafeClear(url);
	return url;
}

function hashSafeClear(url: URL) {
	url.hash = "";
}
