import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import OperatorSelect from "./OperatorSelect";

vi.mock("@/data/referenceData", () => ({
  useAirlinesRef: () => ({ data: [
    { id: "j9", name: "Jazeera Airways", iata_code: "J9", status: "Active" },
    { id: "af", name: "Air France", iata_code: "AF", status: "Active" },
    { id: "old", name: "Inactive airline", status: "Inactive" },
  ], isLoading: false, isError: false }),
}));
afterEach(cleanup);
describe("service report operator selection", () => {
  it("offers active airlines and passes the exact Jazeera contract name", () => {
    const change = vi.fn();
    render(<OperatorSelect value="" onChange={change} />);
    expect(screen.queryByRole("option", { name: "Inactive airline" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Account / Operator *" }), { target: { value: "Jazeera Airways" } });
    expect(change).toHaveBeenCalledWith("Jazeera Airways");
  });
  it("preserves an older saved operator without adding arbitrary new names", () => {
    render(<OperatorSelect value="Legacy Operator" onChange={vi.fn()} />);
    expect(screen.getByRole("combobox")).toHaveValue("Legacy Operator");
  });
  it("keeps view-only reports locked", () => {
    render(<OperatorSelect value="Jazeera Airways" onChange={vi.fn()} disabled />);
    expect(screen.getByRole("combobox")).toBeDisabled();
  });
});