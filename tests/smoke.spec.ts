import { expect, test } from "@playwright/test";

test.describe("InvestGuard Smoke Tests", () => {
	test("landing page responds without runtime errors", async ({ page }) => {
		const pageErrors: string[] = [];
		page.on("pageerror", (err) => pageErrors.push(err.message));

		const response = await page.goto("/");
		expect(response?.status()).toBeLessThan(500);
		await expect(page.locator("body")).toBeVisible();

		expect(pageErrors).toEqual([]);
	});

	test("demo flow navigates from strategy picker to classic portfolio dashboard", async ({
		page,
	}) => {
		const pageErrors: string[] = [];
		page.on("pageerror", (err) => pageErrors.push(err.message));

		const response = await page.goto("/demo");
		expect(response?.status()).toBe(200);

		await expect(
			page.getByRole("heading", { name: "Wybierz swoją strategię", level: 1 }),
		).toBeVisible();

		// Enter Classic 60/40 strategy
		await page.getByRole("link", { name: "Zobacz Demo" }).first().click();
		await expect(page).toHaveURL(/\/demo\?s=classic/);

		const header = page.locator("header").first();
		await expect(header).toBeVisible();
		await expect(header).toContainText("PLN");

		expect(pageErrors).toEqual([]);
	});

	test("second demo strategy (Ray Dalio All Weather) loads without runtime errors", async ({
		page,
	}) => {
		const pageErrors: string[] = [];
		page.on("pageerror", (err) => pageErrors.push(err.message));

		await page.goto("/demo");

		// Click the second "Zobacz Demo" button (Ray Dalio - All Weather)
		await page.getByRole("link", { name: "Zobacz Demo" }).nth(1).click();
		await expect(page).toHaveURL(/\/demo\?s=dalio/);

		const header = page.locator("header").first();
		await expect(header).toBeVisible();
		await expect(header).toContainText("PLN");

		expect(pageErrors).toEqual([]);
	});

	test("theme toggle button switches dark class on html element", async ({
		page,
	}) => {
		await page.goto("/demo");

		const html = page.locator("html");
		const initialHasDark = await html.evaluate((el) =>
			el.classList.contains("dark"),
		);

		const themeToggleButton = page
			.getByRole("navigation")
			.getByRole("button")
			.first();
		await themeToggleButton.click();

		const targetMenuItem = page
			.getByRole("menuitem", {
				name: initialHasDark ? /jasny|light/i : /ciemny|dark/i,
			})
			.first();

		if (await targetMenuItem.isVisible()) {
			await targetMenuItem.click();
		}

		const updatedHasDark = await html.evaluate((el) =>
			el.classList.contains("dark"),
		);
		expect(updatedHasDark).not.toBe(initialHasDark);
	});
});
