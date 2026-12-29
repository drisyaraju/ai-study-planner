import { render, screen } from "@testing-library/react";
import Login from "./Login";

test("login form renders", () => {
  render(<Login onLoggedIn={() => {}} />);
  expect(screen.getByText(/AdaptiveStudy/i)).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: /Login/i }).length).toBeGreaterThan(0);
});
