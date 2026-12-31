// What an object of the server is told by work of its own that may outlive it for a moment.
import { isChordError } from "@earendil-works/pi-roam/v1";

/**
 * `tell`, which sets an object's values, for work that runs beside it: once the object has ended the values take nothing
 * more, and `stop` ends the work. Its refusal would be nobody's to catch, and end the whole server.
 */
export const whileThere =
	<T>(tell: (part: T) => void, stop: () => void): ((part: T) => void) =>
	(part) => {
		try {
			tell(part);
		} catch (error) {
			if (!isChordError(error) || error.code !== "released") throw error;
			stop();
		}
	};
