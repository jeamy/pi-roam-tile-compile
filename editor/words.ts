import { useMessages } from "../shell/page.ts";
import { editorMessages } from "./messages.ts";

export const useEditorWords = () => useMessages(editorMessages).t;
export type EditorWords = ReturnType<typeof useEditorWords>;
