import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { previewMessages } from "./messages.ts";

export const usePreviewWords = () => useMessages(previewMessages).t;
export type PreviewWords = ReturnType<typeof usePreviewWords>;
