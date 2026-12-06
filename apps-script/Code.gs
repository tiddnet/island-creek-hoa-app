/**
 * Island Creek HOA bridge: the site's only way into the HOA Google account.
 *
 * Deployed as a web app that runs as the HOA account (see README.md). The web app URL is public, so
 * nothing here trusts what it is sent:
 *   - Signed-in callers send their Firebase ID token. Google's Identity Toolkit checks it, and
 *     boardMembers/{email} is read from Firestore WITH THAT TOKEN, so firestore.rules decide who is board.
 *   - Only files inside the library folder this script created can be listed, downloaded or replaced.
 *   - Uploads are PDFs only, at most 10 MB, and a vendor can upload only while their project's bidding is open.
 *
 * The script holds no Firebase credentials and can't write to Firestore.
 */

const PROJECT_ID = 'island-creek-hoa'
// The public web API key from src/lib/firebase.ts. It identifies the project and grants no access.
const API_KEY = 'AIzaSyC9-lfNCg11ggLEu_yzioeZYTsHH5xDrS4'
const MAX_BYTES = 10 * 1024 * 1024
const LIBRARY_NAME = 'Island Creek HOA Library'
/** The library's folders. Anyone can read "governing"; the rest are for board members. */
const FOLDERS = {
  governing: { name: 'Bylaws and rules', public: true },
  minutes: { name: 'Minutes', public: false },
  projects: { name: 'Projects', public: false },
}

// ---------------------------------------------------------------- setup (run once by hand)

/**
 * Creates the library folder and its subfolders in the HOA account's Drive (or finds them if they
 * exist), remembers their ids, and makes "Bylaws and rules" viewable by anyone with the link.
 * Run it from the Apps Script editor: select "setup" and press Run.
 */
function setup() {
  const props = PropertiesService.getScriptProperties()
  const root = folderOrNull(props.getProperty('ROOT')) || findOrCreate(DriveApp.getRootFolder(), LIBRARY_NAME)
  props.setProperty('ROOT', root.getId())
  Object.keys(FOLDERS).forEach(function (key) {
    const f = findOrCreate(root, FOLDERS[key].name)
    props.setProperty('FOLDER_' + key, f.getId())
    if (FOLDERS[key].public) f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW)
  })
  Logger.log('Library ready: ' + root.getUrl())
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
function requireBoard(idToken) {
  const user = signedIn(idToken)
  if (firestoreGet('boardMembers/' + encodeURIComponent(user.email), user.idToken) === null) {
    fail('not-board', 'Only board members can do this')
  }
  return user
}

// ---------------------------------------------------------------- library

/** Lists a folder. Project files sit one level down, in a folder per project, and come back grouped. */
function list(req) {
  const key = String(req.folder || '')
  const folder = folderFor(key)
  if (!FOLDERS[key].public) requireBoard(req.idToken)
  const out = []
  collect(folder, '', out, FOLDERS[key].public)
  if (key === 'projects') {
    const subs = folder.getFolders()
    while (subs.hasNext()) {
      const sub = subs.next()
      collect(sub, sub.getName(), out, false)
    }
  }
  return { files: out }
}

function collect(folder, group, out, isPublic) {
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
      // Public files open straight from Drive; board-only files come through download().
      url: isPublic ? f.getUrl() : '',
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

/** Board only: returns a file's bytes. Google Docs come back as PDF. */
function download(req) {
  requireBoard(req.idToken)
  const file = libraryFile(req.fileId)
  const google = file.getMimeType().indexOf('application/vnd.google-apps') === 0
  const blob = google ? file.getAs('application/pdf') : file.getBlob()
  const name = google ? file.getName() + '.pdf' : file.getName()
  return { name: name, mimeType: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) }
}

/** Decodes an uploaded PDF and checks its size and signature. */
function pdfBlob(data, name) {
  if (typeof data !== 'string' || data.length > Math.ceil(MAX_BYTES / 3) * 4 + 4) fail('too-large', 'PDFs can be up to 10 MB')
  const bytes = Utilities.base64Decode(data)
  if (bytes.length === 0 || bytes.length > MAX_BYTES) fail('too-large', 'PDFs can be up to 10 MB')
  // Every PDF starts with "%PDF".
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) fail('not-pdf', 'Only PDF files can be uploaded')
  return Utilities.newBlob(bytes, 'application/pdf', name)
}

function cleanName(name, fallback) {
  const base = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
  const n = base || fallback
  return /\.pdf$/i.test(n) ? n : n + '.pdf'
}

/** Board only: adds a PDF to Bylaws and rules or Minutes. */
function uploadToLibrary(req) {
  const user = requireBoard(req.idToken)
  const key = String(req.folder || '')
  if (key !== 'governing' && key !== 'minutes') fail('bad-request', 'Upload to Bylaws and rules or Minutes')
  const file = folderFor(key).createFile(pdfBlob(req.data, cleanName(req.name, 'Document')))
  file.setDescription('Uploaded by ' + user.email)
  return { id: file.getId(), name: file.getName() }
}

// ---------------------------------------------------------------- vendor quotes

/**
 * A vendor's written quote for a project out for bids. Saved in Projects/<project title>, one file per
 * vendor (a new upload replaces their earlier one). Bidding must be open, by the bid page's own deadline.
 */
function uploadBidQuote(req) {
  const user = signedIn(req.idToken)
  const projectId = String(req.projectId || '')
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(projectId)) fail('bad-request', 'Unknown project')
  const page = firestoreGet('bidRequests/' + projectId, null)
  if (!page) fail('not-found', 'This bid page no longer exists')
  const open = page.open && page.open.booleanValue === true
  const closes = page.closesAt && page.closesAt.timestampValue ? new Date(page.closesAt.timestampValue).getTime() : 0
  if (!open || closes <= Date.now()) fail('closed', 'Bidding has closed')

  const title = page.title && page.title.stringValue ? page.title.stringValue : projectId
  const folder = projectFolder(projectId, title)
  const company = String(req.company || '').trim()
  const blob = pdfBlob(req.data, cleanName((company || user.email) + ' quote', 'Quote'))

  // Replace this vendor's earlier upload, found by the login id kept in the file's description.
  const mark = 'vendor:' + user.uid
  const old = folder.getFiles()
  while (old.hasNext()) {
    const f = old.next()
    if (f.getDescription() === mark) f.setTrashed(true)
  }
  const file = folder.createFile(blob)
  file.setDescription(mark)
  return { id: file.getId(), name: file.getName() }
}

/** The folder for one project, found by the project id kept in its description. */
function projectFolder(projectId, title) {
  const parent = folderFor('projects')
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
