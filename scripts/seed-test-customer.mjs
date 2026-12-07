#!/usr/bin/env node
/**
 * Playwright script that logs in as a Tuta customer's Global Admin and provisions an
 * elaborate German SMB company setup ("Nordlicht Systems GmbH"):
 *   - 12 employees across 4 departments (Produktentwicklung, Vertrieb & Marketing,
 *     Personal & Finanzen, IT-Betrieb & Sicherheit)
 *   - 3 Local Admins promoted via the Admin Role selector
 *   - 6 German shared mailboxes with realistic team memberships
 *   - 4 Admin Scopes with assigned Local Admins (including multi-scope local admins
 *     and overlapping users across scopes)
 *
 * Usage:
 *   node scripts/seed-test-customer.mjs \
 *     --email admin@example.com \
 *     --password "SecretPassword" \
 *     [--url http://localhost:9000] \
 *     [--user-password "Nordlicht2026!"] \
 *     [--prefix ""] \
 *     [--headless] \
 *     [--slow-mo 0]
 *
 * Environment variables are also supported:
 *   TUTA_ADMIN_EMAIL, TUTA_ADMIN_PASSWORD, TUTA_URL, TUTA_USER_PASSWORD, TUTA_EMAIL_PREFIX
 */

import { chromium } from "playwright"
import { parseArgs } from "node:util"

const { values: args } = parseArgs({
	options: {
		email: { type: "string", short: "e" },
		password: { type: "string", short: "p" },
		url: { type: "string", short: "u" },
		"user-password": { type: "string" },
		prefix: { type: "string" },
		headless: { type: "boolean", default: false },
		"slow-mo": { type: "string", default: "0" },
	},
})

const ADMIN_EMAIL = args.email
const ADMIN_PASSWORD = args.password
const BASE_URL = (args.url ?? "https://app.local.tuta.com:9000").replace(/\/$/, "")
const DEFAULT_USER_PASSWORD = args["user-password"] ?? "qawsedrftgyh"
const EMAIL_PREFIX = args.prefix ?? process.env.TUTA_EMAIL_PREFIX ?? ""
const HEADLESS = args.headless
const SLOW_MO = Number(args["slow-mo"] ?? "0")

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
	console.error(
		"Usage: node scripts/seed-test-customer.mjs --email <admin-email> --password <admin-password> [--url http://localhost:9000]",
	)
	process.exit(1)
}

/**
 * Fictional German Mittelstand company: Nordlicht Systems GmbH
 */
const COMPANY = {
	name: "Nordlicht Systems GmbH",
	users: [
		// Produktentwicklung
		{ name: "Tobias Weber", localPart: "tobias.weber", role: "localAdmin" },
		{ name: "Hannah Schneider", localPart: "hannah.schneider", role: "user" },
		{ name: "Lukas Fischer", localPart: "lukas.fischer", role: "user" },
		{ name: "Miriam Koch", localPart: "miriam.koch", role: "user" },

		// Vertrieb & Marketing
		{ name: "Katrin Becker", localPart: "katrin.becker", role: "localAdmin" },
		{ name: "Janik Hoffmann", localPart: "janik.hoffmann", role: "user" },
		{ name: "Sophie Richter", localPart: "sophie.richter", role: "user" },
		{ name: "Florian Neumann", localPart: "florian.neumann", role: "user" },

		// Personal & Finanzen
		{ name: "Anja Zimmermann", localPart: "anja.zimmermann", role: "localAdmin" },
		{ name: "Markus Braun", localPart: "markus.braun", role: "user" },
		{ name: "Clara Schäfer", localPart: "clara.schaefer", role: "user" },

		// IT-Betrieb & Sicherheit
		{ name: "Stefan Krüger", localPart: "stefan.krueger", role: "user" },
	],
	sharedMailboxes: [
		{
			name: "Entwicklung",
			localPart: "entwicklung",
			members: ["Tobias Weber", "Hannah Schneider", "Lukas Fischer", "Miriam Koch"],
		},
		{
			name: "IT-Support & Betrieb",
			localPart: "it-betrieb",
			members: ["Tobias Weber", "Stefan Krüger", "Miriam Koch"],
		},
		{
			name: "Vertrieb",
			localPart: "vertrieb",
			members: ["Katrin Becker", "Janik Hoffmann", "Florian Neumann"],
		},
		{
			name: "Marketing & Presse",
			localPart: "marketing",
			members: ["Katrin Becker", "Sophie Richter"],
		},
		{
			name: "Buchhaltung",
			localPart: "buchhaltung",
			members: ["Anja Zimmermann", "Markus Braun"],
		},
		{
			name: "Personal & Karriere",
			localPart: "karriere",
			members: ["Anja Zimmermann", "Clara Schäfer"],
		},
	],
	adminScopes: [
		{
			name: "Produktentwicklung",
			localAdmins: ["Tobias Weber"],
			users: ["Tobias Weber", "Hannah Schneider", "Lukas Fischer", "Miriam Koch"],
			sharedMailboxes: ["Entwicklung"],
		},
		{
			name: "IT-Betrieb & Sicherheit",
			localAdmins: ["Tobias Weber"],
			// Miriam Koch intentionally belongs to both Produktentwicklung & IT-Betrieb & Sicherheit
			users: ["Stefan Krüger", "Miriam Koch"],
			sharedMailboxes: ["IT-Support & Betrieb"],
		},
		{
			name: "Vertrieb & Marketing",
			// Anja Zimmermann is a multi-scope Local Admin covering both Vertrieb & Marketing and Personal & Finanzen
			localAdmins: ["Katrin Becker", "Anja Zimmermann"],
			users: ["Katrin Becker", "Janik Hoffmann", "Sophie Richter", "Florian Neumann"],
			sharedMailboxes: ["Vertrieb", "Marketing & Presse"],
		},
		{
			name: "Personal & Finanzen",
			localAdmins: ["Anja Zimmermann"],
			users: ["Anja Zimmermann", "Markus Braun", "Clara Schäfer"],
			sharedMailboxes: ["Buchhaltung", "Personal & Karriere"],
		},
	],
}

function prefixedLocalPart(localPart) {
	return `${EMAIL_PREFIX}${localPart}`
}

/**
 * Returns a locator for the active (top-most, non-inert) dialog matching `dialogTestId`.
 * Tuta marks underlying modal layers with `inert` while another dialog, dropdown, or
 * progress overlay is open on top of them.
 */
function activeDialog(page, dialogTestId) {
	return page.locator(`[data-modal-bg]:not([inert]) .dialog:has([data-testid="dialog:${dialogTestId}"])`)
}

/**
 * Waits until #modal is completely hidden (display: none) AND all [data-modal-bg] children
 * have detached from the DOM (after both fade-out and hideAnimation complete).
 */
async function waitForAllModalsToClose(page, timeout = 60_000) {
	await page.waitForFunction(
		() => {
			const modal = document.getElementById("modal")
			if (!modal) return true
			return modal.style.display === "none" && modal.querySelectorAll("[data-modal-bg]").length === 0
		},
		null,
		{ timeout },
	)
}

/**
 * Clicks `triggerLocator` to open a dialog and waits for it to be top-most, non-inert, and visible.
 */
async function openDialog(page, triggerLocator, dialogTestId, timeout = 30_000) {
	await waitForAllModalsToClose(page, timeout)
	await triggerLocator.waitFor({ state: "visible", timeout })
	await triggerLocator.click()
	const dialog = activeDialog(page, dialogTestId)
	await dialog.waitFor({ state: "visible", timeout })
	return dialog
}

/**
 * Waits for SelectMailAddressForm's 500ms debounced availability check to complete
 * and display the "available" message so clicking OK is never ignored due to `isVerificationBusy`.
 */
async function waitForMailAddressAvailable(dialog, timeout = 15_000) {
	const mailField = dialog.locator('[data-testid="tf:mailAddress_label"]')
	await mailField
		.getByText(/Email address is available\.|E-Mail-Adresse ist verfügbar\./i)
		.waitFor({ state: "visible", timeout })
}

/**
 * Handles the BuyDialog confirmation flow if shown (or skips straight through if HideBuyDialogs is enabled),
 * then waits for all modals and progress dialogs to close completely.
 */
async function confirmBuyDialogIfShown(page, timeout = 60_000) {
	const buyDialog = activeDialog(page, "bookingSummary_label")

	const winner = await Promise.race([
		buyDialog.waitFor({ state: "visible", timeout }).then(() => "buy"),
		waitForAllModalsToClose(page, timeout).then(() => "closed"),
	])

	if (winner === "buy") {
		const confirmBtn = buyDialog
			.locator(
				'[data-testid="btn:buy_action"], [data-testid="btn:accept_action"], [data-testid="btn:order_action"]',
			)
			.first()
		await confirmBtn.click()
		await buyDialog.waitFor({ state: "detached", timeout })
	}

	await waitForAllModalsToClose(page, timeout)
}

async function selectFromDropdown(page, fieldLocator, optionTextOrRegex) {
	// Click the readonly value element inside DropDownSelector so LegacyTextField.onclick fires once
	// (clicking btn:show_action bubbles up and triggers createDropdown twice).
	const valueEl = fieldLocator.locator('[data-testid^="tfi:"]')
	if (await valueEl.isVisible()) {
		await valueEl.click()
	} else {
		await fieldLocator.click()
	}

	const menu = page.locator('[data-modal-bg]:not([inert]) [data-testid="dropdown:menu"]')
	await menu.waitFor({ state: "visible" })
	const option = menu.locator('button[role="option"]').filter({ hasText: optionTextOrRegex }).first()
	await option.waitFor({ state: "visible" })
	await option.click()
	await menu.waitFor({ state: "detached" })
}

async function searchAndSelectRow(page, name, viewerSelector) {
	await waitForAllModalsToClose(page)
	const row = page.locator('[data-testid="unordered_list"] li.list-row:visible').filter({ hasText: name }).first()
	await row.waitFor({ state: "visible", timeout: 15_000 })
	await row.click()

	// Wait until the details viewer has actually loaded and displays this entity's name.
	// Note: readonly LegacyTextField renders a <div> (textContent), not an <input> (value).
	const viewer = page.locator(viewerSelector)
	await viewer.waitFor({ state: "visible", timeout: 15_000 })
	await page.waitForFunction(
		([sel, expectedName]) => {
			const el = document.querySelector(`${sel} [data-testid="tfi:name_label"]`)
			if (!el) return false
			const text = el instanceof HTMLInputElement ? el.value : (el.textContent ?? "")
			return text.trim() === expectedName
		},
		[viewerSelector, name],
		{ timeout: 15_000 },
	)
	return viewer
}

async function selectAdminScope(page, name) {
	await waitForAllModalsToClose(page)
	const scopeCell = page
		.locator("#admin-scopes-settings .click")
		.filter({ hasText: new RegExp(`^${escapeRegExp(name)}$`) })
		.first()
	await scopeCell.waitFor({ state: "visible", timeout: 30_000 })
	await scopeCell.click()

	const viewer = page.locator("#admin-scope-viewer")
	await viewer.waitFor({ state: "visible", timeout: 15_000 })
	await page.waitForFunction(
		(expectedName) => {
			const el = document.querySelector('#admin-scope-viewer [data-testid="tfi:name_label"]')
			if (!el) return false
			const text = el instanceof HTMLInputElement ? el.value : (el.textContent ?? "")
			return text.trim() === expectedName
		},
		name,
		{ timeout: 15_000 },
	)
	return viewer
}

function escapeRegExp(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

async function clearSearchBar(page) {
	const searchInput = page.locator('[role="search"] input').first()
	if (await searchInput.isVisible()) {
		await searchInput.fill("")
	}
}

async function loginAsGlobalAdmin(page) {
	console.log(`Logging in at ${BASE_URL} as ${ADMIN_EMAIL}...`)
	await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" })

	await page.locator('[data-testid="tfi:mailAddress_label"]').fill(ADMIN_EMAIL)
	await page.locator('[data-testid="tfi:password_label"]').fill(ADMIN_PASSWORD)
	await page.locator('[data-testid="btn:login_action"]').click()

	// Wait until the main app navigation is ready
	await page.locator('[data-testid="btn:settings_label"]').waitFor({ state: "visible", timeout: 60_000 })
	await waitForAllModalsToClose(page)
	console.log("Logged in successfully.")
}

async function openSettingsSection(page, folderButtonTestId) {
	await waitForAllModalsToClose(page)
	const folderButton = page.locator(`[data-testid="${folderButtonTestId}"]`)
	if (!(await folderButton.isVisible())) {
		await page.locator('[data-testid="btn:settings_label"]').click()
		await folderButton.waitFor({ state: "visible", timeout: 30_000 })
	}
	await folderButton.click()
	await page.waitForTimeout(250)
}

async function createUser(page, user) {
	const localPart = prefixedLocalPart(user.localPart)
	console.log(`  + Creating user: ${user.name} (${localPart})`)

	const dialog = await openDialog(page, page.locator('[data-testid="btn:addUsers_action"]'), "addUsers_action")

	await dialog.locator('[data-testid="tfi:name_label"]').fill(user.name)
	await dialog.locator('[data-testid="tfi:mailAddress_label"]').fill(localPart)
	await dialog.locator('[data-testid="tfi:newPassword_label"]').fill(DEFAULT_USER_PASSWORD)

	await waitForMailAddressAvailable(dialog)

	await dialog.locator('[data-testid="btn:ok_action"]').click()
	await confirmBuyDialogIfShown(page, 60_000)
}

async function promoteUserToLocalAdmin(page, user) {
	console.log(`  * Promoting ${user.name} to Local Admin`)
	const viewer = await searchAndSelectRow(page, user.name, "#user-viewer")

	const roleField = viewer.locator('[data-testid="tf:adminRole_label"]')
	await roleField.waitFor({ state: "visible" })
	await selectFromDropdown(page, roleField, /^(Local admin|Lokaler Admin)$/i)

	// Wait for the promotion progress dialog to open/finish and #modal to hide
	await page.waitForTimeout(200)
	await waitForAllModalsToClose(page, 30_000)

	// Confirm the role field updated before moving on (readonly LegacyTextField renders a <div>, not an <input>)
	await page.waitForFunction(
		() => {
			const el = document.querySelector('#user-viewer [data-testid="tfi:adminRole_label"]')
			if (!el) return false
			const text = el instanceof HTMLInputElement ? el.value : (el.textContent ?? "")
			return /local admin|lokaler admin/i.test(text.trim())
		},
		null,
		{ timeout: 15_000 },
	)

	await clearSearchBar(page)
}

async function createSharedMailbox(page, mailbox) {
	const localPart = prefixedLocalPart(mailbox.localPart)
	console.log(`  + Creating shared mailbox: ${mailbox.name} (${localPart})`)

	const dialog = await openDialog(
		page,
		page.locator('[data-testid="btn:createSharedMailbox_label"]'),
		"createSharedMailbox_label",
	)

	await dialog.locator('[data-testid="tfi:name_label"]').fill(mailbox.name)
	await dialog.locator('[data-testid="tfi:mailAddress_label"]').fill(localPart)

	await waitForMailAddressAvailable(dialog)

	await dialog.locator('[data-testid="btn:ok_action"]').click()
	await confirmBuyDialogIfShown(page, 60_000)
}

async function assignSharedMailboxMembers(page, mailbox) {
	console.log(`  * Adding ${mailbox.members.length} members to shared mailbox "${mailbox.name}"`)
	const viewer = await searchAndSelectRow(page, mailbox.name, "#user-viewer")

	for (const memberName of mailbox.members) {
		const dialog = await openDialog(
			page,
			viewer.locator('[data-testid="btn:addUserToGroup_label"]'),
			"addUserToGroup_label",
		)

		await selectFromDropdown(page, dialog.locator('[data-testid="tf:account_label"]'), memberName)
		// Wait until dialog is no longer inert after dropdown closes
		await dialog.waitFor({ state: "visible" })
		await dialog.locator('[data-testid="btn:ok_action"]').click()

		await waitForAllModalsToClose(page, 30_000)
	}

	await clearSearchBar(page)
}

async function createAndPopulateAdminScope(page, scope) {
	console.log(`  + Creating admin scope: ${scope.name}`)

	const createDialog = await openDialog(
		page,
		page.locator('[data-testid="btn:createAdminScope_action"]'),
		"createAdminScope_action",
	)

	await createDialog.locator('[data-testid="tfi:name_label"]').fill(scope.name)
	await createDialog.locator('[data-testid="btn:ok_action"]').click()
	await waitForAllModalsToClose(page, 30_000)

	const viewer = await selectAdminScope(page, scope.name)

	for (const localAdminName of scope.localAdmins) {
		console.log(`    - Assigning local admin: ${localAdminName}`)
		const dialog = await openDialog(
			page,
			viewer.locator('[data-testid="btn:assignLocalAdmin_action"]'),
			"assignLocalAdmin_action",
		)

		await selectFromDropdown(page, dialog.locator('[data-testid="tf:localAdmin_label"]'), localAdminName)
		await dialog.waitFor({ state: "visible" })
		await dialog.locator('[data-testid="btn:ok_action"]').click()

		await waitForAllModalsToClose(page, 30_000)
	}

	for (const userName of scope.users) {
		console.log(`    - Adding managed user: ${userName}`)
		const dialog = await openDialog(page, viewer.locator('[data-testid="btn:addUsers_action"]'), "addUsers_action")

		await selectFromDropdown(page, dialog.locator('[data-testid="tf:userColumn_label"]'), userName)
		await dialog.waitFor({ state: "visible" })
		await dialog.locator('[data-testid="btn:ok_action"]').click()

		await waitForAllModalsToClose(page, 30_000)
	}

	for (const mailboxName of scope.sharedMailboxes) {
		console.log(`    - Adding managed shared mailbox: ${mailboxName}`)
		const dialog = await openDialog(
			page,
			viewer.locator('[data-testid="btn:addSharedMailboxToAdminScope_action"]'),
			"addSharedMailboxToAdminScope_action",
		)

		await selectFromDropdown(page, dialog.locator('[data-testid="tf:sharedMailbox_label"]'), mailboxName)
		await dialog.waitFor({ state: "visible" })
		await dialog.locator('[data-testid="btn:ok_action"]').click()

		await waitForAllModalsToClose(page, 30_000)
	}

	await clearSearchBar(page)
}

async function main() {
	console.log(`=== Provisioning ${COMPANY.name} ===`)
	const browser = await chromium.launch({
		headless: HEADLESS,
		slowMo: SLOW_MO,
		args: [
			"--disable-background-timer-throttling",
			"--disable-backgrounding-occluded-windows",
			"--disable-renderer-backgrounding",
		],
	})
	const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
	const page = await context.newPage()
	page.setDefaultTimeout(30_000)

	try {
		await loginAsGlobalAdmin(page)

		// 1. Create all employees
		console.log(`\n[1/5] Creating ${COMPANY.users.length} users...`)
		await openSettingsSection(page, "btn:adminUserList_label")
		for (const user of COMPANY.users) {
			await createUser(page, user)
		}

		// 2. Promote designated team leads to Local Admins
		const localAdmins = COMPANY.users.filter((u) => u.role === "localAdmin")
		console.log(`\n[2/5] Promoting ${localAdmins.length} users to Local Admin...`)
		for (const localAdmin of localAdmins) {
			await promoteUserToLocalAdmin(page, localAdmin)
		}

		// 3. Create German team shared mailboxes
		console.log(`\n[3/5] Creating ${COMPANY.sharedMailboxes.length} shared mailboxes...`)
		await openSettingsSection(page, "btn:sharedMailboxes_label")
		for (const mailbox of COMPANY.sharedMailboxes) {
			await createSharedMailbox(page, mailbox)
		}

		// 4. Add team members to each shared mailbox
		console.log(`\n[4/5] Assigning members to shared mailboxes...`)
		for (const mailbox of COMPANY.sharedMailboxes) {
			await assignSharedMailboxMembers(page, mailbox)
		}

		// 5. Create Admin Scopes, assign Local Admins, and attach managed users & mailboxes
		console.log(`\n[5/5] Creating ${COMPANY.adminScopes.length} Admin Scopes...`)
		await openSettingsSection(page, "btn:adminScopes_label")
		for (const scope of COMPANY.adminScopes) {
			await createAndPopulateAdminScope(page, scope)
		}

		console.log(`\n=== Finished provisioning ${COMPANY.name}! ===`)
		console.log(`Created ${COMPANY.users.length} users (password: ${DEFAULT_USER_PASSWORD}):`)
		for (const u of COMPANY.users) {
			console.log(`  - ${u.name} (${prefixedLocalPart(u.localPart)}) [${u.role}]`)
		}
		console.log(
			`Created ${COMPANY.sharedMailboxes.length} shared mailboxes and ${COMPANY.adminScopes.length} admin scopes.`,
		)
	} finally {
		await browser.close()
	}
}

main().catch((err) => {
	console.error("Provisioning failed:", err)
	process.exit(1)
})
