import { expect, it } from "vitest";
import { isLauncherHost } from "../src/services/discovery";

it("uses the launcher on the custom domain and the Vercel deployment", () => {
  expect(isLauncherHost("home.veil.tttracker.space")).toBe(true);
  expect(isLauncherHost("veil-rho-six.vercel.app")).toBe(true);
});

it("keeps direct discovery on the robot and local development hosts", () => {
  for (const host of ["veil.tttracker.space", "veil.local", "localhost", "home.veil.tttracker.space.example.org"]) {
    expect(isLauncherHost(host)).toBe(false);
  }
});
