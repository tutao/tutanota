// @bundleInto:boot

import { RouteResolver } from "mithril"

export type ApplicationPaths = Record<string, RouteResolver>
type ViewResolvers = {
	login: RouteResolver
	termination: RouteResolver
	revocation: RouteResolver
	mail: RouteResolver
	externalLogin: RouteResolver
	contact: RouteResolver
	contactList: RouteResolver
	settings: RouteResolver
	calendar: RouteResolver
	drive: RouteResolver
	partner: RouteResolver
	signup: RouteResolver
	giftcard: RouteResolver
	recover: RouteResolver
	webauthn: RouteResolver
	webauthnmobile: RouteResolver
	mailSearch: RouteResolver
	contactSearch: RouteResolver
	calendarSearch: RouteResolver
	driveSearch: RouteResolver
	driveFileShare: RouteResolver
	/** standalone viewer for .eml files in the desktop mail app, other apps don't have it */
	eml?: RouteResolver
	/** standalone window for a mail that was popped out of an app window, logged in. Only in the desktop mail app. */
	popout?: RouteResolver
}

export function applicationPaths({
	login,
	termination,
	revocation,
	mail,
	externalLogin,
	contact,
	contactList,
	settings,
	calendar,
	drive,
	partner,
	signup,
	giftcard,
	recover,
	webauthn,
	webauthnmobile,
	mailSearch,
	contactSearch,
	calendarSearch,
	driveSearch,
	driveFileShare,
	eml,
	popout,
}: ViewResolvers): ApplicationPaths {
	return {
		"/login": login,
		"/termination": termination,
		"/revocation": revocation,
		"/signup": signup,
		"/recover": recover,
		"/mailto": mail,
		"/mail": mail,
		"/mail/:folderId": mail,
		"/mail/:folderId/:mailId": mail,
		"/ext": externalLogin,
		"/contact": contact,
		"/contact/:listId": contact,
		"/contact/:listId/:contactId": contact,
		"/contactlist": contactList,
		"/contactlist/:listId": contactList,
		"/contactlist/:listId/:Id": contactList,
		"/search/mail": mailSearch,
		"/search/mail/:id": mailSearch,
		"/search/contact": contactSearch,
		"/search/contact/:id": contactSearch,
		"/search/calendar": calendarSearch,
		"/search/calendar/:id": calendarSearch,
		"/search/drive/": driveSearch,
		"/search/drive/:id": driveSearch,
		"/settings": settings,
		"/settings/:folder": settings,
		"/settings/:folder/:id": settings,
		"/calendar": calendar,
		"/calendar/:view": calendar,
		"/calendar/:view/:date": calendar,
		"/calendar/:view/:date/:eventId": calendar,
		"/drive": drive,
		"/drive/:folderListId/:folderElementId": drive,
		"/partner": partner,
		"/partner/:folder": partner,
		"/partner/:folder/:id": partner,
		"/giftcard/": giftcard,
		"/webauthn": webauthn,
		"/webauthnmobile": webauthnmobile,
		"/drivefile/:shareId": driveFileShare,
		...(eml ? { "/eml": eml } : {}),
		...(popout ? { "/popout": popout } : {}),
	}
}

export function getPathBases(): Array<string> {
	const paths = Object.keys(applicationPaths({ eml: {}, popout: {} } as any))
	const uniquePathBases = new Set(paths.map((path) => path.split("/")[1]))
	return Array.from(uniquePathBases)
}
