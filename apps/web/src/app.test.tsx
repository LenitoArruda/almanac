import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "./app";

describe("App configuration", () => {
  it("shows an explicit configuration error when VITE_API_URL is missing", () => {
    vi.stubEnv("VITE_API_URL", "");
    render(<App />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /VITE_API_URL is not set/,
    );
    vi.unstubAllEnvs();
  });
});
