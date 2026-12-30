/** Waits `ms`, less when `signal` ends or the function `waker` is given is called. */
export function sleep(ms: number, signal: AbortSignal, waker: (wake: () => void) => void = () => {}): Promise<void> {
	if (signal.aborted) return Promise.resolve();
	return new Promise((resolve) => {
		const wake = () => {
			clearTimeout(timer);
			signal.removeEventListener("abort", wake);
			resolve();
		};
		const timer = setTimeout(wake, ms);
		signal.addEventListener("abort", wake, { once: true });
		waker(wake);
	});
}
