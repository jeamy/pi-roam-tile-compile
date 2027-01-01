// The seam, for where the backend is: where this page came from, by one name for all.
import type * as Pi from "../../shell/address.ts";
import { BACKEND } from "../place.ts";

export const addressGiven: typeof Pi.addressGiven = () => BACKEND;
