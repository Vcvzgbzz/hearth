/**
 * Which tailnet machine is behind a socket address, as this machine's tailscaled knows it. The
 * local API answers on a socket only processes on this machine can open, so its answer is the
 * tailnet's own word on who is calling, independent of any token the caller presents. Where that
 * socket cannot be asked from Node (Windows: tailscaled identifies the caller of its named pipe in a
 * way Node's pipes do not allow), the `tailscale` command asks it instead.
 */
import { execFile } from "node:child_process";
import { request } from "node:http";

/** A tailnet machine: its stable node ID, which survives renames, and what to show for it. */
export interface TailnetNode {
  id: string;
  name: string;
  login: string;
}

/** Ask who is at addr:port. Null when the address is not on the tailnet; throws when tailscaled cannot be asked. */
export type Whois = (addr: string, port: number) => Promise<TailnetNode | null>;

export function tailscaleWhois(socketPath: string, timeoutMs = 2000): Whois {
  return (addr, port) =>
    new Promise((resolve, reject) => {
      const req = request(
        // tailscaled checks the Host header on its local API; this is the name its own CLI sends.
        { socketPath, path: `/localapi/v0/whois?addr=${encodeURIComponent(at(addr, port))}`, headers: { Host: "local-tailscaled.sock" }, timeout: timeoutMs },
        (res) => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (c: string) => (body += c));
          res.on("end", () => {
            if (res.statusCode === 404) return resolve(null);
            if (res.statusCode !== 200) return reject(new Error(`tailscaled answered ${res.statusCode}`));
            try {
              resolve(nodeOf(body));
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      req.on("timeout", () => req.destroy(new Error("tailscaled did not answer")));
      req.on("error", reject);
      req.end();
    });
}

/** The same question put through the `tailscale` command, for a machine whose socket Node cannot ask. */
export function tailscaleCliWhois(command: string, timeoutMs = 2000): Whois {
  return (addr, port) =>
    new Promise((resolve, reject) => {
      execFile(command, ["whois", "--json", at(addr, port)], { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
        if (err) {
          if (/peer not found/i.test(stderr)) return resolve(null);
          const said = stderr.trim().split("\n")[0];
          return reject(new Error(`${command} whois failed: ${said || err.message}`));
        }
        try {
          resolve(nodeOf(stdout));
        } catch (e) {
          reject(e);
        }
      });
    });
}

function at(addr: string, port: number): string {
  const ip = addr.replace(/^::ffff:/, "");
  return ip.includes(":") ? `[${ip}]:${port}` : `${ip}:${port}`;
}

/** The node a whois answer names; throws when it names none. */
function nodeOf(body: string): TailnetNode {
  let j: { Node?: { StableID?: unknown; Name?: unknown }; UserProfile?: { LoginName?: unknown } };
  try {
    j = JSON.parse(body) as typeof j;
  } catch {
    throw new Error("tailscaled answered something that is not JSON");
  }
  const id = j.Node?.StableID;
  if (typeof id !== "string" || id === "") throw new Error("tailscaled named no node");
  return {
    id,
    name: typeof j.Node?.Name === "string" ? j.Node.Name.replace(/\.$/, "") : "",
    login: typeof j.UserProfile?.LoginName === "string" ? j.UserProfile.LoginName : "",
  };
}
