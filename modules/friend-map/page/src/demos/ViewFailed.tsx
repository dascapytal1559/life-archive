// What the page's stage shows when a view's code did not come (a server restarting, a deployed demo whose chunks were
// renamed): a short line saying so and Retry, which asks for its code again (`retry`, the view's Demo.load: catalog.ts's
// lazyView fetches afresh only when asked), in place of the view alone, so the page around it stays. Keyed by the view,
// so another view starts afresh.

import { Button } from "life-archive/sdk/page.ts";
import { Component, type ReactNode } from "react";

export class ViewFailed extends Component<{ retry: () => Promise<void>; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p className="demos__status" role="alert">
        This view did not load. <Button
          onPress={() => {
            this.props.retry().catch(() => {});
            this.setState({ failed: false });
          }}
        >
          Retry
        </Button>
      </p>
    );
  }
}
