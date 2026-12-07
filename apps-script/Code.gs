/**
 * Island Creek HOA bridge: the site's only way into the HOA Google account.
 *
 * Deployed as a web app that runs as the HOA account (see README.md). The web app URL is public, so
 * nothing here trusts what it is sent:
 *   - Signed-in callers send their Firebase ID token. Google's Identity Toolkit checks it, and
 *     boardMembers/{email} and members/{uid} are read from Firestore WITH THAT TOKEN, so firestore.rules
 *     decide who is board and who is an approved member.
 *   - Every library file is private to the HOA account. Nothing is shared by link: files reach the site
 *     only through download(), for a member (governing documents) or a board member (everything else).
 *   - Only files inside the library folder this script created can be listed, downloaded or replaced.
 *   - Uploads are PDF, Word, Excel, JPG or PNG files (checked by their first bytes), at most 10 MB, and a vendor can upload only while their project's bidding is open.
 *
 *   - The Island Creek HOA calendar holds only the owners' meetings the board puts on it. Owners subscribe to it
 *     with its secret iCal address, which the board pastes into Board settings and only members can read.
 *     Google Calendar won't subscribe to another Google calendar's address, so for Google Calendar a member
 *     asks shareCalendar(), which shares the calendar (see only) with their own verified login email.
 *     The board's notice deadlines go on a separate board calendar, so owners never see them.
 *   - The contractor contacts live in one Google Sheet in the library folder, private to the HOA account.
 *     Members, maintenance and rental companies read it through contractors(); board members and the
 *     property manager change it through saveContractor() and removeContractor(), or in Google Sheets.
 *
 *   - Once a week a trigger refreshes the roster's owners from Dare County's public parcel records (refreshRoster).
 *     That is the only Firestore write, made as the HOA account, and no web app action can start it.
 *
 * The script holds no Firebase keys. Everything a caller asks for is checked with the caller's own token.
 */

const PROJECT_ID = 'island-creek-hoa'
// The public web API key from src/lib/firebase.ts. It identifies the project and grants no access.
const API_KEY = 'AIzaSyC9-lfNCg11ggLEu_yzioeZYTsHH5xDrS4'
const MAX_BYTES = 10 * 1024 * 1024
const LIBRARY_NAME = 'Island Creek HOA Library'
const CALENDAR_NAME = 'Island Creek HOA'
const BOARD_CALENDAR_NAME = 'Island Creek HOA board deadlines'
const CONTRACTORS_NAME = 'Contractor contacts'
const TIME_ZONE = 'America/New_York'
/** Notice rules (also in src/lib/notice.ts): bylaws 3.5 (10 to 60 days) and G.S. 55A-7-05 (30 days by email). */
const NOTICE_DAYS = { opens: 60, email: 30, mail: 10 }
/** The library's folders. Members (board and approved owners) read "governing"; the rest are for board members. */
const FOLDERS = {
  governing: { name: 'Governing documents', members: true },
  minutes: { name: 'Minutes', members: false },
  quotes: { name: 'Vendor quotes and proposals', members: false },
  projects: { name: 'Projects', members: false },
}
/** Folders with a subfolder per project, listed together and grouped by project. */
const GROUPED = ['quotes', 'projects']

// ---------------------------------------------------------------- setup (run once by hand)

/**
 * Creates the library folder and its subfolders in the HOA account's Drive (or finds them if they
 * exist) and remembers their ids. It also turns off link sharing on the whole library, including
 * "Governing documents", which earlier versions shared with anyone who had the link.
 * Safe to run again: a folder it made before keeps its files and is renamed if its name here changed.
 * Run it from the Apps Script editor: select "setup" and press Run.
 */
function setup() {
  const props = PropertiesService.getScriptProperties()
  const root = folderOrNull(props.getProperty('ROOT')) || findOrCreate(DriveApp.getRootFolder(), LIBRARY_NAME)
  props.setProperty('ROOT', root.getId())
  Object.keys(FOLDERS).forEach(function (key) {
    const known = folderOrNull(props.getProperty('FOLDER_' + key))
    const f = known || findOrCreate(root, FOLDERS[key].name)
    if (f.getName() !== FOLDERS[key].name) f.setName(FOLDERS[key].name)
    props.setProperty('FOLDER_' + key, f.getId())
  })
  const stuck = makePrivate(root, 0)
  if (stuck.length) {
    Logger.log('Still shared by link. Open each one as its owner -> Share -> General access -> Restricted, ' +
      'or move a copy owned by the HOA account into the library:\n  ' + stuck.join('\n  '))
  } else {
    Logger.log('Nothing in the library is shared by link.')
  }
  const cal = calendar()
  const board = boardCalendar()
  Logger.log('Contractor contacts ready: ' + contractorSheet().getParent().getUrl())
  Logger.log(installRosterTrigger())
  Logger.log('Library ready: ' + root.getUrl())
  Logger.log('Owners\' calendar ready: ' + CALENDAR_NAME + ' (' + cal.getId() + ')')
  Logger.log('Board calendar ready: ' + BOARD_CALENDAR_NAME + ' (' + board.getId() + ')')
}

/** The HOA calendar owners subscribe to: owners' meetings only. Created on first use. */
function calendar() {
  return namedCalendar('CALENDAR', CALENDAR_NAME)
}

/** The board's calendar: notice deadlines, with reminders. Created on first use. */
function boardCalendar() {
  return namedCalendar('BOARD_CALENDAR', BOARD_CALENDAR_NAME)
}

function namedCalendar(prop, name) {
  const props = PropertiesService.getScriptProperties()
  const id = props.getProperty(prop)
  const byId = id ? CalendarApp.getCalendarById(id) : null
  if (byId) return byId
  const named = CalendarApp.getCalendarsByName(name)
  const cal = named.length ? named[0] : CalendarApp.createCalendar(name, { timeZone: TIME_ZONE })
  props.setProperty(prop, cal.getId())
  return cal
}

/**
 * Removes "anyone with the link" sharing from a folder, its files and its subfolders (three levels down).
 * Returns what it couldn't change (usually a file owned by another Google account, which only its owner can
 * unshare), so setup() can list it instead of stopping halfway.
 */
function makePrivate(folder, depth, stuck) {
  stuck = stuck || []
  unshare(folder, stuck)
  const files = folder.getFiles()
  while (files.hasNext()) unshare(files.next(), stuck)
  if (depth < 3) {
    const subs = folder.getFolders()
    while (subs.hasNext()) makePrivate(subs.next(), depth + 1, stuck)
  }
  return stuck
}

function unshare(item, stuck) {
  try {
    if (item.getSharingAccess() === DriveApp.Access.PRIVATE) return
    item.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE)
  } catch (e) {
    // Link sharing a file got from its folder can take a moment to clear after the folder's does.
    Utilities.sleep(1000)
    try {
      if (item.getSharingAccess() === DriveApp.Access.PRIVATE) return
    } catch (e2) { /* fall through */ }
    let owner = 'another account'
    try { owner = item.getOwner() ? item.getOwner().getEmail() : owner } catch (e3) { /* unknown */ }
    stuck.push(item.getName() + ' (owner: ' + owner + ', ' + item.getUrl() + ')')
  }
}

function findOrCreate(parent, name) {
  const it = parent.getFoldersByName(name)
  return it.hasNext() ? it.next() : parent.createFolder(name)
}

function folderOrNull(id) {
  if (!id) return null
  try { return DriveApp.getFolderById(id) } catch (e) { return null }
}

function folderFor(key) {
  if (!FOLDERS[key]) fail('bad-request', 'Unknown folder')
  const f = folderOrNull(PropertiesService.getScriptProperties().getProperty('FOLDER_' + key))
  if (!f) fail('not-set-up', 'Run setup() in the Apps Script editor first')
  return f
}

// ---------------------------------------------------------------- web app

function doGet() {
  return json({ ok: true, result: { service: 'island-creek-hoa-bridge' } })
}

/** The site POSTs JSON as text/plain (no CORS preflight): { action, idToken?, ...params }. */
function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}')
    return json({ ok: true, result: route(req) })
  } catch (err) {
    if (!err.code) console.error(err)
    return json({ ok: false, error: err.code || 'failed', message: err.code ? String(err.message) : 'Something went wrong' })
  }
}

function route(req) {
  switch (req.action) {
    case 'list': return list(req)
    case 'download': return download(req)
    case 'upload': return uploadToLibrary(req)
    case 'uploadBidQuote': return uploadBidQuote(req)
    case 'syncNextMeeting': return syncNextMeeting(req)
    case 'shareCalendar': return shareCalendar(req)
    case 'contractors': return contractors(req)
    case 'saveContractor': return saveContractor(req)
    case 'removeContractor': return removeContractor(req)
    default: fail('bad-request', 'Unknown action')
  }
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON)
}

function fail(code, message) {
  const e = new Error(message || code)
  e.code = code
  throw e
}

// ---------------------------------------------------------------- who is calling

/** Checks a Firebase ID token with Google and returns the verified user. */
function signedIn(idToken) {
  if (!idToken || typeof idToken !== 'string') fail('login-required', 'Log in first')
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ idToken: idToken }),
    muteHttpExceptions: true,
  })
  if (r.getResponseCode() !== 200) fail('login-required', 'Your login has expired. Log in again.')
  const users = JSON.parse(r.getContentText()).users || []
  const u = users[0]
  if (!u || !u.email || !u.emailVerified) fail('login-required', 'Log in with a verified email')
  return { uid: u.localId, email: String(u.email).toLowerCase(), idToken: idToken }
}

/** Reads one Firestore document through the REST API, as the caller (or anonymously). Null if missing. */
function firestoreGet(path, idToken) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID + '/databases/(default)/documents/' + path
  const r = UrlFetchApp.fetch(url, {
    headers: idToken ? { Authorization: 'Bearer ' + idToken } : {},
    muteHttpExceptions: true,
  })
  const code = r.getResponseCode()
  if (code === 200) return JSON.parse(r.getContentText()).fields || {}
  if (code === 404) return null
  if (code === 401 || code === 403) fail('not-allowed', 'Not allowed')
  fail('failed', 'Firestore answered ' + code)
}

/** firestore.rules let each person read only their own boardMembers entry, so this asks as them. */
function isBoard(user) {
  return firestoreGet('boardMembers/' + encodeURIComponent(user.email), user.idToken) !== null
}

/** The property manager (managers/{email}): works with the board's files, but isn't on the board. */
function isManager(user) {
  return firestoreGet('managers/' + encodeURIComponent(user.email), user.idToken) !== null
}

/** Board members and the property manager: the library's board folders and uploads. */
function isStaff(user) {
  return isBoard(user) || isManager(user)
}

function requireStaff(idToken) {
  const user = signedIn(idToken)
  if (!isStaff(user)) fail('not-board', 'Only board members and the property manager can do this')
  return user
}

function requireBoard(idToken) {
  const user = signedIn(idToken)
  if (!isBoard(user)) fail('not-board', 'Only board members can do this')
  return user
}

/** A member: a board member, or an owner the board approved on the Members page (members/{uid}). */
function requireMember(idToken) {
  const user = signedIn(idToken)
  if (isStaff(user)) return user
  const m = firestoreGet('members/' + encodeURIComponent(user.uid), user.idToken)
  if (!m || !m.status || m.status.stringValue !== 'approved') fail('not-member', 'Only Island Creek owners the board has confirmed can do this')
  return user
}

/**
 * Members, and the two outside logins the board adds on the Members page: maintenance (maintenance/{email}) and
 * rental companies (pmcs/{email}). firestore.rules let each read their own entry, so this asks as them.
 */
function requireMemberOrService(idToken) {
  const user = signedIn(idToken)
  if (isStaff(user)) return user
  const m = firestoreGet('members/' + encodeURIComponent(user.uid), user.idToken)
  if (m && m.status && m.status.stringValue === 'approved') return user
  if (firestoreGet('maintenance/' + encodeURIComponent(user.email), user.idToken) !== null) return user
  if (firestoreGet('pmcs/' + encodeURIComponent(user.email), user.idToken) !== null) return user
  fail('not-member', 'Only Island Creek owners, the board, maintenance and rental companies can see this')
}

// ---------------------------------------------------------------- library

/** Lists a folder. Project files sit one level down, in a folder per project, and come back grouped. */
function list(req) {
  const key = String(req.folder || '')
  const folder = folderFor(key)
  if (FOLDERS[key].members) requireMember(req.idToken)
  else requireStaff(req.idToken)
  const out = []
  collect(folder, '', out)
  if (GROUPED.indexOf(key) >= 0) {
    const subs = folder.getFolders()
    while (subs.hasNext()) {
      const sub = subs.next()
      collect(sub, sub.getName(), out)
    }
  }
  return { files: out }
}

function collect(folder, group, out) {
  const it = folder.getFiles()
  while (it.hasNext()) {
    const f = it.next()
    if (f.isTrashed()) continue
    out.push({
      id: f.getId(),
      name: f.getName(),
      mimeType: f.getMimeType(),
      size: f.getSize(),
      updated: f.getLastUpdated().toISOString(),
      group: group,
      // Files are never shared by link; they open through download().
      url: '',
    })
  }
}

/** True if the file sits in the library (at most three folders down). */
function inLibrary(file) {
  const root = PropertiesService.getScriptProperties().getProperty('ROOT')
  let level = [file]
  for (let depth = 0; depth < 3; depth++) {
    const next = []
    for (let i = 0; i < level.length; i++) {
      const parents = level[i].getParents()
      while (parents.hasNext()) {
        const p = parents.next()
        if (p.getId() === root) return true
        next.push(p)
      }
    }
    level = next
  }
  return false
}

function libraryFile(id) {
  let file
  try { file = DriveApp.getFileById(String(id)) } catch (e) { fail('not-found', 'File not found') }
  if (file.isTrashed() || !inLibrary(file)) fail('not-found', 'File not found')
  return file
}

/** True if the file sits directly in one of the folders open to members. */
function inMembersFolder(file) {
  const parents = file.getParents()
  while (parents.hasNext()) {
    const id = parents.next().getId()
    for (const key in FOLDERS) {
      if (FOLDERS[key].members && PropertiesService.getScriptProperties().getProperty('FOLDER_' + key) === id) return true
    }
  }
  return false
}

/** Returns a file's bytes: governing documents to members, everything else to board members and the property manager. Google Docs come back as PDF. */
function download(req) {
  const user = requireMember(req.idToken)
  const file = libraryFile(req.fileId)
  if (!inMembersFolder(file) && !isStaff(user)) fail('not-board', 'Only board members and the property manager can do this')
  const google = file.getMimeType().indexOf('application/vnd.google-apps') === 0
  const blob = google ? file.getAs('application/pdf') : file.getBlob()
  const name = google ? file.getName() + '.pdf' : file.getName()
  return { name: name, mimeType: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) }
}

/**
 * What can be uploaded: PDFs, Word and Excel files (new and old formats), and photos. Each is checked by its first
 * bytes as well as its name, so a renamed file of another kind is refused.
 */
const FILE_TYPES = {
  pdf: { mime: 'application/pdf', magic: [0x25, 0x50, 0x44, 0x46] }, // %PDF
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: [0x50, 0x4b, 0x03, 0x04] }, // zip
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', magic: [0x50, 0x4b, 0x03, 0x04] },
  doc: { mime: 'application/msword', magic: [0xd0, 0xcf, 0x11, 0xe0] }, // OLE
  xls: { mime: 'application/vnd.ms-excel', magic: [0xd0, 0xcf, 0x11, 0xe0] },
  jpg: { mime: 'image/jpeg', magic: [0xff, 0xd8, 0xff] },
  jpeg: { mime: 'image/jpeg', magic: [0xff, 0xd8, 0xff] },
  png: { mime: 'image/png', magic: [0x89, 0x50, 0x4e, 0x47] },
}
const TOO_LARGE = 'Files can be up to 10 MB'
const WRONG_TYPE = 'Upload a PDF, Word or Excel file, or a photo (JPG or PNG)'

function extension(name) {
  const m = /\.([A-Za-z0-9]{2,5})$/.exec(String(name || ''))
  return m ? m[1].toLowerCase() : ''
}

/** Decodes an uploaded file and checks its size, type and signature. `name` must already end in its extension. */
function fileBlob(data, name) {
  if (typeof data !== 'string' || data.length > Math.ceil(MAX_BYTES / 3) * 4 + 4) fail('too-large', TOO_LARGE)
  const bytes = Utilities.base64Decode(data)
  if (bytes.length === 0 || bytes.length > MAX_BYTES) fail('too-large', TOO_LARGE)
  const type = FILE_TYPES[extension(name)]
  if (!type) fail('wrong-type', WRONG_TYPE)
  // base64Decode gives signed bytes; compare as unsigned.
  for (let i = 0; i < type.magic.length; i++) {
    if ((bytes[i] & 0xff) !== type.magic[i]) fail('wrong-type', WRONG_TYPE)
  }
  return Utilities.newBlob(bytes, type.mime, name)
}

/** A safe file name ending in the uploaded file's own extension (PDF if it has none). */
function cleanName(name, fallback, original) {
  const ext = extension(original || name) || 'pdf'
  const base = String(name || '').replace(/\.[A-Za-z0-9]{2,5}$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
  return (base || fallback) + '.' + ext
}

/** Board and property manager: adds a file to any library folder (a paper or emailed proposal goes in Vendor quotes). */
function uploadToLibrary(req) {
  const user = requireStaff(req.idToken)
  const key = String(req.folder || '')
  const file = folderFor(key).createFile(fileBlob(req.data, cleanName(req.name, 'Document')))
  file.setDescription('Uploaded by ' + user.email)
  return { id: file.getId(), name: file.getName() }
}

// ---------------------------------------------------------------- vendor quotes

/**
 * A vendor's written quote for a project out for bids. Saved in Vendor quotes and proposals/<project title>. One
 * file per call, named after the vendor and the file; a bid can have several. Bidding must be open, by the bid page's own deadline.
 */
function uploadBidQuote(req) {
  const user = signedIn(req.idToken)
  const projectId = String(req.projectId || '')
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(projectId)) fail('bad-request', 'Unknown project')
  // Bid pages are readable only when logged in, so this reads as the vendor.
  const page = firestoreGet('bidRequests/' + projectId, user.idToken)
  if (!page) fail('not-found', 'This bid page no longer exists')
  const open = page.open && page.open.booleanValue === true
  const closes = page.closesAt && page.closesAt.timestampValue ? new Date(page.closesAt.timestampValue).getTime() : 0
  if (!open || closes <= Date.now()) fail('closed', 'Bidding has closed')

  const title = page.title && page.title.stringValue ? page.title.stringValue : projectId
  const folder = projectFolder(projectId, title)
  const company = String(req.company || '').trim()
  // A bid can have several files (plaster and tile, say), so each is kept, named after the vendor and its own name.
  const original = String(req.name || 'quote')
  const blob = fileBlob(req.data, cleanName((company || user.email) + ' - ' + original, 'Quote', original))
  const mark = 'vendor:' + user.uid
  const file = folder.createFile(blob)
  file.setDescription(mark)
  return { id: file.getId(), name: file.getName() }
}

/** The quotes folder for one project, found by the project id kept in its description. */
function projectFolder(projectId, title) {
  const parent = folderFor('quotes')
  const mark = 'project:' + projectId
  const it = parent.getFolders()
  while (it.hasNext()) {
    const f = it.next()
    if (f.getDescription() === mark) return f
  }
  const f = parent.createFolder(String(title).slice(0, 120))
  f.setDescription(mark)
  return f
}

// ---------------------------------------------------------------- calendar

/**
 * Members: shares the owners' calendar (see all event details, no changes) with the caller's verified login
 * email, so they can add it in Google Calendar. Google Calendar refuses the secret iCal address of another
 * Google calendar ("You do not have access"), so Google users need the calendar shared with them instead.
 * Never the board deadlines calendar. Safe to call again: sharing with someone who has it already changes nothing.
 */
function shareCalendar(req) {
  const user = requireMember(req.idToken)
  const cal = calendar()
  // The Calendar advanced service (appsscript.json) turns on the Calendar API for this script; CalendarApp can't share.
  if (typeof Calendar === 'undefined') fail('not-set-up', 'Turn on the Google Calendar API service in the Apps Script editor (Services, +)')
  try {
    Calendar.Acl.insert({ role: 'reader', scope: { type: 'user', value: user.email } }, cal.getId(), { sendNotifications: false })
  } catch (e) {
    console.error('shareCalendar for ' + user.email + ': ' + e)
    fail('failed', 'Google Calendar didn\'t share the calendar: ' + String(e && e.message || e).slice(0, 200))
  }
  return { calendarUrl: 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(cal.getId()), email: user.email }
}

/**
 * Board only: puts the next owners' meeting on the HOA calendar (the one owners subscribe to), and all-day
 * events for the notice deadlines, with email reminders a week before each, on the board calendar. Replaces the
 * events it made last time (kept in Script Properties), so changing the date, time, place or agenda never leaves
 * stale entries.
 */
function syncNextMeeting(req) {
  requireBoard(req.idToken)
  const date = String(req.date || '')
  const time = String(req.time || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) fail('bad-request', 'Choose a date and a start time')
  const place = String(req.place || '').slice(0, 300)
  const agenda = (Array.isArray(req.agenda) ? req.agenda : []).slice(0, 50).map(function (a) { return String(a).slice(0, 300) })
  const siteUrl = /^https:\/\/[^ ]{1,300}$/.test(String(req.siteUrl || '')) ? String(req.siteUrl) : ''

  const start = Utilities.parseDate(date + ' ' + time, TIME_ZONE, 'yyyy-MM-dd HH:mm')
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000)
  const cal = calendar()
  const board = boardCalendar()
  const props = PropertiesService.getScriptProperties()

  // Remove what the last sync made. Deadlines from before the board calendar existed are on the owners' calendar.
  JSON.parse(props.getProperty('MEETING_EVENTS') || '[]').forEach(function (id) {
    [cal, board].forEach(function (c) {
      try {
        const ev = c.getEventById(id)
        if (ev) ev.deleteEvent()
      } catch (e) { /* already gone */ }
    })
  })

  const lines = []
  if (agenda.length) {
    lines.push('Agenda:')
    agenda.forEach(function (a, i) { lines.push((i + 1) + '. ' + a) })
    lines.push('')
  }
  lines.push('Owners who can\'t attend can file a proxy before the meeting.')
  if (siteUrl) lines.push(siteUrl + 'proxy.html')

  const ids = []
  // A reconvened meeting (bylaws 3.6) needs no notice when announced at the first meeting, so no deadlines.
  const reconvened = req.kind === 'reconvened'
  const meeting = cal.createEvent(reconvened ? "Owners' meeting (reconvened)" : "Owners' meeting", start, end, { location: place, description: lines.join('\n') })
  ids.push(meeting.getId())

  const deadline = function (title, days, detail) {
    if (reconvened) return
    const d = Utilities.parseDate(date, TIME_ZONE, 'yyyy-MM-dd')
    d.setDate(d.getDate() - days)
    if (d.getTime() < Date.now() - 24 * 60 * 60 * 1000) return
    const ev = board.createAllDayEvent(title, d, { description: detail })
    ev.removeAllReminders()
    ev.addEmailReminder(7 * 24 * 60)
    ev.addPopupReminder(24 * 60)
    ids.push(ev.getId())
  }
  const when = Utilities.formatDate(start, TIME_ZONE, "EEEE, MMMM d 'at' h:mm a")
  deadline('Meeting notice can go out', NOTICE_DAYS.opens, "Earliest date for notice of the owners' meeting on " + when + ' (bylaws 3.5).')
  deadline('Email meeting notice due', NOTICE_DAYS.email, "Last day to email notice of the owners' meeting on " + when + ', to owners who gave an email for notices (G.S. 55A-7-05).')
  deadline('Mailed meeting notice due', NOTICE_DAYS.mail, "Last day to mail or hand-deliver notice of the owners' meeting on " + when + ' (bylaws 3.5).')

  props.setProperty('MEETING_EVENTS', JSON.stringify(ids))
  return { calendarUrl: 'https://calendar.google.com/calendar/u/0/r?cid=' + encodeURIComponent(cal.getId()) }
}

// ---------------------------------------------------------------- contractor contacts

/**
 * The contractors who look after Island Creek (septic, landscaping, pool, marina and so on), with their phone
 * numbers. One row per contractor in the "Contractor contacts" sheet, in the library folder. The board can also
 * edit the sheet in Google Sheets: a row added there gets an id the next time the site reads it.
 */
const CONTRACTOR_COLUMNS = ['Id', 'Category', 'Company', 'Contact', 'Phone', 'Email', 'Notes', 'Updated by', 'Updated']
const CONTRACTOR_LIMITS = { category: 60, company: 120, contact: 120, phone: 40, email: 200, notes: 500 }

/** The sheet, created in the library folder on first use. */
function contractorSheet() {
  const props = PropertiesService.getScriptProperties()
  const id = props.getProperty('CONTRACTORS')
  if (id) {
    try {
      const file = DriveApp.getFileById(id)
      if (!file.isTrashed()) return SpreadsheetApp.openById(id).getSheets()[0]
    } catch (e) { /* made again below */ }
  }
  const root = folderOrNull(props.getProperty('ROOT'))
  if (!root) fail('not-set-up', 'Run setup() in the Apps Script editor first')
  const book = SpreadsheetApp.create(CONTRACTORS_NAME)
  DriveApp.getFileById(book.getId()).moveTo(root)
  const sheet = book.getSheets()[0]
  sheet.setName('Contractors')
  sheet.getRange(1, 1, 1, CONTRACTOR_COLUMNS.length).setValues([CONTRACTOR_COLUMNS]).setFontWeight('bold')
  sheet.setFrozenRows(1)
  // Keep phone numbers as text, so Sheets doesn't turn them into numbers.
  sheet.getRange('E:E').setNumberFormat('@')
  props.setProperty('CONTRACTORS', book.getId())
  return sheet
}

function contractorRows(sheet) {
  const last = sheet.getLastRow()
  if (last < 2) return []
  return sheet.getRange(2, 1, last - 1, CONTRACTOR_COLUMNS.length).getValues()
}

function contractorFrom(row) {
  const updated = row[8] instanceof Date ? row[8].toISOString() : String(row[8] || '')
  return {
    id: String(row[0]), category: String(row[1]).trim(), company: String(row[2]).trim(), contact: String(row[3]).trim(),
    phone: String(row[4]).trim(), email: String(row[5]).trim(), notes: String(row[6]).trim(),
    updatedBy: String(row[7] || ''), updated: updated,
  }
}

/** Members, maintenance and rental companies: every contractor, in the sheet's order. */
function contractors(req) {
  requireMemberOrService(req.idToken)
  const sheet = contractorSheet()
  const rows = contractorRows(sheet)
  const out = []
  let gaveIds = false
  rows.forEach(function (row, i) {
    if (!String(row[1]).trim() && !String(row[2]).trim() && !String(row[4]).trim()) return
    if (!row[0]) {
      row[0] = Utilities.getUuid()
      sheet.getRange(i + 2, 1).setValue(row[0])
      gaveIds = true
    }
    out.push(contractorFrom(row))
  })
  if (gaveIds) SpreadsheetApp.flush()
  return { contractors: out }
}

function cleanField(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max)
}

/** A cell that Sheets won't read as a formula. */
function asText(v) {
  return /^[=+\-@]/.test(v) ? "'" + v : v
}

/** Board and property manager: adds a contractor, or changes one (by id). */
function saveContractor(req) {
  const user = requireStaff(req.idToken)
  const c = req.contractor || {}
  const f = {}
  Object.keys(CONTRACTOR_LIMITS).forEach(function (k) { f[k] = cleanField(c[k], CONTRACTOR_LIMITS[k]) })
  if (!f.category) fail('bad-request', 'Choose what they do')
  if (!f.company && !f.contact) fail('bad-request', 'Enter the company or the contact')
  if (!f.phone) fail('bad-request', 'Enter a phone number')
  const lock = LockService.getScriptLock()
  lock.waitLock(20000)
  try {
    const sheet = contractorSheet()
    const id = c.id ? String(c.id) : Utilities.getUuid()
    const values = [id, f.category, f.company, f.contact, f.phone, f.email, f.notes].map(asText).concat([user.email, new Date()])
    const rows = contractorRows(sheet)
    const at = c.id ? rows.findIndex(function (r) { return String(r[0]) === id }) : -1
    if (c.id && at < 0) fail('not-found', 'This contractor was removed. Reload the page.')
    if (at >= 0) sheet.getRange(at + 2, 1, 1, values.length).setValues([values])
    else sheet.appendRow(values)
    SpreadsheetApp.flush()
    return contractorFrom([id, f.category, f.company, f.contact, f.phone, f.email, f.notes, user.email, new Date()])
  } finally {
    lock.releaseLock()
  }
}

/** Board and property manager: removes a contractor's row. */
function removeContractor(req) {
  requireStaff(req.idToken)
  const id = String(req.id || '')
  const lock = LockService.getScriptLock()
  lock.waitLock(20000)
  try {
    const sheet = contractorSheet()
    const at = contractorRows(sheet).findIndex(function (r) { return String(r[0]) === id })
    if (at >= 0) sheet.deleteRow(at + 2)
    return { id: id }
  } finally {
    lock.releaseLock()
  }
}

// ---------------------------------------------------------------- owner roster (scheduled)

/**
 * Once a week, a trigger runs refreshRoster(): it reads the owners of the Island Creek lots from Dare County's public
 * tax parcels (the same GeoServer WFS that scripts/seed_roster.py's source data comes from, no login, no fee) and
 * updates `owner` and `verifiedOn` on each roster/{lot} doc. It never adds or removes a lot and never changes the
 * address, house name or order: those still come from scripts/seed_roster.py. When an owner changes, a lot is missing
 * or the county adds one, it emails the HOA account so the board can link the new owner on the Members page. When an
 * owner changes, it also deletes the contact info anyone shared in the directory for that lot (contacts/{uid}).
 *
 * This is the one place the script writes to Firestore. It does so as the HOA account (ScriptApp.getOAuthToken()), so
 * the HOA account must be Owner or Editor of the Firebase project (README step 1). It runs only from the trigger or
 * the editor: route() has no action for it, so nobody can start it through the web app.
 */
const COUNTY_WFS = 'https://gs.darecountync.gov/geoserver/Production/wfs'
/** The parcel layer the county publishes; it carries the tax year (tax_polygons24). The newest one is used. */
const COUNTY_LAYER_PREFIX = 'Production:tax_polygons'
/** A box around Island Creek (Avon), the same as fetch_parcels.py's. */
const COUNTY_BBOX = '-75.5035,35.3670,-75.4995,35.3705'
const ROSTER_DAY = ScriptApp.WeekDay.MONDAY
const ROSTER_HOUR = 4
/** Where Firestore is. Tests point it at the emulator. */
const FIRESTORE_URL = 'https://firestore.googleapis.com/v1'

/** The trigger: refreshes the roster and emails the HOA account about changes or problems. */
function refreshRoster() {
  const result = rosterUpdate(true)
  Logger.log(result.summary)
  if (result.notify) {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Island Creek roster: ' + result.subject, result.summary)
  }
  return result
}

/** Run from the editor first: shows what refreshRoster() would change, and writes nothing. */
function previewRosterUpdate() {
  const result = rosterUpdate(false)
  Logger.log(result.summary)
  return result
}

/** Creates the weekly trigger, or leaves it if there is one. setup() calls it. */
function installRosterTrigger() {
  const have = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'refreshRoster' })
  if (!have) ScriptApp.newTrigger('refreshRoster').timeBased().onWeekDay(ROSTER_DAY).atHour(ROSTER_HOUR).inTimezone(TIME_ZONE).create()
  return have ? 'Roster trigger already set (Mondays about 4 AM)' : 'Roster trigger set: Mondays about 4 AM'
}

function rosterUpdate(write) {
  const today = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd')
  let county
  try {
    county = countyOwners()
  } catch (e) {
    return { notify: true, subject: 'county lookup failed', summary: 'Dare County\'s parcel lookup didn\'t answer, so the roster wasn\'t checked (' + today + '). It tries again next week.\n\n' + String(e && e.message || e) }
  }
  const roster = rosterDocs()
  const changes = []
  const changedLots = []
  const missing = []
  const lines = []
  Object.keys(roster).forEach(function (slug) {
    const doc = roster[slug]
    const found = county.lots[slug]
    if (!found) {
      missing.push(doc.address)
      return
    }
    if (found.owner !== doc.owner) {
      changes.push(doc.address + ': ' + (doc.owner || '(none)') + ' -> ' + found.owner)
      changedLots.push(doc.address)
    }
    if (write) rosterPatch(slug, { owner: found.owner, verifiedOn: today })
  })
  // Contact info owners shared in the directory doesn't outlive a change of owner, whatever the change (a sale, or a
  // move into or out of the owner's own LLC): it's deleted, and an owner who still owns the lot shares it again.
  const cleared = changedLots.length ? contactsOn(changedLots) : []
  if (write) cleared.forEach(function (c) { rosterRequest('contacts/' + encodeURIComponent(c.uid), { method: 'delete' }) })
  const added = Object.keys(county.lots).filter(function (slug) { return !roster[slug] }).map(function (slug) { return county.lots[slug].address })

  const checked = Object.keys(roster).length - missing.length
  lines.push((write ? 'Checked ' : 'Would check ') + checked + ' lots against Dare County (' + county.layer + ') on ' + today + '.')
  lines.push(changes.length ? '\nOwner changes' + (write ? '' : ' it would make') + ':\n  ' + changes.join('\n  ') : '\nNo owner changes.')
  if (cleared.length) lines.push('\nShared contact info ' + (write ? 'removed' : 'it would remove') + ' from the directory (they can share it again if they still own the lot):\n  ' + cleared.map(function (c) { return c.name + ' (' + c.lots.join(', ') + ')' }).join('\n  '))
  if (changes.length) lines.push('\nLink the new owners on the site\'s Members page when they ask to join. If an old owner sold, unlink them there. If the lot only moved into or out of their own LLC or trust, leave them linked.')
  if (missing.length) lines.push('\nNot found at the county, left as they were:\n  ' + missing.join('\n  '))
  if (added.length) lines.push('\nAt the county but not on the roster (add them with scripts/seed_roster.py):\n  ' + added.join('\n  '))
  if (county.layer !== COUNTY_LAYER_PREFIX + '24') lines.push('\nThe county now publishes ' + county.layer + '.')
  const problems = missing.length + added.length
  return {
    notify: changes.length > 0 || problems > 0,
    subject: changes.length ? changes.length + ' owner change' + (changes.length > 1 ? 's' : '') : (problems ? 'lots need a look' : 'no changes'),
    summary: lines.join('\n'),
    changes: changes, missing: missing, added: added, layer: county.layer, cleared: cleared,
  }
}

/** The newest tax parcel layer the county's WFS lists (tax_polygons24, then 25 and so on). */
function countyLayer() {
  const r = UrlFetchApp.fetch(COUNTY_WFS + '?service=WFS&version=2.0.0&request=GetCapabilities', { muteHttpExceptions: true })
  if (r.getResponseCode() !== 200) fail('failed', 'County capabilities answered ' + r.getResponseCode())
  const re = new RegExp(COUNTY_LAYER_PREFIX + '(\\d{2})(?![\\w])', 'g')
  let best = null
  let m
  const text = r.getContentText()
  while ((m = re.exec(text))) if (!best || Number(m[1]) > Number(best)) best = m[1]
  if (!best) fail('failed', 'The county no longer lists a ' + COUNTY_LAYER_PREFIX + 'NN layer')
  return COUNTY_LAYER_PREFIX + best
}

/** Island Creek lots from the county, by roster slug: { layer, lots: { slug: { address, owner } } }. */
function countyOwners() {
  const layer = countyLayer()
  const url = COUNTY_WFS + '?service=WFS&version=2.0.0&request=GetFeature&outputFormat=application/json&srsName=EPSG:4326' +
    '&typeName=' + encodeURIComponent(layer) + '&bbox=' + COUNTY_BBOX + ',EPSG:4326&propertyName=propertyaddress,own1,own2'
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true })
  if (r.getResponseCode() !== 200) fail('failed', 'County parcels answered ' + r.getResponseCode())
  const lots = {}
  ;(JSON.parse(r.getContentText()).features || []).forEach(function (f) {
    const p = f.properties || {}
    const address = String(p.propertyaddress || '').trim()
    const own1 = String(p.own1 || '').trim()
    const own2 = String(p.own2 || '').trim()
    // The same lots as build_directory.py: Island Creek Ct/Dr, without the HOA's own common area.
    if (address.indexOf('ISLAND CREEK') < 0 || own1.toUpperCase().indexOf('HOMEOWNERS') >= 0) return
    const display = pyTitle(address)
    lots[rosterSlug(display)] = { address: display, owner: [own1, own2].filter(String).map(pyTitle).join(' & ') }
  })
  if (Object.keys(lots).length === 0) fail('failed', 'The county returned no Island Creek lots')
  return { layer: layer, lots: lots }
}

/** Python's str.title(), which seed_roster.py uses, so an unchanged owner reads exactly the same. */
function pyTitle(s) {
  return String(s).toLowerCase().replace(/(^|[^a-z])([a-z])/g, function (_, before, letter) { return before + letter.toUpperCase() })
}

/** seed_roster.py's slugify(). */
function rosterSlug(address) {
  return String(address).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

function rosterRequest(path, options) {
  options = options || {}
  const r = UrlFetchApp.fetch(FIRESTORE_URL + '/projects/' + PROJECT_ID + '/databases/(default)/documents/' + path, {
    method: options.method || 'get',
    contentType: 'application/json',
    payload: options.payload,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Goog-User-Project': PROJECT_ID },
    muteHttpExceptions: true,
  })
  const code = r.getResponseCode()
  if (code === 401 || code === 403) fail('not-allowed', 'Firestore refused the HOA account (' + code + '). Make it Owner or Editor of the Firebase project (README step 1).')
  if (code !== 200) fail('failed', 'Firestore answered ' + code + ': ' + r.getContentText().slice(0, 300))
  return JSON.parse(r.getContentText())
}

/** Every roster doc, by slug: { address, owner }. */
function rosterDocs() {
  const out = {}
  const page = rosterRequest('roster?pageSize=100')
  ;(page.documents || []).forEach(function (d) {
    const f = d.fields || {}
    out[d.name.split('/').pop()] = {
      address: f.address && f.address.stringValue || d.name.split('/').pop(),
      owner: f.owner && f.owner.stringValue || '',
    }
  })
  return out
}

/** Shared contact info (contacts/{uid}) on any of these lots: [{ uid, name, lots }]. */
function contactsOn(addresses) {
  const out = []
  let pageToken = ''
  do {
    const page = rosterRequest('contacts?pageSize=300' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''))
    ;(page.documents || []).forEach(function (d) {
      const f = d.fields || {}
      const lots = ((f.lots && f.lots.arrayValue && f.lots.arrayValue.values) || []).map(function (v) { return v.stringValue })
      if (lots.some(function (l) { return addresses.indexOf(l) >= 0 })) {
        out.push({ uid: d.name.split('/').pop(), name: f.name && f.name.stringValue || '', lots: lots })
      }
    })
    pageToken = page.nextPageToken || ''
  } while (pageToken)
  return out
}

/** Sets owner and verifiedOn on an existing roster doc. Touches no other field and never creates a doc. */
function rosterPatch(slug, values) {
  const fields = {}
  Object.keys(values).forEach(function (k) { fields[k] = { stringValue: values[k] } })
  const mask = Object.keys(values).map(function (k) { return 'updateMask.fieldPaths=' + k }).join('&')
  rosterRequest('roster/' + encodeURIComponent(slug) + '?' + mask + '&currentDocument.exists=true', { method: 'patch', payload: JSON.stringify({ fields: fields }) })
}
