import { expect, type Locator, type Page, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
});

/** Controlled radios reset in the same click Playwright's check() samples. Retry instead. */
async function pick(locator: Locator) {
  await locator.click();
  await expect(locator).toBeChecked();
}

function radio(page: Page, name: string, group?: string) {
  const root = group ? page.getByRole("group", { name: group }) : page;
  return root.getByRole("radio", { name, exact: true });
}

test("filters, drawer, goals, and admin edits", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "QA KPI Command Center" })).toBeVisible();
  await expect(page.getByTestId("summary")).toContainText("3 of 11 KPIs are on track");
  await expect(page.getByTestId("kpi-grid")).toHaveAttribute("data-count", "11");
  await page.screenshot({ path: "screenshots/desktop-scorecard.png" });

  await pick(radio(page, "Q1"));
  await expect(page.getByTestId("kpi-escape-rate")).toContainText("7.1");
  await pick(radio(page, "Q2"));
  await expect(page.getByTestId("kpi-escape-rate")).toContainText("6.4");
  await pick(radio(page, "Q3"));
  await expect(page.getByTestId("kpi-escape-rate")).toContainText("5.8");
  await pick(radio(page, "Q4"));
  await expect(page.getByTestId("kpi-escape-rate")).toContainText("4.7");
  await pick(radio(page, "Full year"));

  await pick(radio(page, "Quality"));
  await expect(page.getByTestId("kpi-grid")).toHaveAttribute("data-count", "2");
  await pick(radio(page, "Velocity"));
  await expect(page.getByTestId("kpi-grid")).toHaveAttribute("data-count", "4");
  await pick(radio(page, "Automation"));
  await expect(page.getByTestId("kpi-grid")).toHaveAttribute("data-count", "3");
  await pick(radio(page, "Process"));
  await expect(page.getByTestId("kpi-grid")).toHaveAttribute("data-count", "2");
  await pick(radio(page, "All", "Category"));

  await pick(radio(page, "2027"));
  await expect(page.getByTestId("summary")).toContainText("no monthly actuals");
  await pick(radio(page, "2026"));

  await page.getByTestId("kpi-escape-rate").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByTestId("point-sentence")).toContainText("December is 4.7%");
  await page.getByRole("button", { name: /July/ }).click();
  await expect(page.getByTestId("point-sentence")).toContainText("July");
  await page.screenshot({ path: "screenshots/desktop-drawer.png" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("link", { name: "Department goals", exact: true }).click();
  await expect(page.getByTestId("goal-summary")).toContainText("85%");
  await expect(page.getByTestId("goal-g2026-audit")).toContainText("Off track");
  await expect(page.getByTestId("goal-g2026-upskilling")).toContainText("No KPIs linked");
  await page.screenshot({ path: "screenshots/desktop-goals.png" });

  for (const name of ["Quality", "Automation", "Process", "People/Team", "Compliance"]) {
    await pick(radio(page, name, "Category"));
    await expect(page.getByTestId("goal-count")).toBeVisible();
  }
  for (const name of ["Not started", "On track", "At risk", "Off track", "Done"]) {
    await pick(radio(page, name, "Status"));
    await expect(page.getByTestId("summary")).toBeVisible();
  }
  await pick(radio(page, "All", "Category"));
  await pick(radio(page, "All", "Status"));
  await pick(radio(page, "2027"));
  await expect(page.getByTestId("summary")).toContainText("not started");
  await pick(radio(page, "2026"));

  await page.getByRole("link", { name: "Admin", exact: true }).click();
  await expect(page.getByTestId("admin-mode")).toContainText("local scorecard file");
  await page.screenshot({ path: "screenshots/desktop-admin.png" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Scorecard", exact: true }).click();
  await expect(page.getByTestId("kpi-grid")).toBeVisible();
  await page.screenshot({ path: "screenshots/mobile-scorecard.png" });
  await page.getByTestId("kpi-escape-rate").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByTestId("point-sentence")).toContainText("December is 4.7%");
  await page.screenshot({ path: "screenshots/mobile-drawer.png" });
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "Department goals", exact: true }).click();
  await expect(page.getByRole("heading", { name: "QA Department Goals" })).toBeVisible();
  await page.screenshot({ path: "screenshots/mobile-goals.png" });
  await page.getByRole("link", { name: "Admin", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Admin" })).toBeVisible();
  await page.screenshot({ path: "screenshots/mobile-admin.png" });
  await page.setViewportSize({ width: 1440, height: 1100 });

  await page.getByRole("button", { name: "Add KPI" }).click();
  await page.getByLabel("Name").fill("Sample containment watch");
  await page.getByLabel("Unit").fill("count");
  await page.getByLabel("Direction").selectOption("lower");
  await page.getByLabel("2026 target").fill("2");
  await page.getByLabel("2026 baseline").fill("5");
  await page.getByLabel("Dec 2026 actual").fill("0");
  await page.locator("form").getByRole("button", { name: "Add KPI" }).click();
  await expect(page.getByRole("list").getByRole("button", { name: /Sample containment watch/ })).toBeVisible();
  await page.getByRole("link", { name: "Scorecard", exact: true }).click();
  await expect(page.getByTestId("kpi-sample-containment-watch")).toContainText("On track");

  await page.getByRole("link", { name: "Admin", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Admin" })).toBeVisible();
  await page.getByRole("list").getByRole("button", { name: /Sample containment watch/ }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove KPI" }).click();
  await expect(page.getByRole("list").getByRole("button", { name: /Sample containment watch/ })).toHaveCount(0);

  await page.getByRole("tab", { name: "Department goals" }).click();
  await page.getByRole("button", { name: "Add goal" }).click();
  await page.getByLabel("Title").fill("Pilot a bug bash");
  await page.getByLabel("Progress %").first().fill("20");
  await pick(page.getByRole("checkbox", { name: "Defect removal efficiency" }));
  await page.getByRole("button", { name: "Add key result" }).click();
  await page.getByLabel("Key result 1 title").fill("Agenda published");
  await page.getByLabel("Key result 1 progress").fill("20");
  await page.locator("form").getByRole("button", { name: "Add goal" }).click();
  await expect(page.getByRole("button", { name: /Pilot a bug bash/ })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove goal" }).click();

  await page.getByRole("tab", { name: "Years and data" }).click();
  await page.getByLabel("New year").fill("2028");
  await page.getByRole("button", { name: "Add year" }).click();
  await expect(page.getByText("2028 added")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove 2028" }).click();
  await expect(page.getByRole("button", { name: "Remove 2028" })).toHaveCount(0);

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("qa-kpi-command-center.json");
});

test("static mode reads config and hides editing", async ({ page }) => {
  await page.route("**/api/**", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByTestId("summary")).toContainText("3 of 11 KPIs are on track");
  await pick(radio(page, "Q1"));
  await expect(page.getByTestId("kpi-escape-rate")).toContainText("7.1");
  await page.goto("/#/goals?year=2026");
  await expect(page.getByTestId("goal-summary")).toContainText("85%");
  await page.goto("/#/admin");
  await expect(page.getByTestId("admin-mode")).toContainText("read-only static demo");
  await expect(page.getByRole("button", { name: "Add KPI" })).toBeDisabled();
});
