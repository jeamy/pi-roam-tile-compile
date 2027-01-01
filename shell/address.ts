// The seam, for where the backend is when nobody set it. The page imports it too, so nothing of Node's is here.

/** The address the one who runs this names, `""` without one. */
export const addressGiven = (): string => process.env.TILE_COMPILE_ADDRESS ?? "";
