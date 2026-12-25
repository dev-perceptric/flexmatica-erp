import { BlockList, isIP } from "node:net";

const HIDDEN = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) HIDDEN.addSubnet(net, bits, "ipv4");
/** Everything outside 2000::/3 is private, local or a way to write an IPv4 address; so are two ranges inside it. */
const OPEN6 = new BlockList();
OPEN6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16]] as const) HIDDEN.addSubnet(net, bits, "ipv6");
/** An address on the open internet: not this computer, not a private network, not one kept for something else. */
export const isPublic = (ip: string) => (isIP(ip) === 4 ? !HIDDEN.check(ip, "ipv4") : isIP(ip) === 6 && OPEN6.check(ip, "ipv6") && !HIDDEN.check(ip, "ipv6"));
