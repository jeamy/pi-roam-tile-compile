import type { RunRef } from "./contract.ts";

/** A run as one text: its id alone may be that of another folder's too. */
export const keyOf = ({ id, dir }: RunRef): string => JSON.stringify([id, dir]);
