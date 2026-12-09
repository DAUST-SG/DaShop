import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import AdjustmentsEditor from "./AdjustmentsEditor";

const adj = (over = {}) => ({ id: "a1", label: "Bulk", kind: "discount", mode: "fixed", value: 5000, ...over });

describe("AdjustmentsEditor", () => {
    it("clamps the value to 100 when switching mode to percent", () => {
        const onChange = vi.fn();
        render(<AdjustmentsEditor value={[adj()]} onChange={onChange} />);
        fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "percent" } });
        expect(onChange).toHaveBeenCalledWith([adj({ mode: "percent", value: 100 })]);
    });

    it("keeps the value when switching to percent if already within 100", () => {
        const onChange = vi.fn();
        render(<AdjustmentsEditor value={[adj({ value: 10 })]} onChange={onChange} />);
        fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "percent" } });
        expect(onChange).toHaveBeenCalledWith([adj({ mode: "percent", value: 10 })]);
    });
});
