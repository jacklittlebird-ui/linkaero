import { describe, it, expect } from "vitest";
import { reviewStatusForUi } from "../ServiceReport";

describe("review status shown on the Handling report list", () => {
  it("reads the stored spellings as the words the page compares", () => {
    expect(reviewStatusForUi("Pending Review")).toBe("pending");
    expect(reviewStatusForUi("Approved")).toBe("approved");
    expect(reviewStatusForUi("Rejected")).toBe("rejected");
    expect(reviewStatusForUi("Modified")).toBe("modified");
    expect(reviewStatusForUi(null)).toBe("pending");
  });
});
