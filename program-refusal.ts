import { forbidden } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";

/** What someone who isn't an owner gets who would say which program runs. */
export const programRefused = () =>
	forbidden("tile-compile: only an owner of the Pi may say which program runs", {
		message: messages.message("onlyOwnerProgram"),
	});
