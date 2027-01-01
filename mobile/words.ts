import { useMessages } from "../shell/page.ts";
import { mobileMessages } from "./messages.ts";

export const useMobileWords = () => useMessages(mobileMessages).t;
export type MobileWords = ReturnType<typeof useMobileWords>;
