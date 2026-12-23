// Simulated name resolution and round trips for `ping`: a page cannot send ICMP, so every host gets a fixed address
// and distance derived from its name.
export type PingTarget = { name: string; address: string; /** Usual round trip in ms. */ distance: number };

const KNOWN: Record<string, [address: string, distance: number]> = {
  localhost: ["127.0.0.1", 0.04],
  "127.0.0.1": ["127.0.0.1", 0.04],
  "192.168.1.1": ["192.168.1.1", 1.8],
  _gateway: ["192.168.1.1", 1.8],
  "ubuntu.com": ["185.125.190.21", 42],
  "8.8.8.8": ["8.8.8.8", 14],
  "1.1.1.1": ["1.1.1.1", 9],
};

/** Null for a name that cannot be resolved. */
export function pingTarget(name: string, hostname: string): PingTarget | null {
  const [address, distance] = KNOWN[name === hostname ? "localhost" : name] ?? [];
  if (address) return { name, address, distance: distance! };
  const literal = /^\d{1,3}(\.\d{1,3}){3}$/.test(name);
  if (!literal && !/^[a-z\d-]+(\.[a-z\d-]+)+$/i.test(name)) return null;
  const hash = [...name].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
  const octets = [104, 16 + (hash % 16), (hash >>> 8) % 256, 1 + ((hash >>> 16) % 254)];
  return { name, address: literal ? name : octets.join("."), distance: 12 + (hash % 60) };
}

export const pingHeader = ({ name, address }: PingTarget) => `PING ${name} (${address}) 56(84) bytes of data.\n`;

/** One reply; its round trip wanders around the target's usual distance. */
export function pingReply({ name, address, distance }: PingTarget, seq: number) {
  const time = distance * (0.9 + Math.random() * 0.25);
  const from = name === address ? address : `${name} (${address})`;
  const text = `64 bytes from ${from}: icmp_seq=${seq} ttl=${distance < 5 ? 64 : 53} time=${time.toFixed(distance < 1 ? 3 : distance < 10 ? 2 : 1)} ms\n`;
  return { time, text };
}

export function pingStatistics({ name }: PingTarget, times: number[], ms: number) {
  const count = times.length;
  const average = times.reduce((sum, time) => sum + time, 0) / Math.max(1, count);
  const spread = Math.sqrt(times.reduce((sum, time) => sum + (time - average) ** 2, 0) / Math.max(1, count));
  const rtt = [Math.min(...times), average, Math.max(...times), spread].map((value) => value.toFixed(3)).join("/");
  return `\n--- ${name} ping statistics ---\n${count} packets transmitted, ${count} received, 0% packet loss, time ${ms}ms\n${count ? `rtt min/avg/max/mdev = ${rtt} ms\n` : ""}`;
}
