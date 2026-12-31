// Keeps what goes wrong in drawing one entry of a conversation to that entry. A conversation is stored in the backend:
// without this, one it can't draw would take the whole view along each time it is opened.
import { Component, type ReactNode } from "react";

type Props = {
	/** What is drawn: with another one it is tried again. */
	readonly of: unknown;
	readonly instead: ReactNode;
	readonly children: ReactNode;
};
type State = { readonly failed: boolean; readonly of: unknown };

export class Guard extends Component<Props, State> {
	override state: State = { failed: false, of: this.props.of };

	static getDerivedStateFromError(): Partial<State> {
		return { failed: true };
	}

	static getDerivedStateFromProps({ of }: Props, state: State): State | null {
		return of === state.of ? null : { failed: false, of };
	}

	override render(): ReactNode {
		return this.state.failed ? this.props.instead : this.props.children;
	}
}
