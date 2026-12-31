import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { editorMessages } from "./messages.ts";

export const useEditorWords = () => useMessages(editorMessages).t;
export type EditorWords = ReturnType<typeof useEditorWords>;
