// The seam, for what Node and a browser do differently: hashes and WebSockets. Not for the page.
export { createHash } from "node:crypto";
export { WebSocket } from "@earendil-works/pi-roam/v1/server";
/**
 * The longest edge in which the live editor's pictures come from the backend, 0 for the whole picture. Here both are on
 * one machine, and the page is sent the size it shows; a shell that asks over a slow way sets one of the backend's sizes.
 */
export const PICTURE_EDGE: number = 0;
