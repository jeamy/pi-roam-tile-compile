import { useMessages } from "../shell/page.ts";
import { previewMessages } from "./messages.ts";

export const usePreviewWords = () => useMessages(previewMessages).t;
export type PreviewWords = ReturnType<typeof usePreviewWords>;
