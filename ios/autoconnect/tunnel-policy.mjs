export const publishInterval = 120_000;
export const startupTimeout = 90_000;
export const proofTimeout = 150_000;

export function retryDelay(failures) {
 return Math.min(60_000, 3_000 * 2 ** Math.max(0, failures - 1));
}

export function tunnelOutput(line) {
 return {
  origin: line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)?.[0],
  connected: /Registered tunnel connection/.test(line)
 };
}
