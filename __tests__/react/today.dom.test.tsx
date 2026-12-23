// Bugün draws the first of a long list of waiting work and brings the rest.
import { AppKitProvider, NavigationProvider } from "@handijitcom/app-kit/react";
import { UiProvider } from "@handijitcom/ui";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { DeskContext } from "../../lib/react/kit";
import type { Desk } from "../../lib/react/kit";
import { TodayPage } from "../../lib/react/pages/TodayPage";

const WAITING = 37;
const items = Array.from({ length: WAITING }, (_, index) => ({
  group: "limit",
  id: `limit-${String(index)}`,
  record: `staff-${String(index)}`,
  title: `Personel ${String(index + 1)}`,
  text: "Yıllık fazla çalışma sınırına yaklaştı.",
  tone: "warning",
}));

vi.mock("@handijitcom/app-kit/program-react", async (actual) => ({
  ...(await actual<object>()),
  useSeen: () => ({ isSeen: true, markSeen: () => Promise.resolve() }),
  useEngine: () => ({
    call: (channel: string) =>
      Promise.resolve(
        channel === "dashboard.today"
          ? { day: "2026-04-01", counts: {}, readers: [], items }
          : { rows: [], total: 1, address: "Bursa", phone: null }
      ),
  }),
}));

it("brings every waiting line onto the screen", async () => {
  render(
    <UiProvider>
      <AppKitProvider>
        <NavigationProvider<{ view: string }> initial={{ view: "today" }}>
          <DeskContext value={{ openEntryScreen: vi.fn() } as unknown as Desk}>
            <TodayPage />
          </DeskContext>
        </NavigationProvider>
      </AppKitProvider>
    </UiProvider>
  );
  await screen.findByText("Personel 1");
  const drawn = () => screen.getAllByText(/^Personel \d+$/).length;
  expect(drawn()).toBe(10);
  expect(
    screen.getByText(`${String(WAITING)} işten ilk 10 tanesi gösteriliyor.`)
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Daha fazla göster" }));
  expect(drawn()).toBe(WAITING);
  expect(screen.queryByText("Daha fazla göster")).toBeNull();
});
