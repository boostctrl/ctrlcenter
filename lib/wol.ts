// Sending a Wake-on-LAN magic packet (#546): six 0xff bytes, then the
// machine's MAC address sixteen times, as one UDP datagram to port 9 at a
// broadcast address. A sleeping machine whose network card is set to wake
// on it starts. Nothing comes back: a packet sent is all that can be said.
// From a container, the broadcast reaches the LAN only with host networking
// or through a relay that forwards it (Help says so).
import dgram from "node:dgram";
import { DEFAULT_WAKE_ADDRESS, isMac } from "./mac";

export const WAKE_PORT = 9;

export function magicPacket(mac: string): Buffer {
  if (!isMac(mac)) throw new Error(`Not a MAC address: ${mac}`);
  const target = Buffer.from(mac.replace(/:/g, ""), "hex");
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array.from({ length: 16 }, () => target)]);
}

export function sendWake(mac: string, address = "", port = WAKE_PORT): Promise<void> {
  const packet = magicPacket(mac);
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    socket.once("error", (e) => {
      socket.close();
      reject(e);
    });
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, port, address || DEFAULT_WAKE_ADDRESS, (e) => {
        socket.close();
        if (e) reject(e);
        else resolve();
      });
    });
  });
}
