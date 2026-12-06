import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DirectoryFilterDrawer } from "../src/components/DirectoryFilterDrawer";

afterEach(cleanup);

describe("filters drawer focus", () => {
  it("keeps Tab inside the drawer and closes on Escape", async () => {
    const onClose = vi.fn();
    render(
      <>
        <button type="button">Behind</button>
        <DirectoryFilterDrawer open onClose={onClose} title="Filters">
          <button type="button">Apply</button>
        </DirectoryFilterDrawer>
      </>,
    );
    const apply = screen.getByRole("button", { name: "Apply" });
    apply.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Behind" })).not.toBe(document.activeElement);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
